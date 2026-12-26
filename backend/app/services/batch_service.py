"""Automatic day-wise batch generation, quota enforcement, and persistent execution workflow."""
from __future__ import annotations

import math
import uuid
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Batch,
    BatchContact,
    Campaign,
    CampaignContact,
    Contact,
    DailyUsage,
    MessageAttempt,
    MessageVersion,
    WhatsAppSession,
    utcnow,
)
from app.services.browser_service import build_whatsapp_web_send_url
from app.services.consent_service import check_contact_eligibility, record_consent_change
from app.services.events import event_broker
from app.services.settings_service import get_overall_daily_limit, get_timezone, log_activity
from app.utils.phone import mask_phone
from app.utils.security import render_message_template
from app.utils.timezone import generate_planned_dates, today_str


TERMINAL_STATUSES = {"confirmed_sent", "failed", "skipped", "opted_out", "needs_review"}
PROCESSED_FOR_QUOTA_STATUSES = {"confirmed_sent", "failed", "skipped", "needs_review", "opted_out"}


def get_or_create_daily_usage(db: Session, *, usage_date: str, tz_name: str, is_demo: bool) -> DailyUsage:
    usage = db.scalar(
        select(DailyUsage).where(
            DailyUsage.usage_date == usage_date,
            DailyUsage.is_demo == is_demo,
        )
    )
    if not usage:
        usage = DailyUsage(
            usage_date=usage_date,
            timezone=tz_name,
            is_demo=is_demo,
        )
        db.add(usage)
        db.flush()
    return usage


def get_daily_allowance(db: Session, *, is_demo: bool, tz_name: str | None = None) -> dict[str, Any]:
    tz = tz_name or get_timezone(db)
    today = today_str(tz)
    overall_limit = get_overall_daily_limit(db)
    usage = get_or_create_daily_usage(db, usage_date=today, tz_name=tz, is_demo=is_demo)
    remaining = max(0, overall_limit - usage.total_processed)
    return {
        "date": today,
        "timezone": tz,
        "overall_daily_limit": overall_limit,
        "total_processed": usage.total_processed,
        "confirmed_sent": usage.confirmed_sent,
        "failed": usage.failed,
        "skipped": usage.skipped,
        "needs_review": usage.needs_review,
        "opted_out": usage.opted_out,
        "remaining": remaining,
    }


def _render_for_contact(mv: MessageVersion | None, contact: Contact) -> str:
    if not mv:
        return ""
    return render_message_template(
        mv.body,
        name=contact.name,
        phone=contact.phone,
        company=contact.company,
        city=contact.city,
        include_opt_out=mv.include_opt_out,
        opt_out_text=mv.opt_out_text,
    )


def generate_batches_for_campaign(
    db: Session,
    campaign: Campaign,
    *,
    eligible_contact_ids: list[int] | None = None,
    preserve_completed: bool = True,
) -> list[Batch]:
    """Generate day-wise batches maintaining original order with zero duplicates.

    Formula: Total Batches = ceil(Total Eligible Contacts / Daily Limit)
    """
    if campaign.daily_limit < 1:
        raise ValueError("Daily limit must be at least 1.")

    tz = get_timezone(db)
    today = today_str(tz)

    # Identify preserved contact IDs from already-started/completed batches
    preserved_contact_ids: set[int] = set()
    next_day_number = 1
    next_sequence_start = 1
    last_planned_date = campaign.start_date

    existing_batches = list(
        db.scalars(
            select(Batch).where(Batch.campaign_id == campaign.id).order_by(Batch.day_number.asc())
        ).all()
    )

    if preserve_completed and existing_batches:
        for b in existing_batches:
            b_contacts = list(
                db.scalars(select(BatchContact).where(BatchContact.batch_id == b.id)).all()
            )
            has_progress = any(bc.status != "pending" for bc in b_contacts) or b.status in (
                "completed",
                "partially_completed",
                "in_progress",
                "paused",
            )
            if has_progress:
                for bc in b_contacts:
                    preserved_contact_ids.add(bc.contact_id)
                next_day_number = max(next_day_number, b.day_number + 1)
                next_sequence_start = max(next_sequence_start, b.contact_range_end + 1)
                if b.planned_date >= last_planned_date:
                    last_planned_date = b.planned_date
            else:
                # Safe to remove untouched future batch before regeneration
                db.delete(b)
        db.flush()

        # Advance start date by 1 day after last preserved batch
        if preserved_contact_ids:
            start_dates = generate_planned_dates(last_planned_date, 2, skip_weekends=campaign.skip_weekends)
            planned_start = start_dates[1] if len(start_dates) > 1 else campaign.start_date
        else:
            planned_start = campaign.start_date
    else:
        for b in existing_batches:
            db.delete(b)
        db.flush()
        planned_start = campaign.start_date

    # Determine ordered eligible contacts to batch
    if eligible_contact_ids is not None:
        ordered_ids = [cid for cid in eligible_contact_ids if cid not in preserved_contact_ids]
        contacts_map = {
            c.id: c
            for c in db.scalars(select(Contact).where(Contact.id.in_(ordered_ids))).all()
        } if ordered_ids else {}
        ordered_contacts = [contacts_map[cid] for cid in ordered_ids if cid in contacts_map]
    else:
        cc_rows = list(
            db.scalars(
                select(CampaignContact)
                .where(
                    CampaignContact.campaign_id == campaign.id,
                    CampaignContact.eligibility_status == "eligible",
                )
                .order_by(CampaignContact.sequence_order.asc())
            ).all()
        )
        ordered_ids = [cc.contact_id for cc in cc_rows if cc.contact_id not in preserved_contact_ids]
        contacts_map = {
            c.id: c
            for c in db.scalars(select(Contact).where(Contact.id.in_(ordered_ids))).all()
        } if ordered_ids else {}
        ordered_contacts = [contacts_map[cid] for cid in ordered_ids if cid in contacts_map]

    # Deduplicate while preserving order
    seen: set[int] = set()
    unique_contacts: list[Contact] = []
    for c in ordered_contacts:
        if c.id not in seen:
            seen.add(c.id)
            unique_contacts.append(c)

    if not unique_contacts:
        return []

    mv = db.get(MessageVersion, campaign.message_version_id) if campaign.message_version_id else None
    batch_count = math.ceil(len(unique_contacts) / campaign.daily_limit)
    planned_dates = generate_planned_dates(planned_start, batch_count, skip_weekends=campaign.skip_weekends)

    created_batches: list[Batch] = []
    for idx in range(batch_count):
        chunk = unique_contacts[idx * campaign.daily_limit : (idx + 1) * campaign.daily_limit]
        day_num = next_day_number + idx
        range_start = next_sequence_start + (idx * campaign.daily_limit)
        range_end = range_start + len(chunk) - 1
        planned_date = planned_dates[idx]
        status = "ready" if planned_date <= today else "upcoming"

        batch = Batch(
            batch_uid=f"HKC-C{campaign.id}-D{day_num}-{uuid.uuid4().hex[:6].upper()}",
            campaign_id=campaign.id,
            day_number=day_num,
            planned_date=planned_date,
            contact_range_start=range_start,
            contact_range_end=range_end,
            total_contacts=len(chunk),
            status=status,
            is_demo=campaign.is_demo,
        )
        db.add(batch)
        db.flush()

        for offset, contact in enumerate(chunk):
            bc = BatchContact(
                batch_id=batch.id,
                campaign_id=campaign.id,
                contact_id=contact.id,
                sequence_order=range_start + offset,
                status="pending",
                rendered_message=_render_for_contact(mv, contact),
            )
            db.add(bc)

        created_batches.append(batch)

    db.flush()
    return created_batches


def serialize_batch_summary(db: Session, batch: Batch, *, today: str | None = None) -> dict[str, Any]:
    tz = get_timezone(db)
    current_today = today or today_str(tz)

    counts_raw = db.execute(
        select(BatchContact.status, func.count(BatchContact.id))
        .where(BatchContact.batch_id == batch.id)
        .group_by(BatchContact.status)
    ).all()
    counts = {row[0]: int(row[1]) for row in counts_raw}

    total = batch.total_contacts or sum(counts.values())
    confirmed_sent = counts.get("confirmed_sent", 0)
    failed = counts.get("failed", 0)
    skipped = counts.get("skipped", 0)
    opted_out = counts.get("opted_out", 0)
    needs_review = counts.get("needs_review", 0)
    pending = counts.get("pending", 0)
    prepared = counts.get("prepared", 0)
    awaiting = counts.get("awaiting_confirmation", 0)
    processed = confirmed_sent + failed + skipped + opted_out + needs_review
    progress_pct = round((processed / total) * 100, 1) if total > 0 else 0.0

    campaign = db.get(Campaign, batch.campaign_id)
    is_locked_future = batch.planned_date > current_today and batch.status in ("upcoming", "ready")

    # Dynamically reflect Ready if planned date has arrived and batch is still marked upcoming
    effective_status = batch.status
    if effective_status == "upcoming" and batch.planned_date <= current_today:
        effective_status = "ready"

    return {
        "id": batch.id,
        "batch_uid": batch.batch_uid,
        "campaign_id": batch.campaign_id,
        "campaign_name": campaign.name if campaign else "",
        "campaign_daily_limit": campaign.daily_limit if campaign else 70,
        "day_number": batch.day_number,
        "planned_date": batch.planned_date,
        "contact_range_start": batch.contact_range_start,
        "contact_range_end": batch.contact_range_end,
        "total_contacts": total,
        "processed_contacts": processed,
        "confirmed_sent": confirmed_sent,
        "failed": failed,
        "skipped": skipped,
        "opted_out": opted_out,
        "needs_review": needs_review,
        "prepared": prepared,
        "awaiting_confirmation": awaiting,
        "pending_contacts": pending + prepared + awaiting,
        "progress_pct": progress_pct,
        "status": effective_status,
        "is_locked_future": is_locked_future,
        "is_demo": batch.is_demo,
        "started_at": batch.started_at.isoformat() if batch.started_at else None,
        "completed_at": batch.completed_at.isoformat() if batch.completed_at else None,
    }


def start_or_resume_batch(
    db: Session,
    batch: Batch,
    *,
    allow_demo_without_whatsapp: bool = True,
) -> dict[str, Any]:
    """Validate all guardrails before starting or resuming a batch."""
    tz = get_timezone(db)
    today = today_str(tz)

    if batch.status == "completed":
        raise ValueError("This batch is already completed.")
    if batch.status == "cancelled":
        raise ValueError("Cancelled batches cannot be started.")

    # Enforce future batch lock
    if batch.planned_date > today:
        raise ValueError(
            f"Batch Day {batch.day_number} is locked until its planned date ({batch.planned_date})."
        )

    campaign = db.get(Campaign, batch.campaign_id)
    if not campaign or campaign.status in ("archived",):
        raise ValueError("Parent campaign is archived or missing.")

    # Check overall daily workload allowance
    allowance = get_daily_allowance(db, is_demo=batch.is_demo, tz_name=tz)
    if allowance["remaining"] <= 0:
        raise ValueError(
            f"Overall daily workload limit ({allowance['overall_daily_limit']}) reached for {today}."
        )

    # Enforce single active batch per WhatsApp session (for live batches)
    if not batch.is_demo:
        sess = db.scalar(select(WhatsAppSession).where(WhatsAppSession.session_name == "primary"))
        if not sess or sess.status not in ("connected_verified", "connected_user_confirmed"):
            raise ValueError(
                "WhatsApp Web is not connected. Please connect and confirm your session before starting a live batch."
            )
        if sess.active_batch_id is not None and sess.active_batch_id != batch.id:
            other = db.get(Batch, sess.active_batch_id)
            if other and other.status == "in_progress":
                raise ValueError(
                    f"Another batch (Day {other.day_number}) is already active on this WhatsApp session. "
                    "Pause or stop it before starting a new batch."
                )
        sess.active_batch_id = batch.id
    elif not allow_demo_without_whatsapp:
        raise ValueError("Demo execution disabled.")

    if not batch.started_at:
        batch.started_at = utcnow()
    batch.status = "in_progress"
    db.flush()

    log_activity(
        db,
        category="batch",
        action="batch_started",
        severity="info",
        entity_type="batch",
        entity_id=batch.id,
        summary=f"Started batch Day {batch.day_number} ({batch.batch_uid}) for '{campaign.name}'",
        is_demo=batch.is_demo,
    )
    event_broker.publish("batch_updated", {"batch_id": batch.id, "status": batch.status, "is_demo": batch.is_demo})
    return serialize_batch_summary(db, batch, today=today)


def pause_batch(db: Session, batch: Batch) -> dict[str, Any]:
    if batch.status not in ("in_progress",):
        return serialize_batch_summary(db, batch)
    batch.status = "paused"
    if not batch.is_demo:
        sess = db.scalar(select(WhatsAppSession).where(WhatsAppSession.session_name == "primary"))
        if sess and sess.active_batch_id == batch.id:
            sess.active_batch_id = None
    db.flush()
    log_activity(
        db,
        category="batch",
        action="batch_paused",
        severity="info",
        entity_type="batch",
        entity_id=batch.id,
        summary=f"Paused batch Day {batch.day_number} ({batch.batch_uid})",
        is_demo=batch.is_demo,
    )
    event_broker.publish("batch_updated", {"batch_id": batch.id, "status": batch.status, "is_demo": batch.is_demo})
    return serialize_batch_summary(db, batch)


def stop_batch(db: Session, batch: Batch, *, cancel: bool = False) -> dict[str, Any]:
    counts = _batch_status_counts(db, batch.id)
    processed = sum(counts.get(s, 0) for s in PROCESSED_FOR_QUOTA_STATUSES)
    pending = counts.get("pending", 0) + counts.get("prepared", 0) + counts.get("awaiting_confirmation", 0)

    if cancel:
        batch.status = "cancelled"
    elif processed > 0 and pending > 0:
        batch.status = "partially_completed"
    elif processed > 0 and pending == 0:
        batch.status = "completed"
        batch.completed_at = utcnow()
    else:
        batch.status = "paused"

    if not batch.is_demo:
        sess = db.scalar(select(WhatsAppSession).where(WhatsAppSession.session_name == "primary"))
        if sess and sess.active_batch_id == batch.id:
            sess.active_batch_id = None

    db.flush()
    log_activity(
        db,
        category="batch",
        action="batch_stopped",
        severity="warning" if cancel else "info",
        entity_type="batch",
        entity_id=batch.id,
        summary=f"Stopped batch Day {batch.day_number} → status '{batch.status}'",
        is_demo=batch.is_demo,
    )
    event_broker.publish("batch_updated", {"batch_id": batch.id, "status": batch.status, "is_demo": batch.is_demo})
    return serialize_batch_summary(db, batch)


def _batch_status_counts(db: Session, batch_id: int) -> dict[str, int]:
    rows = db.execute(
        select(BatchContact.status, func.count(BatchContact.id))
        .where(BatchContact.batch_id == batch_id)
        .group_by(BatchContact.status)
    ).all()
    return {r[0]: int(r[1]) for r in rows}


def _reconcile_batch_completion(db: Session, batch: Batch) -> None:
    db.flush()
    counts = _batch_status_counts(db, batch.id)
    remaining = counts.get("pending", 0) + counts.get("prepared", 0) + counts.get("awaiting_confirmation", 0)
    if remaining == 0:
        batch.status = "completed"
        batch.completed_at = utcnow()
        if not batch.is_demo:
            sess = db.scalar(select(WhatsAppSession).where(WhatsAppSession.session_name == "primary"))
            if sess and sess.active_batch_id == batch.id:
                sess.active_batch_id = None
        log_activity(
            db,
            category="batch",
            action="batch_completed",
            severity="success",
            entity_type="batch",
            entity_id=batch.id,
            summary=f"Completed batch Day {batch.day_number} ({batch.batch_uid})",
            is_demo=batch.is_demo,
        )
        # Check if entire campaign is completed
        other_unfinished = db.scalar(
            select(func.count(Batch.id)).where(
                Batch.campaign_id == batch.campaign_id,
                Batch.status.notin_(("completed", "cancelled")),
            )
        )
        if other_unfinished == 0:
            campaign = db.get(Campaign, batch.campaign_id)
            if campaign and campaign.status == "active":
                campaign.status = "completed"


def prepare_next_contact(db: Session, batch: Batch) -> dict[str, Any]:
    """Prepare the next eligible pending contact for human confirmation in WhatsApp Web."""
    tz = get_timezone(db)
    today = today_str(tz)

    if batch.status != "in_progress":
        raise ValueError(f"Batch must be 'in_progress' to prepare contacts (currently '{batch.status}').")

    allowance = get_daily_allowance(db, is_demo=batch.is_demo, tz_name=tz)
    if allowance["remaining"] <= 0:
        pause_batch(db, batch)
        raise ValueError(f"Overall daily workload limit ({allowance['overall_daily_limit']}) reached. Batch paused.")

    # Enforce per-campaign daily limit against today's processed rows in this campaign
    campaign = db.get(Campaign, batch.campaign_id)
    if campaign:
        campaign_today_processed = db.scalar(
            select(func.count(BatchContact.id)).where(
                BatchContact.campaign_id == campaign.id,
                BatchContact.batch_id == batch.id,
                BatchContact.status.in_(list(PROCESSED_FOR_QUOTA_STATUSES)),
            )
        ) or 0
        if campaign_today_processed >= campaign.daily_limit:
            pause_batch(db, batch)
            raise ValueError(f"Per-batch daily limit ({campaign.daily_limit}) reached.")

    # Return currently awaiting contact first so uncertain/opened messages aren't skipped silently
    current = db.scalar(
        select(BatchContact)
        .where(
            BatchContact.batch_id == batch.id,
            BatchContact.status.in_(("prepared", "awaiting_confirmation")),
        )
        .order_by(BatchContact.sequence_order.asc())
    )

    if not current:
        # Loop over pending contacts and recheck consent + opt-out status immediately
        while True:
            candidate = db.scalar(
                select(BatchContact)
                .where(BatchContact.batch_id == batch.id, BatchContact.status == "pending")
                .order_by(BatchContact.sequence_order.asc())
            )
            if not candidate:
                _reconcile_batch_completion(db, batch)
                db.flush()
                return {"done": True, "batch": serialize_batch_summary(db, batch, today=today)}

            contact = db.get(Contact, candidate.contact_id)
            if not contact:
                candidate.status = "skipped"
                candidate.error_reason = "Contact record deleted"
                candidate.processed_at = utcnow()
                db.flush()
                continue

            eligible, reason = check_contact_eligibility(db, contact)
            if not eligible:
                old_status = candidate.status
                candidate.status = "opted_out" if "opt" in (reason or "").lower() or "suppression" in (reason or "").lower() else "skipped"
                candidate.error_reason = reason
                candidate.processed_at = utcnow()
                db.add(
                    MessageAttempt(
                        batch_contact_id=candidate.id,
                        campaign_id=batch.campaign_id,
                        batch_id=batch.id,
                        contact_id=contact.id,
                        action="eligibility_recheck_failed",
                        status_before=old_status,
                        status_after=candidate.status,
                        mode="demo" if batch.is_demo else "live",
                        error_reason=reason,
                    )
                )
                db.flush()
                continue

            old_status = candidate.status
            candidate.status = "awaiting_confirmation"
            candidate.processed_at = utcnow()
            db.add(
                MessageAttempt(
                    batch_contact_id=candidate.id,
                    campaign_id=batch.campaign_id,
                    batch_id=batch.id,
                    contact_id=contact.id,
                    action="prepared",
                    status_before=old_status,
                    status_after=candidate.status,
                    mode="demo" if batch.is_demo else "live",
                )
            )
            db.flush()
            current = candidate
            break

    contact = db.get(Contact, current.contact_id)
    assert contact is not None
    send_url = None if batch.is_demo else build_whatsapp_web_send_url(contact.phone, current.rendered_message)

    return {
        "done": False,
        "batch_contact_id": current.id,
        "sequence_order": current.sequence_order,
        "contact_id": contact.id,
        "name": contact.name,
        "phone": contact.phone,
        "company": contact.company,
        "city": contact.city,
        "consent_status": contact.consent_status,
        "consent_source": contact.consent_source,
        "rendered_message": current.rendered_message,
        "status": current.status,
        "whatsapp_web_url": send_url,
        "is_demo": batch.is_demo,
        "allowance": allowance,
        "batch": serialize_batch_summary(db, batch, today=today),
    }


def record_contact_outcome(
    db: Session,
    batch_contact: BatchContact,
    *,
    outcome: str,
    error_reason: str = "",
    notes: str = "",
) -> dict[str, Any]:
    """Atomically save explicit human-confirmed outcome and update daily quota."""
    allowed = {"confirmed_sent", "failed", "needs_review", "skipped", "opted_out"}
    if outcome not in allowed:
        raise ValueError(f"Unsupported outcome '{outcome}'. Expected one of {sorted(allowed)}.")

    # Never allow silently overwriting an already confirmed sent message
    if batch_contact.status == "confirmed_sent":
        raise ValueError("This message is already confirmed sent and cannot be modified.")

    batch = db.get(Batch, batch_contact.batch_id)
    if not batch:
        raise ValueError("Batch not found.")

    tz = get_timezone(db)
    today = today_str(tz)

    # Enforce daily quota if transitioning from non-quota status to quota-counted status
    already_counted = batch_contact.status in PROCESSED_FOR_QUOTA_STATUSES
    usage = get_or_create_daily_usage(db, usage_date=today, tz_name=tz, is_demo=batch.is_demo)
    overall_limit = get_overall_daily_limit(db)

    if not already_counted and usage.total_processed >= overall_limit:
        pause_batch(db, batch)
        raise ValueError(f"Overall daily workload limit ({overall_limit}) reached.")

    old_status = batch_contact.status
    batch_contact.status = outcome
    batch_contact.processed_at = utcnow()
    if outcome == "confirmed_sent":
        batch_contact.confirmed_at = utcnow()
    if error_reason:
        batch_contact.error_reason = error_reason[:255]
    if notes:
        batch_contact.notes = notes

    contact = db.get(Contact, batch_contact.contact_id)
    if outcome == "opted_out" and contact:
        record_consent_change(
            db,
            contact,
            status="opted_out",
            source="batch_opt_out",
            notes=notes or "Contact opted out during batch workflow",
        )

    # Update daily usage atomically
    if not already_counted:
        usage.total_processed += 1
        if outcome == "confirmed_sent":
            usage.confirmed_sent += 1
        elif outcome == "failed":
            usage.failed += 1
        elif outcome == "skipped":
            usage.skipped += 1
        elif outcome == "needs_review":
            usage.needs_review += 1
        elif outcome == "opted_out":
            usage.opted_out += 1
    elif old_status != outcome:
        # Adjust category bucket when resolving needs_review -> confirmed_sent/failed/etc.
        for field in ("confirmed_sent", "failed", "skipped", "needs_review", "opted_out"):
            if old_status == field and getattr(usage, field) > 0:
                setattr(usage, field, getattr(usage, field) - 1)
            if outcome == field:
                setattr(usage, field, getattr(usage, field) + 1)

    db.add(
        MessageAttempt(
            batch_contact_id=batch_contact.id,
            campaign_id=batch.campaign_id,
            batch_id=batch.id,
            contact_id=batch_contact.contact_id,
            action=f"outcome_{outcome}",
            status_before=old_status,
            status_after=outcome,
            mode="demo" if batch.is_demo else "live",
            error_reason=error_reason or None,
            notes=notes or None,
        )
    )

    _reconcile_batch_completion(db, batch)
    db.flush()

    # Stop/pause automatically if quota just maxed out
    if usage.total_processed >= overall_limit and batch.status == "in_progress":
        pause_batch(db, batch)

    masked = mask_phone(contact.phone if contact else "")
    log_activity(
        db,
        category="message",
        action=f"message_{outcome}",
        severity="success" if outcome == "confirmed_sent" else ("warning" if outcome in ("needs_review", "opted_out") else "error" if outcome == "failed" else "info"),
        entity_type="batch_contact",
        entity_id=batch_contact.id,
        summary=f"Contact {masked} marked '{outcome}' in batch Day {batch.day_number}",
        is_demo=batch.is_demo,
    )
    event_broker.publish("batch_updated", {"batch_id": batch.id, "status": batch.status, "is_demo": batch.is_demo})

    return {
        "batch_contact_id": batch_contact.id,
        "status": batch_contact.status,
        "batch": serialize_batch_summary(db, batch, today=today),
        "allowance": get_daily_allowance(db, is_demo=batch.is_demo, tz_name=tz),
    }


def simulate_demo_progress(
    db: Session,
    batch: Batch,
    *,
    count: int = 10,
    failure_rate: float = 0.05,
) -> dict[str, Any]:
    """Process synthetic demo contacts safely — NEVER contacts WhatsApp."""
    if not batch.is_demo:
        raise ValueError("Simulation is strictly restricted to Demo Mode batches.")

    tz = get_timezone(db)
    today = today_str(tz)
    if batch.planned_date > today:
        raise ValueError(f"Batch Day {batch.day_number} is locked until {batch.planned_date}.")

    if batch.status not in ("in_progress",):
        start_or_resume_batch(db, batch)

    processed_now = 0
    results = {"confirmed_sent": 0, "failed": 0, "needs_review": 0, "skipped": 0}
    stopped_reason = None

    for i in range(max(1, min(count, 200))):
        allowance = get_daily_allowance(db, is_demo=True, tz_name=tz)
        if allowance["remaining"] <= 0:
            stopped_reason = f"Overall daily workload limit ({allowance['overall_daily_limit']}) reached."
            pause_batch(db, batch)
            break

        next_item = db.scalar(
            select(BatchContact)
            .where(BatchContact.batch_id == batch.id, BatchContact.status.in_(("pending", "awaiting_confirmation", "prepared")))
            .order_by(BatchContact.sequence_order.asc())
        )
        if not next_item:
            _reconcile_batch_completion(db, batch)
            stopped_reason = "All contacts in this batch are processed."
            break

        # Deterministic demo outcomes including realistic failures & uncertain review item
        step_idx = next_item.sequence_order
        if failure_rate > 0 and step_idx % 19 == 0:
            outcome = "failed"
            err = "Simulated: number unavailable on WhatsApp (demo)"
        elif failure_rate > 0 and step_idx % 31 == 0:
            outcome = "needs_review"
            err = "Simulated: uncertain send state — manual review required (demo)"
        else:
            outcome = "confirmed_sent"
            err = ""

        record_contact_outcome(
            db,
            next_item,
            outcome=outcome,
            error_reason=err,
            notes="Simulated in Demo Mode (no real message sent)",
        )
        results[outcome] += 1
        processed_now += 1

    return {
        "processed_now": processed_now,
        "outcomes": results,
        "stopped_reason": stopped_reason,
        "batch": serialize_batch_summary(db, batch, today=today),
        "allowance": get_daily_allowance(db, is_demo=True, tz_name=tz),
    }


def regenerate_remaining_batches(db: Session, campaign: Campaign, new_daily_limit: int) -> list[dict[str, Any]]:
    """Preserve completed/started batches and regenerate remaining untouched contacts."""
    if new_daily_limit < 1:
        raise ValueError("Daily limit must be at least 1.")
    campaign.daily_limit = new_daily_limit
    db.flush()
    generate_batches_for_campaign(db, campaign, preserve_completed=True)
    log_activity(
        db,
        category="campaign",
        action="batches_regenerated",
        severity="info",
        entity_type="campaign",
        entity_id=campaign.id,
        summary=f"Regenerated remaining batches for '{campaign.name}' with daily limit {new_daily_limit}",
        is_demo=campaign.is_demo,
    )
    batches = db.scalars(
        select(Batch).where(Batch.campaign_id == campaign.id).order_by(Batch.day_number.asc())
    ).all()
    return [serialize_batch_summary(db, b) for b in batches]
