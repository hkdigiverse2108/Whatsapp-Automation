"""Reports, exports, and activity logs routes."""
from __future__ import annotations

import json
from fastapi import APIRouter, Depends
from fastapi.responses import Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import ActivityLog
from app.services.report_service import (
    build_report_csv_bytes,
    build_report_excel_bytes,
    query_report_rows,
)
from app.services.settings_service import is_demo_mode

router = APIRouter(prefix="/api", tags=["reports"])


@router.get("/reports")
def get_reports(
    campaign_id: int | None = None,
    batch_id: int | None = None,
    status: str = "all",
    search: str = "",
    date_from: str | None = None,
    date_to: str | None = None,
    page: int = 1,
    page_size: int = 50,
    demo: bool | None = None,
    db: Session = Depends(get_db),
):
    use_demo = is_demo_mode(db) if demo is None else demo
    offset = (max(1, page) - 1) * max(1, min(page_size, 200))
    res = query_report_rows(
        db,
        is_demo=use_demo,
        campaign_id=campaign_id,
        batch_id=batch_id,
        status=status,
        search=search,
        date_from=date_from,
        date_to=date_to,
        limit=max(1, min(page_size, 200)),
        offset=offset,
    )
    return {**res, "page": page, "page_size": page_size}


@router.get("/reports/export")
def export_reports(
    fmt: str = "xlsx",
    campaign_id: int | None = None,
    batch_id: int | None = None,
    status: str = "all",
    search: str = "",
    date_from: str | None = None,
    date_to: str | None = None,
    demo: bool | None = None,
    db: Session = Depends(get_db),
):
    use_demo = is_demo_mode(db) if demo is None else demo
    res = query_report_rows(
        db,
        is_demo=use_demo,
        campaign_id=campaign_id,
        batch_id=batch_id,
        status=status,
        search=search,
        date_from=date_from,
        date_to=date_to,
        limit=10000,
        offset=0,
    )
    if fmt.lower() == "csv":
        data = build_report_csv_bytes(res["items"])
        return Response(
            content=data,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="hk_connect_report.csv"'},
        )
    data = build_report_excel_bytes(res["items"], title="HK Connect Report")
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="hk_connect_report.xlsx"'},
    )


@router.get("/activity-logs")
def get_activity_logs(
    category: str = "all",
    severity: str = "all",
    limit: int = 100,
    demo: bool | None = None,
    db: Session = Depends(get_db),
):
    use_demo = is_demo_mode(db) if demo is None else demo
    stmt = select(ActivityLog).where(ActivityLog.is_demo == use_demo)
    if category and category != "all":
        stmt = stmt.where(ActivityLog.category == category)
    if severity and severity != "all":
        stmt = stmt.where(ActivityLog.severity == severity)
    rows = db.scalars(stmt.order_by(ActivityLog.created_at.desc()).limit(max(1, min(limit, 500)))).all()
    return [
        {
            "id": r.id,
            "category": r.category,
            "action": r.action,
            "entity_type": r.entity_type,
            "entity_id": r.entity_id,
            "severity": r.severity,
            "summary": r.summary,
            "details": json.loads(r.details_json) if r.details_json else None,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]
