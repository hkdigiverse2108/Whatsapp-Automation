"""Contacts, Excel/CSV import, groups, consent, and suppression list routes."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse, Response
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import settings
from app.database import get_db
from app.models import (
    ConsentRecord,
    Contact,
    ContactGroup,
    ContactGroupMember,
    ImportHistory,
    SuppressionEntry,
)
from app.schemas import (
    ConsentUpdateRequest,
    ContactCreate,
    ContactUpdate,
    GroupCreate,
    SuppressionCreate,
)
from app.services.consent_service import (
    add_to_suppression_list,
    normalize_consent_status,
    record_consent_change,
)
from app.services.contact_service import (
    generate_sample_excel_bytes,
    import_contacts_from_file,
    preview_upload,
)
from app.services.settings_service import get_setting, is_demo_mode, log_activity
from app.utils.phone import normalize_phone
from app.utils.security import ensure_within_dir, sanitize_text_input

router = APIRouter(prefix="/api", tags=["contacts"])

MAX_UPLOAD_BYTES = 15 * 1024 * 1024


def _serialize_contact(c: Contact) -> dict[str, Any]:
    return {
        "id": c.id,
        "name": c.name,
        "phone": c.phone,
        "raw_phone": c.raw_phone,
        "country_code": c.country_code,
        "company": c.company,
        "email": c.email,
        "city": c.city,
        "consent_status": c.consent_status,
        "consent_date": c.consent_date,
        "consent_source": c.consent_source,
        "consent_verified": c.consent_verified,
        "eligible": c.consent_status == "opted_in" and bool(c.consent_source or c.consent_verified),
        "notes": c.notes,
        "tags": c.tags,
        "is_demo": c.is_demo,
        "created_at": c.created_at.isoformat(),
        "updated_at": c.updated_at.isoformat(),
    }


@router.get("/contacts/sample-template")
def download_sample_template():
    data = generate_sample_excel_bytes()
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="hk_connect_sample_contacts.xlsx"'},
    )


@router.post("/contacts/preview-upload")
async def preview_contact_upload(file: UploadFile = File(...)):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".xlsx", ".xlsm", ".csv"):
        raise HTTPException(400, "Only .xlsx and .csv files are supported.")
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(400, "File exceeds 15 MB limit.")
    try:
        return preview_upload(content, file.filename or "upload.xlsx")
    except Exception as exc:
        raise HTTPException(400, f"Could not parse spreadsheet: {exc}")


@router.post("/contacts/import")
async def import_contacts(
    file: UploadFile = File(...),
    column_mapping: str = Form(default=""),
    group_name: str = Form(default=""),
    default_country_code: str = Form(default=""),
    demo: bool | None = Form(default=None),
    db: Session = Depends(get_db),
):
    ext = Path(file.filename or "").suffix.lower()
    if ext not in (".xlsx", ".xlsm", ".csv"):
        raise HTTPException(400, "Only .xlsx and .csv files are supported.")
    content = await file.read()
    if len(content) > MAX_UPLOAD_BYTES:
        raise HTTPException(400, "File exceeds 15 MB limit.")

    mapping_dict = None
    if column_mapping.strip():
        try:
            mapping_dict = json.loads(column_mapping)
        except json.JSONDecodeError:
            raise HTTPException(400, "Invalid column mapping JSON.")

    use_demo = is_demo_mode(db) if demo is None else demo
    try:
        result = import_contacts_from_file(
            db,
            file_bytes=content,
            filename=file.filename or "upload.xlsx",
            column_mapping=mapping_dict,
            group_name=group_name or None,
            default_country_code=default_country_code or None,
            is_demo=use_demo,
        )
        db.commit()
        return result
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.get("/imports/history")
def get_import_history(demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    rows = db.scalars(
        select(ImportHistory).where(ImportHistory.is_demo == use_demo).order_by(ImportHistory.created_at.desc()).limit(50)
    ).all()
    return [
        {
            "id": r.id,
            "filename": r.filename,
            "file_type": r.file_type,
            "total_rows": r.total_rows,
            "valid_contacts": r.valid_contacts,
            "invalid_contacts": r.invalid_contacts,
            "duplicate_contacts": r.duplicate_contacts,
            "eligible_contacts": r.eligible_contacts,
            "excluded_contacts": r.excluded_contacts,
            "rejected_file": r.rejected_file_path,
            "group_name": r.group_name,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


@router.get("/imports/rejected/{filename}")
def download_rejected_file(filename: str):
    if "/" in filename or "\\" in filename or ".." in filename:
        raise HTTPException(400, "Invalid filename.")
    try:
        path = ensure_within_dir(settings.exports_path / filename, settings.exports_path)
    except ValueError:
        raise HTTPException(403, "Forbidden file path.")
    if not path.exists():
        raise HTTPException(404, "Rejected rows file not found.")
    return FileResponse(path, filename=filename)


@router.get("/contacts")
def list_contacts(
    search: str = "",
    consent_status: str = "all",
    group_id: int | None = None,
    page: int = 1,
    page_size: int = 50,
    demo: bool | None = None,
    db: Session = Depends(get_db),
):
    use_demo = is_demo_mode(db) if demo is None else demo
    page = max(1, page)
    page_size = max(1, min(page_size, 200))

    stmt = select(Contact).where(Contact.is_demo == use_demo)
    if group_id:
        stmt = stmt.join(ContactGroupMember, ContactGroupMember.contact_id == Contact.id).where(
            ContactGroupMember.group_id == group_id
        )
    if consent_status and consent_status != "all":
        stmt = stmt.where(Contact.consent_status == consent_status)
    if search.strip():
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            (Contact.name.ilike(like))
            | (Contact.phone.ilike(like))
            | (Contact.company.ilike(like))
            | (Contact.city.ilike(like))
            | (Contact.tags.ilike(like))
        )

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.order_by(Contact.id.desc()).offset((page - 1) * page_size).limit(page_size)
    ).all()
    return {
        "total": total,
        "page": page,
        "page_size": page_size,
        "items": [_serialize_contact(c) for c in rows],
    }


@router.post("/contacts", status_code=201)
def create_contact(payload: ContactCreate, demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    default_cc = payload.country_code or str(get_setting(db, "default_country_code", "+91"))
    norm_phone, resolved_cc, err = normalize_phone(payload.phone, default_cc, default_country_code=default_cc)
    if err or not norm_phone:
        raise HTTPException(400, err or "Invalid phone number.")

    existing = db.scalar(
        select(Contact).where(Contact.phone == norm_phone, Contact.is_demo == use_demo)
    )
    if existing:
        raise HTTPException(409, f"A contact with phone {norm_phone} already exists.")

    c_status = normalize_consent_status(payload.consent_status)
    contact = Contact(
        name=sanitize_text_input(payload.name, 160),
        phone=norm_phone,
        raw_phone=payload.phone,
        country_code=resolved_cc,
        company=sanitize_text_input(payload.company, 160),
        email=sanitize_text_input(payload.email, 160),
        city=sanitize_text_input(payload.city, 120),
        consent_status=c_status,
        consent_date=payload.consent_date,
        consent_source=sanitize_text_input(payload.consent_source, 200),
        consent_verified=c_status == "opted_in" and bool(payload.consent_source),
        notes=sanitize_text_input(payload.notes, 1000),
        tags=sanitize_text_input(payload.tags, 300),
        is_demo=use_demo,
    )
    db.add(contact)
    db.flush()

    db.add(
        ConsentRecord(
            contact_id=contact.id,
            status=c_status,
            consent_date=payload.consent_date,
            source=payload.consent_source or "manual_entry",
            verified_by="local_user",
        )
    )
    if c_status == "opted_out":
        add_to_suppression_list(db, phone=norm_phone, contact_id=contact.id, source="manual_entry", is_demo=use_demo)

    for gid in payload.group_ids:
        db.add(ContactGroupMember(group_id=gid, contact_id=contact.id))

    db.commit()
    return _serialize_contact(contact)


@router.put("/contacts/{contact_id}")
def update_contact(contact_id: int, payload: ContactUpdate, db: Session = Depends(get_db)):
    contact = db.get(Contact, contact_id)
    if not contact:
        raise HTTPException(404, "Contact not found.")

    if payload.phone is not None:
        norm_phone, resolved_cc, err = normalize_phone(
            payload.phone, payload.country_code or contact.country_code
        )
        if err or not norm_phone:
            raise HTTPException(400, err or "Invalid phone number.")
        contact.phone = norm_phone
        contact.country_code = resolved_cc
    elif payload.country_code is not None:
        contact.country_code = payload.country_code

    for field in ("name", "company", "email", "city", "notes", "tags"):
        val = getattr(payload, field)
        if val is not None:
            setattr(contact, field, sanitize_text_input(val, 1000 if field == "notes" else 200))

    if payload.consent_status is not None or payload.consent_source is not None:
        record_consent_change(
            db,
            contact,
            status=payload.consent_status or contact.consent_status,
            source=payload.consent_source if payload.consent_source is not None else contact.consent_source,
            consent_date=payload.consent_date or contact.consent_date,
            notes="Updated from contacts editor",
        )

    db.commit()
    return _serialize_contact(contact)


@router.delete("/contacts/{contact_id}")
def delete_contact(contact_id: int, db: Session = Depends(get_db)):
    contact = db.get(Contact, contact_id)
    if not contact:
        raise HTTPException(404, "Contact not found.")
    db.delete(contact)
    log_activity(
        db,
        category="contact",
        action="contact_deleted",
        severity="info",
        summary=f"Deleted contact '{contact.name or contact.id}'",
        is_demo=contact.is_demo,
    )
    db.commit()
    return {"deleted": True, "id": contact_id}


@router.post("/contacts/{contact_id}/consent")
def update_contact_consent(contact_id: int, payload: ConsentUpdateRequest, db: Session = Depends(get_db)):
    contact = db.get(Contact, contact_id)
    if not contact:
        raise HTTPException(404, "Contact not found.")
    rec = record_consent_change(
        db,
        contact,
        status=payload.status,
        source=payload.source,
        consent_date=payload.consent_date,
        verified_by=payload.verified_by,
        notes=payload.notes,
    )
    db.commit()
    return {"contact": _serialize_contact(contact), "consent_record_id": rec.id}


@router.get("/contacts/{contact_id}/consent-history")
def get_consent_history(contact_id: int, db: Session = Depends(get_db)):
    rows = db.scalars(
        select(ConsentRecord)
        .where(ConsentRecord.contact_id == contact_id)
        .order_by(ConsentRecord.created_at.desc())
    ).all()
    return [
        {
            "id": r.id,
            "status": r.status,
            "consent_date": r.consent_date,
            "source": r.source,
            "verified_by": r.verified_by,
            "notes": r.notes,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


# Groups
@router.get("/groups")
def list_groups(demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    groups = db.scalars(
        select(ContactGroup).where(ContactGroup.is_demo == use_demo).order_by(ContactGroup.created_at.desc())
    ).all()
    result = []
    for g in groups:
        total = (
            db.scalar(
                select(func.count(ContactGroupMember.id)).where(ContactGroupMember.group_id == g.id)
            )
            or 0
        )
        eligible = (
            db.scalar(
                select(func.count(ContactGroupMember.id))
                .join(Contact, Contact.id == ContactGroupMember.contact_id)
                .where(
                    ContactGroupMember.group_id == g.id,
                    Contact.consent_status == "opted_in",
                    Contact.consent_source != "",
                )
            )
            or 0
        )
        result.append(
            {
                "id": g.id,
                "name": g.name,
                "description": g.description,
                "color": g.color,
                "total_members": total,
                "eligible_members": eligible,
                "created_at": g.created_at.isoformat(),
            }
        )
    return result


@router.post("/groups", status_code=201)
def create_group(payload: GroupCreate, demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    clean_name = sanitize_text_input(payload.name, 120)
    if not clean_name:
        raise HTTPException(400, "Group name is required.")
    existing = db.scalar(
        select(ContactGroup).where(ContactGroup.name == clean_name, ContactGroup.is_demo == use_demo)
    )
    if existing:
        raise HTTPException(409, "Group with this name already exists.")
    g = ContactGroup(
        name=clean_name,
        description=sanitize_text_input(payload.description, 500),
        color=payload.color,
        is_demo=use_demo,
    )
    db.add(g)
    db.commit()
    return {"id": g.id, "name": g.name, "description": g.description, "color": g.color}


@router.delete("/groups/{group_id}")
def delete_group(group_id: int, db: Session = Depends(get_db)):
    g = db.get(ContactGroup, group_id)
    if not g:
        raise HTTPException(404, "Group not found.")
    db.delete(g)
    db.commit()
    return {"deleted": True}


# Suppression / Global Opt-Out list
@router.get("/suppression")
def list_suppression(demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    rows = db.scalars(
        select(SuppressionEntry)
        .where(SuppressionEntry.is_demo == use_demo)
        .order_by(SuppressionEntry.suppressed_at.desc())
    ).all()
    return [
        {
            "id": r.id,
            "phone": r.phone,
            "contact_id": r.contact_id,
            "reason": r.reason,
            "source": r.source,
            "suppressed_at": r.suppressed_at.isoformat(),
        }
        for r in rows
    ]


@router.post("/suppression", status_code=201)
def add_suppression(payload: SuppressionCreate, demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    norm_phone, _, err = normalize_phone(payload.phone)
    if err or not norm_phone:
        raise HTTPException(400, err or "Invalid phone number.")
    contact = db.scalar(select(Contact).where(Contact.phone == norm_phone, Contact.is_demo == use_demo))
    entry = add_to_suppression_list(
        db,
        phone=norm_phone,
        contact_id=contact.id if contact else None,
        reason=sanitize_text_input(payload.reason, 255),
        source=sanitize_text_input(payload.source, 120),
        is_demo=use_demo,
    )
    if contact:
        contact.consent_status = "opted_out"
        contact.consent_verified = False
    db.commit()
    return {"id": entry.id, "phone": entry.phone, "reason": entry.reason}


@router.delete("/suppression/{entry_id}")
def remove_suppression(entry_id: int, db: Session = Depends(get_db)):
    entry = db.get(SuppressionEntry, entry_id)
    if not entry:
        raise HTTPException(404, "Suppression entry not found.")
    db.delete(entry)
    db.commit()
    return {"deleted": True}
