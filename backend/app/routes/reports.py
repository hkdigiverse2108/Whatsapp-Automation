from collections import Counter
from datetime import date, timedelta
from fastapi import APIRouter, Depends
from app.database import Workspace, check, get_db, search as match
from app.routes.campaigns import allowance, batches
from app.routes.contacts import export_rows

router = APIRouter(prefix="/api")
DB = Depends(get_db)


def report_query(
    search: str = "",
    campaign_id: int | None = None,
    status: str = "all",
    date_from: date | None = None,
    date_to: date | None = None,
):
    q = {
        "removed": {"$ne": True},
        **match(
            search, "name phone campaign_name company rendered_message sender_number"
        ),
    }
    if campaign_id:
        q["campaign_id"] = campaign_id
    if status != "all":
        q["status"] = status
    if date_from or date_to:
        check(
            not (date_from and date_to) or date_from <= date_to,
            "Start date must precede end date.",
        )
        period = {}
        if date_from:
            period["$gte"] = str(date_from)
        if date_to:
            period["$lte"] = str(date_to)
        q["planned_date"] = period
    return q


@router.get("/reports")
def reports(
    page: int = 1,
    page_size: int = 50,
    q: dict = Depends(report_query),
    db: Workspace = DB,
):
    check(page >= 1 and 1 <= page_size <= 200)
    items = (
        db.find("rows", q)
        .sort([("planned_date", -1), ("id", 1)])
        .skip((page - 1) * page_size)
        .limit(page_size)
    )
    return dict(
        total=db.count("rows", q),
        items=[
            dict(
                **x, contact_name=x["name"], message_preview=x["rendered_message"][:120]
            )
            for x in items
        ],
    )


@router.get("/reports/export")
def export(fmt: str = "xlsx", q: dict = Depends(report_query), db: Workspace = DB):
    return export_rows(
        db.find("rows", q),
        [
            "campaign_name",
            "batch_number",
            "planned_date",
            "name",
            "phone",
            "sender_number",
            "rendered_message",
            "status",
            "processed_by",
            "processed_at",
            "confirmed_at",
            "error_reason",
            "notes",
        ],
        "report",
        fmt,
    )


@router.get("/activity-logs")
def logs(
    category: str = "all",
    severity: str = "all",
    limit: int = 200,
    search: str = "",
    db: Workspace = DB,
):
    q = match(search, "summary category action actor")
    if severity != "all":
        q.update(severity=severity)
    if category != "all":
        q.update(category=category)
    return list(
        db.find("logs", q).sort("created_at", -1).limit(min(max(limit, 1), 500))
    )


@router.get("/dashboard")
def dashboard(db: Workspace = DB):
    a = allowance(db)
    total = db.count("contacts")
    eligible = db.count("contacts", dict(eligible=True))
    opt = db.count("contacts", dict(consent_status="opted_out"))
    cs = list(
        db.find("campaigns", {"status": {"$ne": "deleted"}}).sort("created_at", -1)
    )
    cards = dict(
        total_contacts=total,
        eligible_contacts=eligible,
        total_campaigns=len(cs),
        active_campaigns=sum(c["status"] == "active" for c in cs),
        today_daily_limit=a["overall_daily_limit"],
        today_processed=a["total_processed"],
        today_remaining=a["remaining"],
        pending=sum(c["pending_contacts"] for c in cs),
        opted_out=opt,
        **{
            k: sum(c[k] for c in cs)
            for k in ["confirmed_sent", "failed", "needs_review"]
        },
    )
    days = [db.today - timedelta(days=i) for i in reversed(range(7))]
    history = {str(day): Counter() for day in days}
    for r in db.find(
        "rows",
        {"processed_date": {"$in": list(history)}},
        {"processed_date": 1, "status": 1},
    ):
        history[r["processed_date"]][r["status"]] += 1
    daily = [
        dict(
            date=str(day),
            label=day.strftime("%a"),
            confirmed_sent=history[str(day)]["confirmed_sent"],
            failed=history[str(day)]["failed"],
            processed=sum(history[str(day)].values()),
        )
        for day in days
    ]

    def pie(*args):
        return [
            dict(name=k, value=v, color=color)
            for (k, v), color in zip(args, ["#10b998", "#ed6464", "#e9b54d"])
        ]

    charts = dict(
        daily_activity=daily,
        campaign_progress=[
            dict(
                id=c["id"],
                name=c["name"],
                confirmed_sent=c["confirmed_sent"],
                failed=c["failed"],
                pending=c["pending_contacts"],
                progress_pct=c["progress_pct"],
            )
            for c in cs[:8]
        ],
        sent_vs_failed=pie(
            ("Sent", cards["confirmed_sent"]), ("Failed", cards["failed"])
        ),
        eligibility_distribution=pie(
            ("Eligible", eligible),
            ("Opted out", opt),
            ("Pending", total - eligible - opt),
        ),
    )
    active = {c["id"] for c in cs if c["status"] == "active"}
    b = (
        next(
            (
                b
                for b in batches(db)
                if b["campaign_id"] in active
                and not b["is_locked_future"]
                and b["status"] != "completed"
            ),
            None,
        )
        if db.allowed("batches")
        else None
    )
    return dict(
        today=str(db.today),
        timezone=a["timezone"],
        cards=cards,
        charts=charts,
        todays_batch=b,
        allowance=a,
        recent_activity=logs(limit=10, db=db) if db.allowed("logs") else [],
    )
