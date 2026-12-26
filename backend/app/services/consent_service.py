"""Consent validation, audit history, and global opt-out suppression service."""
from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ConsentRecord, Contact, SuppressionEntry, utcnow
from app.services.settings_service import log_activity
from app.utils.phone import mask_phone


OPT_IN_TOKENS = {"opted_in", "opted-in", "opted in", "yes", "true", "1", "consented", "approved", "verified"}
OPT_OUT_TOKENS = {"opted_out", "opted-out", "opted out", "no", "false", "0", "unsubscribed", "stop", "rejected"}
PENDING_TOKENS = {"pending", "awaiting", "requested"}


def normalize_consent_status(raw: str | None) -> str:
    if not raw:
        return "unknown"
    text = str(raw).strip().lower()
    if text in OPT_IN_TOKENS:
        return "opted_in"
    if text in OPT_OUT_TOKENS:
        return "opted_out"
    if text in PENDING_TOKENS:
        return "pending"
    return "unknown"


def is_phone_suppressed(db: Session, phone: str, *, is_demo: bool = False) -> bool:
    entry = db.scalar(
        select(SuppressionEntry.id).where(
            SuppressionEntry.phone == phone,
            SuppressionEntry.is_demo == is_demo,
        )
    )
    return entry is not None


def check_contact_eligibility(
    db: Session, contact: Contact
) -> tuple[bool, str | None]:
    """Recheck whether a contact is legally/policy eligible for campaign messaging."""
    if is_phone_suppressed(db, contact.phone, is_demo=contact.is_demo):
        return False, "Contact is on global opt-out suppression list"
    if contact.consent_status == "opted_out":
        return False, "Contact has opted out"
    if contact.consent_status != "opted_in":
        return False, f"Consent status is '{contact.consent_status}' (explicit opt-in required)"
    if not contact.consent_source and not contact.consent_verified:
        return False, "Missing documented consent source"
    return True, None


def record_consent_change(
    db: Session,
    contact: Contact,
    *,
    status: str,
    source: str = "",
    consent_date: str | None = None,
    verified_by: str = "local_user",
    notes: str = "",
) -> ConsentRecord:
    norm_status = normalize_consent_status(status)
    contact.consent_status = norm_status
    if source:
        contact.consent_source = source
    if consent_date:
        contact.consent_date = consent_date
    if norm_status == "opted_in":
        contact.consent_verified = True
        # Remove from suppression only if explicitly re-opted in manually with source
        if source:
            existing_sup = db.scalar(
                select(SuppressionEntry).where(
                    SuppressionEntry.phone == contact.phone,
                    SuppressionEntry.is_demo == contact.is_demo,
                )
            )
            if existing_sup:
                db.delete(existing_sup)
    elif norm_status == "opted_out":
        contact.consent_verified = False
        add_to_suppression_list(
            db,
            phone=contact.phone,
            contact_id=contact.id,
            reason=notes or "Contact marked opted out",
            source=source or "manual",
            is_demo=contact.is_demo,
        )

    rec = ConsentRecord(
        contact_id=contact.id,
        status=norm_status,
        consent_date=consent_date or contact.consent_date,
        source=source or contact.consent_source,
        verified_by=verified_by,
        notes=notes,
    )
    db.add(rec)
    db.flush()

    log_activity(
        db,
        category="consent",
        action="consent_updated",
        severity="warning" if norm_status == "opted_out" else "info",
        entity_type="contact",
        entity_id=contact.id,
        summary=f"Consent updated to '{norm_status}' for {contact.name or mask_phone(contact.phone)}",
        details={"phone_masked": mask_phone(contact.phone), "status": norm_status, "source": source},
        is_demo=contact.is_demo,
    )
    return rec


def add_to_suppression_list(
    db: Session,
    *,
    phone: str,
    contact_id: int | None = None,
    reason: str = "Unsubscribed / Opted out",
    source: str = "manual",
    is_demo: bool = False,
) -> SuppressionEntry:
    existing = db.scalar(
        select(SuppressionEntry).where(
            SuppressionEntry.phone == phone,
            SuppressionEntry.is_demo == is_demo,
        )
    )
    if existing:
        existing.reason = reason
        existing.source = source
        existing.suppressed_at = utcnow()
        db.flush()
        return existing

    entry = SuppressionEntry(
        phone=phone,
        contact_id=contact_id,
        reason=reason,
        source=source,
        is_demo=is_demo,
    )
    db.add(entry)
    db.flush()
    return entry
