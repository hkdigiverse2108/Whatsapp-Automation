"""Campaign creation, immutable message versioning, duplication, and lifecycle management."""
from __future__ import annotations

import math
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    Batch,
    BatchContact,
    Campaign,
    CampaignContact,
    Contact,
    ContactGroupMember,
    MessageTemplate,
    MessageVersion,
)
from app.services.batch_service import generate_batches_for_campaign, serialize_batch_summary
from app.services.consent_service import check_contact_eligibility
from app.services.settings_service import get_timezone, log_activity
from app.utils.security import sanitize_text_input
from app.utils.timezone import generate_planned_dates, today_str


def resolve_selected_contacts(
    db: Session,
    *,
    group_id: int | None = None,
    contact_ids: list[int] | None = None,
    is_demo: bool = False,
) -> list[Contact]:
    if group_id is not None:
        members = db.scalars(
            select(Contact)
            .join(ContactGroupMember, ContactGroupMember.contact_id == Contact.id)
            .where(ContactGroupMember.group_id == group_id, Contact.is_demo == is_demo)
            .order_by(Contact.id.asc())
        ).all()
        return list(members)

    if contact_ids:
        contacts_map = {
            c.id: c
            for c in db.scalars(
                select(Contact).where(Contact.id.in_(contact_ids), Contact.is_demo == is_demo)
            ).all()
        }
        return [contacts_map[cid] for cid in contact_ids if cid in contacts_map]

    return []


def create_campaign_with_batches(
    db: Session,
    *,
    name: str,
    client_name: str = "",
    description: str = "",
    campaign_type: str = "Follow-up",
    start_date: str | None = None,
    daily_limit: int = 70,
    skip_weekends: bool = False,
    message_body: str,
    template_id: int | None = None,
    template_name: str = "Custom Message",
    include_opt_out: bool = False,
    opt_out_text: str = "Reply STOP to opt out of future messages.",
    media_path: str | None = None,
    media_filename: str | None = None,
    group_id: int | None = None,
    contact_ids: list[int] | None = None,
    is_demo: bool = False,
) -> dict[str, Any]:
    if daily_limit < 1:
        raise ValueError("Daily limit must be at least 1.")
    clean_name = sanitize_text_input(name, 180)
    if not clean_name:
        raise ValueError("Campaign name is required.")
    clean_body = sanitize_text_input(message_body, 4000)
    if not clean_body:
        raise ValueError("Message body is required.")

    tz = get_timezone(db)
    resolved_start = (start_date or today_str(tz))[:10]

    selected_contacts = resolve_selected_contacts(
        db, group_id=group_id, contact_ids=contact_ids, is_demo=is_demo
    )
    if not selected_contacts:
        raise ValueError("Please select at least one contact or contact group.")

    # Resolve template metadata if provided
    if template_id:
        tpl = db.get(MessageTemplate, template_id)
        if tpl:
            template_name = tpl.name

    # Store immutable message version snapshot
    mv = MessageVersion(
        template_id=template_id,
        template_name=template_name,
        body=clean_body,
        include_opt_out=include_opt_out,
        opt_out_text=opt_out_text if include_opt_out else None,
        media_path=media_path,
        media_filename=media_filename,
    )
    db.add(mv)
    db.flush()

    campaign = Campaign(
        name=clean_name,
        client_name=sanitize_text_input(client_name, 160),
        description=sanitize_text_input(description, 2000),
        campaign_type=sanitize_text_input(campaign_type, 80) or "Follow-up",
        start_date=resolved_start,
        daily_limit=daily_limit,
        skip_weekends=skip_weekends,
        status="active",
        message_version_id=mv.id,
        total_contacts=len(selected_contacts),
        is_demo=is_demo,
    )
    db.add(campaign)
    db.flush()

    eligible_ids: list[int] = []
    excluded_count = 0
    seen_ids: set[int] = set()

    for idx, contact in enumerate(selected_contacts, start=1):
        if contact.id in seen_ids:
            continue
        seen_ids.add(contact.id)
        eligible, reason = check_contact_eligibility(db, contact)
        db.add(
            CampaignContact(
                campaign_id=campaign.id,
                contact_id=contact.id,
                sequence_order=idx,
                eligibility_status="eligible" if eligible else "excluded",
                exclusion_reason=reason,
            )
        )
        if eligible:
            eligible_ids.append(contact.id)
        else:
            excluded_count += 1

    if not eligible_ids:
        raise ValueError(
            "None of the selected contacts are eligible (explicit opted-in consent with source is required)."
        )

    campaign.total_contacts = len(seen_ids)
    campaign.eligible_contacts = len(eligible_ids)
    campaign.excluded_contacts = excluded_count
    db.flush()

    batches = generate_batches_for_campaign(
        db, campaign, eligible_contact_ids=eligible_ids, preserve_completed=False
    )

    log_activity(
        db,
        category="campaign",
        action="campaign_created",
        severity="success",
        entity_type="campaign",
        entity_id=campaign.id,
        summary=f"Created campaign '{campaign.name}' with {len(eligible_ids)} eligible contacts across {len(batches)} batches",
        details={"daily_limit": daily_limit, "excluded": excluded_count},
        is_demo=is_demo,
    )

    return serialize_campaign(db, campaign, include_batches=True)


def serialize_campaign(db: Session, campaign: Campaign, *, include_batches: bool = False) -> dict[str, Any]:
    mv = db.get(MessageVersion, campaign.message_version_id) if campaign.message_version_id else None
    batch_rows = list(
        db.scalars(
            select(Batch).where(Batch.campaign_id == campaign.id).order_by(Batch.day_number.asc())
        ).all()
    )

    status_counts_raw = db.execute(
        select(BatchContact.status, func.count(BatchContact.id))
        .where(BatchContact.campaign_id == campaign.id)
        .group_by(BatchContact.status)
    ).all()
    counts = {r[0]: int(r[1]) for r in status_counts_raw}

    confirmed_sent = counts.get("confirmed_sent", 0)
    failed = counts.get("failed", 0)
    skipped = counts.get("skipped", 0)
    opted_out = counts.get("opted_out", 0)
    needs_review = counts.get("needs_review", 0)
    processed = confirmed_sent + failed + skipped + opted_out + needs_review
    pending = counts.get("pending", 0) + counts.get("prepared", 0) + counts.get("awaiting_confirmation", 0)
    total_batched = sum(counts.values())
    progress_pct = round((processed / total_batched) * 100, 1) if total_batched > 0 else 0.0

    est_completion = batch_rows[-1].planned_date if batch_rows else campaign.start_date
    total_batches = len(batch_rows) if batch_rows else (
        math.ceil(campaign.eligible_contacts / campaign.daily_limit) if campaign.daily_limit > 0 else 0
    )

    data: dict[str, Any] = {
        "id": campaign.id,
        "name": campaign.name,
        "client_name": campaign.client_name,
        "description": campaign.description,
        "campaign_type": campaign.campaign_type,
        "start_date": campaign.start_date,
        "estimated_completion_date": est_completion,
        "daily_limit": campaign.daily_limit,
        "skip_weekends": campaign.skip_weekends,
        "status": campaign.status,
        "total_contacts": campaign.total_contacts,
        "eligible_contacts": campaign.eligible_contacts,
        "excluded_contacts": campaign.excluded_contacts,
        "total_batches": total_batches,
        "completed_batches": sum(1 for b in batch_rows if b.status == "completed"),
        "processed_contacts": processed,
        "confirmed_sent": confirmed_sent,
        "failed": failed,
        "skipped": skipped,
        "opted_out": opted_out,
        "needs_review": needs_review,
        "pending_contacts": pending,
        "progress_pct": progress_pct,
        "is_demo": campaign.is_demo,
        "message_version": {
            "id": mv.id,
            "template_id": mv.template_id,
            "template_name": mv.template_name,
            "body": mv.body,
            "include_opt_out": mv.include_opt_out,
            "opt_out_text": mv.opt_out_text,
            "media_filename": mv.media_filename,
        }
        if mv
        else None,
        "created_at": campaign.created_at.isoformat(),
        "updated_at": campaign.updated_at.isoformat(),
    }
    if include_batches:
        data["batches"] = [serialize_batch_summary(db, b) for b in batch_rows]
    return data


def preview_batch_plan(
    *,
    eligible_count: int,
    daily_limit: int,
    start_date: str,
    skip_weekends: bool = False,
) -> dict[str, Any]:
    if eligible_count <= 0 or daily_limit <= 0:
        return {"total_batches": 0, "estimated_completion_date": start_date, "batches": []}
    total_batches = math.ceil(eligible_count / daily_limit)
    dates = generate_planned_dates(start_date, total_batches, skip_weekends=skip_weekends)
    plan = []
    for i in range(total_batches):
        start_num = i * daily_limit + 1
        end_num = min(eligible_count, (i + 1) * daily_limit)
        plan.append(
            {
                "day_number": i + 1,
                "planned_date": dates[i],
                "contact_range_start": start_num,
                "contact_range_end": end_num,
                "total": end_num - start_num + 1,
            }
        )
    return {
        "total_batches": total_batches,
        "estimated_completion_date": dates[-1],
        "batches": plan,
    }


def duplicate_campaign(db: Session, source: Campaign) -> dict[str, Any]:
    mv = db.get(MessageVersion, source.message_version_id) if source.message_version_id else None
    contact_ids = [
        cc.contact_id
        for cc in db.scalars(
            select(CampaignContact)
            .where(CampaignContact.campaign_id == source.id)
            .order_by(CampaignContact.sequence_order.asc())
        ).all()
    ]
    return create_campaign_with_batches(
        db,
        name=f"{source.name} (Copy)",
        client_name=source.client_name,
        description=source.description,
        campaign_type=source.campaign_type,
        start_date=today_str(get_timezone(db)),
        daily_limit=source.daily_limit,
        skip_weekends=source.skip_weekends,
        message_body=mv.body if mv else "",
        template_id=mv.template_id if mv else None,
        template_name=mv.template_name if mv else "Custom Message",
        include_opt_out=mv.include_opt_out if mv else False,
        opt_out_text=mv.opt_out_text or "Reply STOP to opt out of future messages." if mv else "",
        contact_ids=contact_ids,
        is_demo=source.is_demo,
    )
