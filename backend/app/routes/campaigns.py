"""Campaign management and batch plan preview routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Campaign
from app.schemas import (
    BatchPlanPreviewRequest,
    CampaignCreate,
    CampaignUpdate,
    RegenerateBatchesRequest,
)
from app.services.batch_service import regenerate_remaining_batches
from app.services.campaign_service import (
    create_campaign_with_batches,
    duplicate_campaign,
    preview_batch_plan,
    serialize_campaign,
)
from app.services.settings_service import is_demo_mode, log_activity

router = APIRouter(prefix="/api/campaigns", tags=["campaigns"])


@router.post("/preview-batches")
def preview_campaign_batches(payload: BatchPlanPreviewRequest):
    return preview_batch_plan(
        eligible_count=payload.eligible_count,
        daily_limit=payload.daily_limit,
        start_date=payload.start_date,
        skip_weekends=payload.skip_weekends,
    )


@router.get("")
def list_campaigns(status: str = "all", demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    stmt = select(Campaign).where(Campaign.is_demo == use_demo)
    if status and status != "all":
        stmt = stmt.where(Campaign.status == status)
    rows = db.scalars(stmt.order_by(Campaign.created_at.desc())).all()
    return [serialize_campaign(db, c, include_batches=False) for c in rows]


@router.get("/{campaign_id}")
def get_campaign(campaign_id: int, db: Session = Depends(get_db)):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    return serialize_campaign(db, c, include_batches=True)


@router.post("", status_code=201)
def create_campaign(payload: CampaignCreate, demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    try:
        result = create_campaign_with_batches(
            db,
            name=payload.name,
            client_name=payload.client_name,
            description=payload.description,
            campaign_type=payload.campaign_type,
            start_date=payload.start_date,
            daily_limit=payload.daily_limit,
            skip_weekends=payload.skip_weekends,
            message_body=payload.message_body,
            template_id=payload.template_id,
            template_name=payload.template_name,
            include_opt_out=payload.include_opt_out,
            opt_out_text=payload.opt_out_text,
            media_filename=payload.media_filename,
            group_id=payload.group_id,
            contact_ids=payload.contact_ids,
            is_demo=use_demo,
        )
        db.commit()
        return result
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.put("/{campaign_id}")
def update_campaign(campaign_id: int, payload: CampaignUpdate, db: Session = Depends(get_db)):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    if payload.name is not None:
        c.name = payload.name.strip() or c.name
    if payload.client_name is not None:
        c.client_name = payload.client_name.strip()
    if payload.description is not None:
        c.description = payload.description.strip()
    if payload.campaign_type is not None:
        c.campaign_type = payload.campaign_type.strip()
    if payload.status is not None and payload.status in ("active", "paused", "archived", "completed", "draft"):
        c.status = payload.status
    if payload.skip_weekends is not None:
        c.skip_weekends = payload.skip_weekends
    if payload.daily_limit is not None and payload.daily_limit != c.daily_limit:
        regenerate_remaining_batches(db, c, payload.daily_limit)
    db.commit()
    return serialize_campaign(db, c, include_batches=True)


@router.post("/{campaign_id}/regenerate-batches")
def regenerate_campaign_batches(
    campaign_id: int, payload: RegenerateBatchesRequest, db: Session = Depends(get_db)
):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    try:
        batches = regenerate_remaining_batches(db, c, payload.daily_limit)
        db.commit()
        return {"campaign_id": c.id, "daily_limit": c.daily_limit, "batches": batches}
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.post("/{campaign_id}/duplicate", status_code=201)
def duplicate_campaign_route(campaign_id: int, db: Session = Depends(get_db)):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    try:
        result = duplicate_campaign(db, c)
        db.commit()
        return result
    except ValueError as exc:
        db.rollback()
        raise HTTPException(400, str(exc))


@router.post("/{campaign_id}/pause")
def pause_campaign(campaign_id: int, db: Session = Depends(get_db)):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    c.status = "paused"
    db.commit()
    return serialize_campaign(db, c)


@router.post("/{campaign_id}/resume")
def resume_campaign(campaign_id: int, db: Session = Depends(get_db)):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    c.status = "active"
    db.commit()
    return serialize_campaign(db, c)


@router.post("/{campaign_id}/archive")
def archive_campaign(campaign_id: int, db: Session = Depends(get_db)):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    c.status = "archived"
    db.commit()
    return serialize_campaign(db, c)


@router.delete("/{campaign_id}")
def delete_campaign(campaign_id: int, db: Session = Depends(get_db)):
    c = db.get(Campaign, campaign_id)
    if not c:
        raise HTTPException(404, "Campaign not found.")
    name = c.name
    demo = c.is_demo
    db.delete(c)
    log_activity(
        db,
        category="campaign",
        action="campaign_deleted",
        severity="warning",
        summary=f"Deleted campaign '{name}'",
        is_demo=demo,
    )
    db.commit()
    return {"deleted": True}
