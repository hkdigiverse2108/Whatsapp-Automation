"""Message template CRUD and duplication routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import MessageTemplate
from app.schemas import TemplateCreate, TemplateUpdate
from app.services.settings_service import is_demo_mode, log_activity
from app.utils.security import extract_template_variables, render_message_template, sanitize_text_input

router = APIRouter(prefix="/api/templates", tags=["templates"])


def _serialize(t: MessageTemplate) -> dict:
    return {
        "id": t.id,
        "name": t.name,
        "category": t.category,
        "body": t.body,
        "include_opt_out": t.include_opt_out,
        "opt_out_text": t.opt_out_text,
        "variables_used": [v for v in t.variables_used.split(",") if v],
        "is_demo": t.is_demo,
        "created_at": t.created_at.isoformat(),
        "updated_at": t.updated_at.isoformat(),
    }


@router.get("")
def list_templates(
    category: str = "all",
    search: str = "",
    demo: bool | None = None,
    db: Session = Depends(get_db),
):
    use_demo = is_demo_mode(db) if demo is None else demo
    stmt = select(MessageTemplate).where(MessageTemplate.is_demo == use_demo)
    if category and category != "all":
        stmt = stmt.where(MessageTemplate.category == category)
    if search.strip():
        like = f"%{search.strip()}%"
        stmt = stmt.where((MessageTemplate.name.ilike(like)) | (MessageTemplate.body.ilike(like)))
    rows = db.scalars(stmt.order_by(MessageTemplate.updated_at.desc())).all()
    return [_serialize(t) for t in rows]


@router.post("", status_code=201)
def create_template(payload: TemplateCreate, demo: bool | None = None, db: Session = Depends(get_db)):
    use_demo = is_demo_mode(db) if demo is None else demo
    body = sanitize_text_input(payload.body, 4000)
    if not body:
        raise HTTPException(400, "Template message body is required.")
    t = MessageTemplate(
        name=sanitize_text_input(payload.name, 160),
        category=sanitize_text_input(payload.category, 80) or "Custom",
        body=body,
        include_opt_out=payload.include_opt_out,
        opt_out_text=sanitize_text_input(payload.opt_out_text, 255),
        variables_used=",".join(extract_template_variables(body)),
        is_demo=use_demo,
    )
    db.add(t)
    db.flush()
    log_activity(
        db,
        category="template",
        action="template_created",
        severity="info",
        entity_type="message_template",
        entity_id=t.id,
        summary=f"Created message template '{t.name}'",
        is_demo=use_demo,
    )
    db.commit()
    return _serialize(t)


@router.put("/{template_id}")
def update_template(template_id: int, payload: TemplateUpdate, db: Session = Depends(get_db)):
    t = db.get(MessageTemplate, template_id)
    if not t:
        raise HTTPException(404, "Template not found.")
    if payload.name is not None:
        t.name = sanitize_text_input(payload.name, 160)
    if payload.category is not None:
        t.category = sanitize_text_input(payload.category, 80)
    if payload.body is not None:
        t.body = sanitize_text_input(payload.body, 4000)
        t.variables_used = ",".join(extract_template_variables(t.body))
    if payload.include_opt_out is not None:
        t.include_opt_out = payload.include_opt_out
    if payload.opt_out_text is not None:
        t.opt_out_text = sanitize_text_input(payload.opt_out_text, 255)
    db.commit()
    return _serialize(t)


@router.post("/{template_id}/duplicate", status_code=201)
def duplicate_template(template_id: int, db: Session = Depends(get_db)):
    src = db.get(MessageTemplate, template_id)
    if not src:
        raise HTTPException(404, "Template not found.")
    dup = MessageTemplate(
        name=f"{src.name} (Copy)",
        category=src.category,
        body=src.body,
        include_opt_out=src.include_opt_out,
        opt_out_text=src.opt_out_text,
        variables_used=src.variables_used,
        is_demo=src.is_demo,
    )
    db.add(dup)
    db.commit()
    return _serialize(dup)


@router.delete("/{template_id}")
def delete_template(template_id: int, db: Session = Depends(get_db)):
    t = db.get(MessageTemplate, template_id)
    if not t:
        raise HTTPException(404, "Template not found.")
    db.delete(t)
    db.commit()
    return {"deleted": True}


@router.post("/preview")
def preview_template(payload: dict):
    return {
        "rendered": render_message_template(
            payload.get("body", ""),
            name=payload.get("name", "Aarav Sharma"),
            phone=payload.get("phone", "+919876543210"),
            company=payload.get("company", "Demo Retail Pvt Ltd"),
            city=payload.get("city", "Mumbai"),
            include_opt_out=bool(payload.get("include_opt_out", False)),
            opt_out_text=payload.get("opt_out_text", "Reply STOP to opt out of future messages."),
        )
    }
