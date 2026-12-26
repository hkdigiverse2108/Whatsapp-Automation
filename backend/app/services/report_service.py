"""Dashboard analytics, filtered reports, and formula-safe Excel/CSV exports."""
from __future__ import annotations

import csv
import io
from datetime import timedelta
from typing import Any

import openpyxl
from openpyxl.styles import Font, PatternFill
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import (
    ActivityLog,
    Batch,
    BatchContact,
    Campaign,
    Contact,
    DailyUsage,
    SuppressionEntry,
)
from app.services.batch_service import get_daily_allowance, serialize_batch_summary
from app.services.settings_service import get_timezone
from app.utils.security import sanitize_csv_cell
from app.utils.timezone import parse_iso_date, today_str


def get_dashboard_stats(db: Session, *, is_demo: bool) -> dict[str, Any]:
    tz = get_timezone(db)
    today = today_str(tz)

    total_contacts = db.scalar(select(func.count(Contact.id)).where(Contact.is_demo == is_demo)) or 0
    opted_in_contacts = (
        db.scalar(
            select(func.count(Contact.id)).where(
                Contact.is_demo == is_demo,
                Contact.consent_status == "opted_in",
                Contact.consent_source != "",
            )
        )
        or 0
    )
    opted_out_contacts = (
        db.scalar(
            select(func.count(SuppressionEntry.id)).where(SuppressionEntry.is_demo == is_demo)
        )
        or 0
    )
    pending_consent = (
        db.scalar(
            select(func.count(Contact.id)).where(
                Contact.is_demo == is_demo,
                Contact.consent_status.in_(("pending", "unknown")),
            )
        )
        or 0
    )

    total_campaigns = db.scalar(select(func.count(Campaign.id)).where(Campaign.is_demo == is_demo)) or 0
    active_campaigns = (
        db.scalar(
            select(func.count(Campaign.id)).where(Campaign.is_demo == is_demo, Campaign.status == "active")
        )
        or 0
    )

    # Batch contact aggregates
    bc_counts_raw = db.execute(
        select(BatchContact.status, func.count(BatchContact.id))
        .join(Batch, Batch.id == BatchContact.batch_id)
        .where(Batch.is_demo == is_demo)
        .group_by(BatchContact.status)
    ).all()
    bc_counts = {r[0]: int(r[1]) for r in bc_counts_raw}

    confirmed_sent = bc_counts.get("confirmed_sent", 0)
    failed = bc_counts.get("failed", 0)
    needs_review = bc_counts.get("needs_review", 0)
    skipped = bc_counts.get("skipped", 0)
    pending = (
        bc_counts.get("pending", 0)
        + bc_counts.get("prepared", 0)
        + bc_counts.get("awaiting_confirmation", 0)
    )

    allowance = get_daily_allowance(db, is_demo=is_demo, tz_name=tz)

    # Daily / weekly activity (last 7 days)
    today_date = parse_iso_date(today)
    usage_rows = {
        u.usage_date: u
        for u in db.scalars(select(DailyUsage).where(DailyUsage.is_demo == is_demo)).all()
    }
    daily_activity = []
    for i in range(6, -1, -1):
        d = (today_date - timedelta(days=i)).isoformat()
        u = usage_rows.get(d)
        daily_activity.append(
            {
                "date": d,
                "label": d[5:],
                "confirmed_sent": u.confirmed_sent if u else 0,
                "failed": u.failed if u else 0,
                "processed": u.total_processed if u else 0,
            }
        )

    # Campaign completion progress
    campaign_rows = db.scalars(
        select(Campaign).where(Campaign.is_demo == is_demo).order_by(Campaign.created_at.desc()).limit(6)
    ).all()
    campaign_progress = []
    for c in campaign_rows:
        rows = db.execute(
            select(BatchContact.status, func.count(BatchContact.id))
            .where(BatchContact.campaign_id == c.id)
            .group_by(BatchContact.status)
        ).all()
        cmap = {r[0]: int(r[1]) for r in rows}
        tot = sum(cmap.values())
        proc = sum(cmap.get(s, 0) for s in ("confirmed_sent", "failed", "skipped", "needs_review", "opted_out"))
        campaign_progress.append(
            {
                "id": c.id,
                "name": c.name[:24],
                "confirmed_sent": cmap.get("confirmed_sent", 0),
                "failed": cmap.get("failed", 0),
                "pending": max(0, tot - proc),
                "progress_pct": round((proc / tot) * 100, 1) if tot > 0 else 0,
            }
        )

    # Today's featured batch (in_progress first, then ready today, then next upcoming)
    today_batch = db.scalar(
        select(Batch)
        .where(Batch.is_demo == is_demo, Batch.status == "in_progress")
        .order_by(Batch.planned_date.asc())
        .limit(1)
    )
    if not today_batch:
        today_batch = db.scalar(
            select(Batch)
            .where(Batch.is_demo == is_demo, Batch.planned_date <= today, Batch.status.in_(("ready", "paused", "upcoming")))
            .order_by(Batch.planned_date.asc(), Batch.day_number.asc())
            .limit(1)
        )
    if not today_batch:
        today_batch = db.scalar(
            select(Batch)
            .where(Batch.is_demo == is_demo, Batch.status.notin_(("completed", "cancelled")))
            .order_by(Batch.planned_date.asc(), Batch.day_number.asc())
            .limit(1)
        )

    recent_activity = [
        {
            "id": log.id,
            "category": log.category,
            "action": log.action,
            "severity": log.severity,
            "summary": log.summary,
            "created_at": log.created_at.isoformat(),
        }
        for log in db.scalars(
            select(ActivityLog)
            .where(ActivityLog.is_demo == is_demo)
            .order_by(ActivityLog.created_at.desc())
            .limit(12)
        ).all()
    ]

    return {
        "is_demo": is_demo,
        "today": today,
        "timezone": tz,
        "cards": {
            "total_contacts": total_contacts,
            "eligible_contacts": opted_in_contacts,
            "total_campaigns": total_campaigns,
            "active_campaigns": active_campaigns,
            "today_daily_limit": allowance["overall_daily_limit"],
            "today_processed": allowance["total_processed"],
            "today_remaining": allowance["remaining"],
            "confirmed_sent": confirmed_sent,
            "pending": pending,
            "failed": failed,
            "needs_review": needs_review,
            "opted_out": opted_out_contacts,
        },
        "charts": {
            "daily_activity": daily_activity,
            "campaign_progress": campaign_progress,
            "sent_vs_failed": [
                {"name": "Confirmed Sent", "value": confirmed_sent, "color": "#25D366"},
                {"name": "Failed", "value": failed, "color": "#EF4444"},
                {"name": "Needs Review", "value": needs_review, "color": "#F59E0B"},
                {"name": "Skipped", "value": skipped, "color": "#64748B"},
            ],
            "eligibility_distribution": [
                {"name": "Eligible Opt-in", "value": opted_in_contacts, "color": "#128C7E"},
                {"name": "Pending / Unknown", "value": pending_consent, "color": "#F59E0B"},
                {"name": "Opted Out", "value": opted_out_contacts, "color": "#EF4444"},
            ],
        },
        "todays_batch": serialize_batch_summary(db, today_batch, today=today) if today_batch else None,
        "allowance": allowance,
        "recent_activity": recent_activity,
    }


def query_report_rows(
    db: Session,
    *,
    is_demo: bool,
    campaign_id: int | None = None,
    batch_id: int | None = None,
    status: str | None = None,
    search: str | None = None,
    date_from: str | None = None,
    date_to: str | None = None,
    limit: int = 200,
    offset: int = 0,
) -> dict[str, Any]:
    stmt = (
        select(BatchContact, Contact, Batch, Campaign)
        .join(Contact, Contact.id == BatchContact.contact_id)
        .join(Batch, Batch.id == BatchContact.batch_id)
        .join(Campaign, Campaign.id == BatchContact.campaign_id)
        .where(Campaign.is_demo == is_demo)
    )
    if campaign_id:
        stmt = stmt.where(BatchContact.campaign_id == campaign_id)
    if batch_id:
        stmt = stmt.where(BatchContact.batch_id == batch_id)
    if status and status != "all":
        stmt = stmt.where(BatchContact.status == status)
    if date_from:
        stmt = stmt.where(Batch.planned_date >= date_from[:10])
    if date_to:
        stmt = stmt.where(Batch.planned_date <= date_to[:10])
    if search and search.strip():
        like = f"%{search.strip()}%"
        stmt = stmt.where(
            (Contact.name.ilike(like))
            | (Contact.phone.ilike(like))
            | (Contact.company.ilike(like))
            | (Campaign.name.ilike(like))
        )

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(
        stmt.order_by(Batch.planned_date.desc(), Batch.day_number.asc(), BatchContact.sequence_order.asc())
        .offset(offset)
        .limit(limit)
    ).all()

    items = [
        {
            "batch_contact_id": bc.id,
            "contact_id": c.id,
            "contact_name": c.name,
            "phone": c.phone,
            "company": c.company,
            "campaign_id": camp.id,
            "campaign_name": camp.name,
            "batch_id": b.id,
            "batch_number": b.day_number,
            "batch_uid": b.batch_uid,
            "planned_date": b.planned_date,
            "message_preview": (bc.rendered_message or "")[:180],
            "status": bc.status,
            "confirmed_at": bc.confirmed_at.isoformat() if bc.confirmed_at else None,
            "processed_at": bc.processed_at.isoformat() if bc.processed_at else None,
            "error_reason": bc.error_reason or "",
            "notes": bc.notes or "",
        }
        for bc, c, b, camp in rows
    ]
    return {"total": total, "items": items}


def build_report_excel_bytes(rows: list[dict[str, Any]], title: str = "HK Connect Report") -> bytes:
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = title[:30]

    headers = [
        "Contact Name",
        "Phone Number",
        "Company",
        "Campaign Name",
        "Batch Number",
        "Planned Date",
        "Message Preview",
        "Processing Status",
        "Confirmation Timestamp",
        "Error Reason",
        "Notes",
    ]
    ws.append(headers)
    fill = PatternFill(start_color="075E54", end_color="075E54", fill_type="solid")
    font = Font(color="FFFFFF", bold=True)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = fill
        cell.font = font

    for r_idx, item in enumerate(rows, start=2):
        vals = [
            sanitize_csv_cell(item.get("contact_name", "")),
            sanitize_csv_cell(item.get("phone", "")),
            sanitize_csv_cell(item.get("company", "")),
            sanitize_csv_cell(item.get("campaign_name", "")),
            item.get("batch_number", ""),
            sanitize_csv_cell(item.get("planned_date", "")),
            sanitize_csv_cell(item.get("message_preview", "")),
            sanitize_csv_cell(item.get("status", "")),
            sanitize_csv_cell(item.get("confirmed_at", "") or ""),
            sanitize_csv_cell(item.get("error_reason", "")),
            sanitize_csv_cell(item.get("notes", "")),
        ]
        for c_idx, v in enumerate(vals, start=1):
            cell = ws.cell(row=r_idx, column=c_idx, value=v)
            if c_idx == 2:
                cell.number_format = "@"

    widths = [20, 18, 22, 26, 12, 14, 42, 20, 24, 30, 28]
    for i, w in enumerate(widths, start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = w

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def build_report_csv_bytes(rows: list[dict[str, Any]]) -> bytes:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "Contact Name",
            "Phone Number",
            "Company",
            "Campaign Name",
            "Batch Number",
            "Planned Date",
            "Message Preview",
            "Processing Status",
            "Confirmation Timestamp",
            "Error Reason",
            "Notes",
        ]
    )
    for item in rows:
        writer.writerow(
            [
                sanitize_csv_cell(item.get("contact_name", "")),
                sanitize_csv_cell(item.get("phone", "")),
                sanitize_csv_cell(item.get("company", "")),
                sanitize_csv_cell(item.get("campaign_name", "")),
                item.get("batch_number", ""),
                sanitize_csv_cell(item.get("planned_date", "")),
                sanitize_csv_cell(item.get("message_preview", "")),
                sanitize_csv_cell(item.get("status", "")),
                sanitize_csv_cell(item.get("confirmed_at", "") or ""),
                sanitize_csv_cell(item.get("error_reason", "")),
                sanitize_csv_cell(item.get("notes", "")),
            ]
        )
    return out.getvalue().encode("utf-8-sig")
