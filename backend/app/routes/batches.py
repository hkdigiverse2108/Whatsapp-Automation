"""Daily batch execution, contact-by-contact confirmation, and demo simulation routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Batch, BatchContact, Contact
from app.schemas import OutcomeRequest, SimulateRequest
from app.services.batch_service import (
    get_daily_allowance,
    pause_batch,
    prepare_next_contact,
    record_contact_outcome,
    serialize_batch_summary,
    simulate_demo_progress,
    start_or_resume_batch,
    stop_batch,
)
from app.services.report_service import build_report_excel_bytes, query_report_rows
from app.services.settings_service import is_demo_mode

router = APIRouter(prefix="/api/batches", tags=["batches"])


@router.get("")
def list_batches(
    campaign_id: int | None = None,
    status: str = "all",
    demo: bool | None = None,
    db: Session = Depends(get_db),
):
    use_demo = is_demo_mode(db) if demo is None else demo
    stmt = select(Batch).where(Batch.is_demo == use_demo)
    if campaign_id:
        stmt = stmt.where(Batch.campaign_id == campaign_id)
    if status and status != "all":
        stmt = stmt.where(Batch.status == status)
    rows = db.scalars(stmt.order_by(Batch.planned_date.asc(), Batch.campaign_id.asc(), Batch.day_number.asc())).all()
    return {
        "allowance": get_daily_allowance(db, is_demo=use_demo),
        "items": [serialize_batch_summary(db, b) for b in rows],
    }


@router.get("/allowance")
def get_allowance(demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    return get_daily_allowance(db, is_demo=use_demo)


@router.get("/{batch_id}")
def get_batch_detail(batch_id: int, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    return serialize_batch_summary(db, batch)


@router.get("/{batch_id}/contacts")
def get_batch_contacts(batch_id: int, status: str = "all", db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    stmt = (
        select(BatchContact, Contact)
        .join(Contact, Contact.id == BatchContact.contact_id)
        .where(BatchContact.batch_id == batch_id)
    )
    if status and status != "all":
        stmt = stmt.where(BatchContact.status == status)
    rows = db.execute(stmt.order_by(BatchContact.sequence_order.asc())).all()
    return {
        "batch": serialize_batch_summary(db, batch),
        "items": [
            {
                "batch_contact_id": bc.id,
                "contact_id": c.id,
                "sequence_order": bc.sequence_order,
                "name": c.name,
                "phone": c.phone,
                "company": c.company,
                "city": c.city,
                "consent_status": c.consent_status,
                "consent_source": c.consent_source,
                "rendered_message": bc.rendered_message,
                "status": bc.status,
                "processed_at": bc.processed_at.isoformat() if bc.processed_at else None,
                "confirmed_at": bc.confirmed_at.isoformat() if bc.confirmed_at else None,
                "error_reason": bc.error_reason or "",
                "notes": bc.notes or "",
            }
            for bc, c in rows
        ],
    }


@router.post("/{batch_id}/start")
def start_batch(batch_id: int, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    try:
        res = start_or_resume_batch(db, batch)
        db.commit()
        return res
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.post("/{batch_id}/pause")
def pause_batch_route(batch_id: int, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    res = pause_batch(db, batch)
    db.commit()
    return res


@router.post("/{batch_id}/resume")
def resume_batch_route(batch_id: int, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    try:
        res = start_or_resume_batch(db, batch)
        db.commit()
        return res
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.post("/{batch_id}/stop")
def stop_batch_route(batch_id: int, cancel: bool = False, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    res = stop_batch(db, batch, cancel=cancel)
    db.commit()
    return res


@router.post("/{batch_id}/next-contact")
def next_contact_route(batch_id: int, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    try:
        res = prepare_next_contact(db, batch)
        db.commit()
        return res
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.post("/contacts/{batch_contact_id}/outcome")
def record_outcome_route(batch_contact_id: int, payload: OutcomeRequest, db: Session = Depends(get_db)):
    bc = db.get(BatchContact, batch_contact_id)
    if not bc:
        raise HTTPException(404, "Batch contact record not found.")
    try:
        res = record_contact_outcome(
            db,
            bc,
            outcome=payload.outcome,
            error_reason=payload.error_reason,
            notes=payload.notes,
        )
        db.commit()
        return res
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.post("/{batch_id}/simulate")
def simulate_batch_route(batch_id: int, payload: SimulateRequest, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    try:
        res = simulate_demo_progress(db, batch, count=payload.count, failure_rate=payload.failure_rate)
        db.commit()
        return res
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.get("/{batch_id}/export")
def export_batch_report(batch_id: int, db: Session = Depends(get_db)):
    batch = db.get(Batch, batch_id)
    if not batch:
        raise HTTPException(404, "Batch not found.")
    data = query_report_rows(db, is_demo=batch.is_demo, batch_id=batch.id, limit=5000)
    xlsx = build_report_excel_bytes(data["items"], title=f"Batch Day {batch.day_number}")
    return Response(
        content=xlsx,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="hk_connect_batch_day_{batch.day_number}.xlsx"'},
    )
