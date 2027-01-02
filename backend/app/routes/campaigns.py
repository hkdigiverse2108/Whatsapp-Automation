import base64, time
from datetime import date, timedelta
from collections import Counter
from fastapi import APIRouter, Depends, HTTPException, UploadFile, File
from fastapi.responses import Response
from pymongo import UpdateOne
from app.database import Workspace, col, get_db, uid, stamp, check, search as match
from app.schemas import (
    CampaignCreate,
    CampaignUpdate,
    BatchPlanPreviewRequest,
    OutcomeRequest,
    TestSendRequest,
)
from app.utils.phone import normalize_phone
from app.utils.security import render_message_template, safe_filename
from app.routes.contacts import block, export_rows
from app.routes.settings import get_max_media_mb
from app.services.browser_service import bridge

router = APIRouter(prefix="/api")
DB = Depends(get_db)
RESULTS = ["confirmed_sent", "skipped", "failed", "opted_out", "needs_review"]


def schedule(db, n, limit, start, skip):
    check(
        1 <= limit <= min(5000, db.prefs["overall_daily_limit"]),
        f"Use a daily size from 1 to {min(5000, db.prefs['overall_daily_limit'])}.",
    )
    check(1 <= n <= 50000, "Select 1–50,000 eligible contacts.")
    try:
        day = date.fromisoformat(start) if start else db.today
    except ValueError:
        raise HTTPException(422, "Enter a valid start date.")
    check(
        db.today <= day <= db.today + timedelta(days=3650),
        "Choose today or a future date within 10 years.",
    )
    plan = []
    for offset in range(0, n, limit):
        while skip and day.weekday() >= 5:
            day += timedelta(days=1)
        end = min(offset + limit, n)
        plan.append(
            dict(
                day_number=len(plan) + 1,
                planned_date=str(day),
                contact_range_start=offset + 1,
                contact_range_end=end,
                total=end - offset,
            )
        )
        day += timedelta(days=1)
    return dict(
        batches=plan,
        total_batches=len(plan),
        calendar_days=(day - date.fromisoformat(plan[0]["planned_date"])).days,
        estimated_completion_date=plan[-1]["planned_date"],
    )


@router.post("/campaigns/preview-batches")
def preview(d: BatchPlanPreviewRequest, db: Workspace = DB):
    check(d.start_date, "Choose a start date.")
    return schedule(db, d.eligible_count, d.daily_limit, d.start_date, d.skip_weekends)


def stats(n, counts=None):
    counts = counts or {}
    done = sum(counts.get(k, 0) for k in RESULTS)
    return {
        **{k: counts.get(k, 0) for k in RESULTS},
        "processed_contacts": done,
        "pending_contacts": n - done,
        "progress_pct": round(done * 100 / n, 1),
        "prepared": 0,
        "awaiting_confirmation": 0,
    }


def make(db, d, copy=False):
    check(
        d.name.strip()
        and len(d.name) <= 150
        and 0 < len(d.message_body.strip()) <= 4096,
        "Enter a campaign name and message (maximum 4,096 characters).",
    )
    check(bool(d.group_id) != bool(d.contact_ids), "Choose one audience.")
    if d.group_id:
        group = db.one("groups", d.group_id)
        q = dict(group_ids=group["id"])
    else:
        q = {"id": {"$in": list(set(d.contact_ids))}}
    total = db.count("contacts", q)
    contacts = list(
        db.find("contacts", {**q, "consent_status": {"$ne": "opted_out"}})
        .sort([("created_at", 1), ("id", 1)])
        .limit(50001)
    )
    if d.expected_count is not None:
        check(
            d.expected_count == len(contacts),
            "Audience count changed. Refresh and review the schedule again.",
            409,
        )
    if not copy and d.contact_ids:
        check(
            len(contacts) == len(set(d.contact_ids)),
            "Audience changed or unavailable. Select eligible contacts again.",
            409,
        )
    plan = schedule(db, len(contacts), d.daily_limit, d.start_date, d.skip_weekends)
    if d.template_id:
        check(db.allowed("templates"), "Templates disabled.", 403)
        t = db.one("templates", d.template_id)
        check(t["status"] == "Ready", "Select a ready template.")
        d.template_name = t["name"]
    cid = uid()
    created = stamp()
    version = dict(
        id=uid(),
        template_id=d.template_id,
        template_name=d.template_name,
        body=d.message_body,
        include_opt_out=d.include_opt_out,
        opt_out_text=d.opt_out_text,
        media_id=d.media_id,
        media_filename=d.media_filename,
        media_mime=d.media_mime,
        extra_messages=[m.model_dump() for m in d.extra_messages],
    )
    batches = []
    rows = []
    for b in plan.pop("batches"):
        bid = uid()
        batch = dict(
            **b,
            id=bid,
            batch_uid=f"HK-{cid}-{b['day_number']:03}",
            campaign_id=cid,
            campaign_name=d.name,
            campaign_daily_limit=d.daily_limit,
            send_mode=d.send_mode,
            total_contacts=b["total"],
            status="ready",
            **stats(b["total"]),
            created_at=created,
            started_at=None,
            completed_at=None,
        )
        batches.append(batch)
        for j in range(b["contact_range_start"] - 1, b["contact_range_end"]):
            person = contacts[j]
            data = {k: person[k] for k in ["name", "phone", "city", "company"]}
            message = render_message_template(
                d.message_body,
                **data,
                include_opt_out=d.include_opt_out,
                opt_out_text=d.opt_out_text,
            )
            check(
                0 < len(message) <= 4096,
                "A personalized message exceeds the 4,096 character limit.",
            )
            key = uid()
            rows.append(
                dict(
                    **data,
                    id=key,
                    batch_contact_id=key,
                    batch_id=bid,
                    campaign_id=cid,
                    campaign_name=d.name,
                    contact_id=person["id"],
                    sequence_order=j + 1,
                    batch_number=b["day_number"],
                    planned_date=b["planned_date"],
                    consent_status=person["consent_status"],
                    consent_source=person["consent_source"],
                    status="pending",
                    rendered_message=message,
                    rendered_extra_messages=[
                        {
                            "text": render_message_template(
                                m.text, **data, include_opt_out=False, opt_out_text=""
                            )
                            if m.text.strip()
                            else "",
                            "media_id": m.media_id,
                            "media_filename": m.media_filename,
                            "media_mime": m.media_mime,
                        }
                        for m in d.extra_messages
                        if m.text.strip() or m.media_id
                    ],
                    processed_at=None,
                    confirmed_at=None,
                    error_reason="",
                    notes="",
                )
            )
    campaign = db.insert(
        "campaigns",
        dict(
            id=cid,
            name=d.name.strip(),
            client_name=d.client_name,
            description=d.description,
            campaign_type=d.campaign_type,
            start_date=batches[0]["planned_date"],
            daily_limit=d.daily_limit,
            skip_weekends=d.skip_weekends,
            send_mode=d.send_mode,
            status="active",
            total_contacts=total,
            eligible_contacts=len(rows),
            excluded_contacts=total - len(rows),
            completed_batches=0,
            **plan,
            **stats(len(rows)),
            message_version=version,
            created_at=created,
            updated_at=created,
            created_by=db.user["full_name"],
            creator_id=db.user["id"],
            creator_email=db.user["email"],
            audience=group["name"] if d.group_id else "Selected numbers",
        ),
    )
    db.many("batches", batches)
    db.many("rows", rows)
    db.log(
        "campaign",
        "created",
        f"{d.name} · {len(rows)} recipients in {len(batches)} batches",
        campaign_id=cid,
    )
    return campaign


@router.post("/campaigns", status_code=201)
def create(d: CampaignCreate, db: Workspace = DB):
    check(
        db.allowed("contacts"), "Contact access is required to choose an audience.", 403
    )
    with db.atomic():
        return make(db, d)


@router.get("/campaigns")
def listing(status: str = "all", search: str = "", db: Workspace = DB):
    q = {"status": status} if status != "all" else {"status": {"$ne": "deleted"}}
    check(status != "deleted")
    return list(
        db.find(
            "campaigns",
            {**q, **match(search, "name client_name campaign_type created_by")},
        ).sort("created_at", -1)
    )


def info(db, b):
    locked = (
        b["planned_date"] > str(db.today)
        and not b.get("manual_override")
        and b["status"] not in ("completed", "cancelled")
    )
    return {
        **b,
        "is_locked_future": locked,
        "status": "upcoming" if locked and b["status"] == "ready" else b["status"],
    }


@router.get("/campaigns/{key}")
def detail(key: int, db: Workspace = DB):
    c = db.one("campaigns", key)
    check(c["status"] != "deleted", "Campaign removed.", 404)
    return {
        **c,
        "batches": [
            info(db, b)
            for b in db.find("batches", dict(campaign_id=key)).sort("day_number", 1)
        ],
    }


@router.put("/campaigns/{key}")
def update_campaign(key: int, d: CampaignUpdate, db: Workspace = DB):
    c = db.one("campaigns", key)
    check(c["status"] != "deleted", "Campaign removed.", 404)
    name = d.name.strip()
    check(name, "Campaign name is required.")
    check(d.message_body.strip(), "Message body is required.")
    pending_rows = list(db.find("rows", {"campaign_id": key, "status": "pending"}))
    updates = []
    for r in pending_rows:
        msg = render_message_template(
            d.message_body,
            name=r["name"],
            phone=r["phone"],
            city=r["city"],
            company=r["company"],
            include_opt_out=d.include_opt_out,
            opt_out_text=d.opt_out_text,
        )
        check(
            0 < len(msg) <= 4096,
            "A personalized message exceeds the 4,096 character limit.",
        )
        updates.append(
            (
                r["id"],
                msg,
                [
                    {
                        "text": render_message_template(
                            m.text,
                            name=r["name"],
                            phone=r["phone"],
                            city=r["city"],
                            company=r["company"],
                            include_opt_out=False,
                            opt_out_text="",
                        )
                        if m.text.strip()
                        else "",
                        "media_id": m.media_id,
                        "media_filename": m.media_filename,
                        "media_mime": m.media_mime,
                    }
                    for m in d.extra_messages
                    if m.text.strip() or m.media_id
                ],
            )
        )
    version = {
        **(c.get("message_version") or {}),
        "body": d.message_body,
        "include_opt_out": d.include_opt_out,
        "opt_out_text": d.opt_out_text,
        "media_id": d.media_id,
        "media_filename": d.media_filename,
        "media_mime": d.media_mime,
        "extra_messages": [m.model_dump() for m in d.extra_messages],
    }
    db.change(
        "campaigns",
        key,
        name=name,
        client_name=d.client_name.strip(),
        description=d.description.strip(),
        campaign_type=d.campaign_type,
        send_mode=d.send_mode,
        message_version=version,
        updated_at=stamp(),
    )
    db.change(
        "batches",
        {"campaign_id": key, "removed": {"$ne": True}},
        campaign_name=name,
        send_mode=d.send_mode,
    )
    db.change("rows", {"campaign_id": key}, campaign_name=name)
    if updates:
        col("rows").bulk_write(
            [
                UpdateOne(
                    db.scope({"id": rid}),
                    {
                        "$set": {
                            "rendered_message": msg,
                            "rendered_extra_messages": ex_msgs,
                        }
                    },
                )
                for rid, msg, ex_msgs in updates
            ],
            ordered=False,
        )
    updated = db.one("campaigns", key)
    db.log(
        "campaign",
        "updated",
        f"Updated '{name}' ({len(updates)} pending messages refreshed)",
        campaign_id=key,
    )
    return updated


@router.post("/campaigns/{key}/{action}")
def control(key: int, action: str, db: Workspace = DB):
    with db.atomic():
        c = db.one("campaigns", key)
        check(c["status"] != "deleted", "Campaign removed.", 404)
        if action == "duplicate":
            check(db.allowed("contacts"), "Contact access required.", 403)
            v = c["message_version"]
            return make(
                db,
                CampaignCreate(
                    name=c["name"][:143] + " (copy)",
                    client_name=c["client_name"],
                    campaign_type=c["campaign_type"],
                    description=c["description"],
                    message_body=v["body"],
                    include_opt_out=v["include_opt_out"],
                    opt_out_text=v["opt_out_text"],
                    media_id=v.get("media_id"),
                    media_filename=v.get("media_filename"),
                    media_mime=v.get("media_mime"),
                    extra_messages=v.get("extra_messages") or [],
                    daily_limit=c["daily_limit"],
                    skip_weekends=c["skip_weekends"],
                    send_mode=c.get("send_mode", "manual"),
                    contact_ids=[
                        x["contact_id"] for x in db.find("rows", dict(campaign_id=key))
                    ],
                ),
                True,
            )
        state = {"pause": "paused", "resume": "active", "archive": "archived"}.get(
            action
        )
        check(state, "Invalid campaign action.")
        if state != "active":
            db.change(
                "batches", dict(campaign_id=key, status="in_progress"), status="paused"
            )
        db.change("campaigns", key, status=state)
        db.log("campaign", action, c["name"] + " · " + state, campaign_id=key)
        return db.one("campaigns", key)


@router.delete("/campaigns/{key}")
def remove(key: int, db: Workspace = DB):
    with db.atomic():
        c = db.one("campaigns", key)
        db.change("campaigns", key, status="deleted")
        for name in ["rows", "batches"]:
            db.change(name, dict(campaign_id=key), removed=True)
        db.log("campaign", "deleted", "Removed " + c["name"], campaign_id=key)
    return {"ok": True}


def allowance(db):
    today_dt = db.today
    today = str(today_dt)
    week_start = str(today_dt - timedelta(days=today_dt.weekday()))
    month_start = str(today_dt.replace(day=1))
    totals = Counter(
        r["status"] for r in db.find("rows", dict(processed_date=today), {"status": 1})
    )
    n = sum(totals.values())
    weekly_n = db.count("rows", {"processed_date": {"$gte": week_start, "$lte": today}})
    monthly_n = db.count("rows", {"processed_date": {"$gte": month_start, "$lte": today}})
    limit = db.prefs["overall_daily_limit"]
    weekly_limit = db.prefs.get("overall_weekly_limit", 3000)
    monthly_limit = db.prefs.get("overall_monthly_limit", 10000)
    return dict(
        date=today,
        timezone=db.prefs["timezone"],
        overall_daily_limit=limit,
        total_processed=n,
        remaining=max(limit - n, 0),
        overall_weekly_limit=weekly_limit,
        weekly_processed=weekly_n,
        weekly_remaining=max(weekly_limit - weekly_n, 0),
        overall_monthly_limit=monthly_limit,
        monthly_processed=monthly_n,
        monthly_remaining=max(monthly_limit - monthly_n, 0),
        **{k: totals[k] for k in RESULTS},
    )


def batches(db, campaign_id=None, status="all"):
    q = {"removed": {"$ne": True}}
    if campaign_id:
        q.update(campaign_id=campaign_id)
    items = [
        info(db, b)
        for b in db.find("batches", q).sort([("planned_date", 1), ("created_at", 1)])
    ]
    return [b for b in items if status == "all" or status == b["status"]]


@router.get("/batches")
def batch_list(campaign_id: int | None = None, status: str = "all", db: Workspace = DB):
    return dict(items=batches(db, campaign_id, status), allowance=allowance(db))


@router.get("/batches/allowance")
def limit(db: Workspace = DB):
    return allowance(db)


def get_batch(db, key):
    return info(db, db.one("batches", {"id": key, "removed": {"$ne": True}}))


@router.get("/batches/{key}")
def batch(key: int, db: Workspace = DB):
    return get_batch(db, key)


@router.get("/batches/{key}/contacts")
def recipients(key: int, status: str = "all", db: Workspace = DB):
    q = dict(batch_id=key)
    if status != "all":
        q.update(status=status)
    return dict(
        batch=get_batch(db, key),
        items=list(db.find("rows", q).sort("sequence_order", 1)),
    )


@router.get("/batches/{key}/export")
def export(key: int, db: Workspace = DB):
    get_batch(db, key)
    return export_rows(
        db.find("rows", dict(batch_id=key)).sort("sequence_order", 1),
        [
            "campaign_name",
            "batch_number",
            "planned_date",
            "name",
            "phone",
            "status",
            "processed_at",
            "confirmed_at",
            "error_reason",
        ],
        "batch",
        "xlsx",
    )


def guard(db, b):
    check(
        (not b["is_locked_future"] or b.get("manual_override"))
        and b["status"] not in ["cancelled", "completed"],
        "Batch is closed or scheduled for later.",
        409,
    )
    c = db.one("campaigns", b["campaign_id"])
    check(c["status"] == "active", "Resume this campaign first.", 409)
    a = allowance(db)
    check(a["remaining"] > 0, "Workspace daily limit reached.", 409)
    check(a["weekly_remaining"] > 0, "Workspace weekly limit reached.", 409)
    check(a["monthly_remaining"] > 0, "Workspace monthly limit reached.", 409)
    if not b.get("manual_override"):
        check(
            db.count("rows", dict(campaign_id=c["id"], processed_date=str(db.today)))
            < c["daily_limit"],
            "Campaign daily limit reached.",
            409,
        )


def refresh(db, b):
    counts = Counter(
        r["status"] for r in db.find("rows", {"batch_id": b["id"]}, {"status": 1})
    )
    sums = stats(b["total_contacts"], counts)
    if sums["pending_contacts"] == 0:
        sums.update(status="completed", completed_at=b.get("completed_at") or stamp())
    db.change("batches", b["id"], **sums)
    cid = b["campaign_id"]
    c = db.one("campaigns", cid)
    counts = Counter()
    completed = 0
    for row in db.find("batches", dict(campaign_id=cid)):
        counts.update({k: row[k] for k in RESULTS})
        completed += int(row["status"] == "completed")
    sums = stats(c["eligible_contacts"], counts)
    if completed == c["total_batches"] and c["status"] == "active":
        sums.update(status="completed")
    db.change("campaigns", cid, completed_batches=completed, **sums)
    return info(db, db.one("batches", b["id"]))


def next_row(db, b):
    return next(
        db.find("rows", dict(batch_id=b["id"], status="pending"))
        .sort("sequence_order", 1)
        .limit(1),
        None,
    )


def valid(db, r):
    return db.one(
        "contacts",
        {
            "id": r["contact_id"],
            "phone": r["phone"],
            "consent_status": {"$ne": "opted_out"},
        },
        False,
    ) and not db.one("blocked", dict(phone=r["phone"]), False)


def record(db, r, status, reason="", notes="", **more):
    if status == "opted_out":
        block(db, r["phone"])
    db.change(
        "rows",
        r["id"],
        status=status,
        processed_at=r.get("processed_at") or stamp(),
        processed_date=r.get("processed_date") or str(db.today),
        confirmed_at=stamp() if status == "confirmed_sent" else None,
        error_reason=reason,
        notes=notes,
        processed_by=db.user["full_name"],
        **more,
    )
    db.log(
        "message",
        status,
        r["campaign_name"] + " · " + status,
        campaign_id=r["campaign_id"],
        batch_id=r["batch_id"],
        row_id=r["id"],
        recipient_name=r.get("name") or "",
        phone=r.get("phone") or "",
        message_text=r.get("rendered_message") or "",
    )


@router.post("/batches/{key}/{action}")
def run(key: int, action: str, manual: bool = False, db: Workspace = DB):
    with db.atomic():
        b = get_batch(db, key)
        if action in ("pause", "stop"):
            check(b["status"] == "in_progress", "Batch is not running.", 409)
            db.change(
                "batches",
                key,
                status="paused" if action == "pause" else "partially_completed",
            )
        elif action in ("start", "resume"):
            if manual and b["status"] not in ("completed", "cancelled"):
                db.change(
                    "batches",
                    key,
                    manual_override=True,
                    planned_date=str(db.today),
                )
                b = get_batch(db, key)
            guard(db, b)
            db.change("batches", dict(status="in_progress"), status="paused")
            db.change(
                "batches",
                key,
                status="in_progress",
                started_at=b["started_at"] or stamp(),
            )
        elif action == "next-contact":
            if b["status"] == "completed":
                return dict(done=True, batch=b)
            guard(db, b)
            check(b["status"] == "in_progress", "Start the batch first.", 409)
            r = next_row(db, b)
            return dict(**(r or {}), done=not r, batch=b, allowance=allowance(db))
        else:
            raise HTTPException(404, "Invalid action.")
        db.log(
            "batch",
            action,
            b["campaign_name"] + " · batch " + str(b["day_number"]) + " · " + action,
            batch_id=key,
        )
        return get_batch(db, key)


@router.post("/batches/contacts/{key}/outcome")
def outcome(key: int, d: OutcomeRequest, db: Workspace = DB):
    with db.atomic():
        r = db.one("rows", key)
        b = get_batch(db, r["batch_id"])
        check(d.outcome in RESULTS, "Invalid outcome.")
        if r["status"] == "needs_review":
            check(
                d.outcome in ("failed", "confirmed_sent"), "Resolve as sent or failed."
            )
            check(
                not r.get("sending_until") or r["sending_until"] < stamp(),
                "Send still in progress. Wait one minute.",
                409,
            )
        else:
            guard(db, b)
            check(
                b["status"] == "in_progress" and r["status"] == "pending",
                "Already processed or paused.",
                409,
            )
        record(db, r, d.outcome, d.error_reason[:500], d.notes[:500])
        return dict(batch=refresh(db, b), status=d.outcome)


def _read_media_b64(db, m) -> str:
    if not m:
        return ""
    if not m.get("chunked"):
        return m.get("data") or ""
    chunks = sorted(
        db.find("media_chunks", {"media_id": m["id"]}),
        key=lambda c: c.get("index", 0),
    )
    return "".join(c.get("data", "") for c in chunks)


def media_payload(db, media_id):
    if not media_id:
        return {}
    m = db.one("media", media_id, False)
    if not m:
        return {}
    return dict(file=_read_media_b64(db, m), mime=m["mime"], filename=m["filename"])


@router.get("/campaigns/media/{media_id}")
def get_campaign_media(media_id: int, db: Workspace = DB):
    m = db.one("media", media_id)
    return Response(
        content=base64.b64decode(_read_media_b64(db, m)),
        media_type=m.get("mime") or "application/octet-stream",
    )


def _detect_media_mime(content: bytes, filename: str) -> str | None:
    if content.startswith(b"%PDF-"):
        return "application/pdf"
    if content.startswith(b"\x89PNG"):
        return "image/png"
    if content.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(content) > 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "image/webp"
    if len(content) > 12 and content[4:8] == b"ftyp":
        return "video/mp4"
    low = (filename or "").lower()
    if content.startswith(b"PK\x03\x04"):
        if low.endswith(".xlsx"):
            return "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        if low.endswith(".pptx"):
            return "application/vnd.openxmlformats-officedocument.presentationml.presentation"
        return "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    if content.startswith(b"\xd0\xcf\x11\xe0"):
        return "application/vnd.ms-excel" if low.endswith(".xls") else "application/msword"
    if low.endswith(".csv"):
        return "text/csv"
    if low.endswith(".txt"):
        return "text/plain"
    return None


@router.post("/campaigns/media")
def upload_campaign_media(file: UploadFile = File(...), db: Workspace = DB):
    limit_mb = get_max_media_mb(db)
    limit_bytes = limit_mb * 1024 * 1024
    content = file.file.read(limit_bytes + 1)
    check(
        bool(content) and len(content) <= limit_bytes,
        f"Choose a file up to {limit_mb} MB.",
    )
    name = safe_filename(file.filename)
    mime = _detect_media_mime(content, name)
    check(mime, "Choose an Image, Video (MP4), PDF, or Document.")
    mid = uid()
    b64 = base64.b64encode(content).decode()
    chunk_size = 8_000_000
    if len(b64) <= chunk_size:
        db.insert(
            "media",
            dict(
                id=mid,
                filename=name,
                mime=mime,
                chunked=False,
                data=b64,
                created_at=stamp(),
            ),
        )
    else:
        db.insert(
            "media",
            dict(
                id=mid,
                filename=name,
                mime=mime,
                chunked=True,
                data="",
                created_at=stamp(),
            ),
        )
        for idx, start in enumerate(range(0, len(b64), chunk_size)):
            db.insert(
                "media_chunks",
                dict(
                    id=uid(),
                    media_id=mid,
                    index=idx,
                    data=b64[start : start + chunk_size],
                ),
            )
    return dict(id=mid, filename=name, mime=mime)


@router.post("/campaigns/test-send")
def test_send(d: TestSendRequest, db: Workspace = DB):
    check(db.allowed("whatsapp"), "Live WhatsApp access is required.", 403)
    phone, _, err = normalize_phone(
        d.phone, None, db.prefs["default_country_code"]
    )
    check(phone, err)
    check(d.message_body.strip() or d.media_id, "Enter a message or attach media.")
    state = bridge(db, "status")
    check(state.get("state") == "ready", "Link WhatsApp first.", 409)
    extra = media_payload(db, d.media_id)
    receipt = bridge(
        db,
        "send",
        chat=phone,
        text=d.message_body.strip(),
        expectedNumber=state.get("number"),
        **extra,
    )
    for part in d.extra_messages:
        if not part.text.strip() and not part.media_id:
            continue
        time.sleep(0.8)
        p_extra = media_payload(db, part.media_id)
        bridge(
            db,
            "send",
            chat=phone,
            text=part.text.strip(),
            expectedNumber=state.get("number"),
            **p_extra,
        )
    db.log("campaign", "test_send", f"Sent test message to {phone}")
    return dict(ok=True, phone=phone, receipt=receipt)


@router.post("/batches/contacts/{key}/send")
def send(key: int, db: Workspace = DB):
    from app.database import now

    check(db.allowed("whatsapp"), "Live WhatsApp access is required.", 403)
    state = bridge(db, "status")
    check(state.get("state") == "ready", "Link WhatsApp first.", 409)
    # Commit the reservation before external I/O. Lost replies require human review.
    with db.atomic():
        r = db.one("rows", key)
        b = get_batch(db, r["batch_id"])
        c = db.one("campaigns", r["campaign_id"])
        guard(db, b)
        check(
            b["status"] == "in_progress"
            and r["status"] == "pending"
            and next_row(db, b)["id"] == key,
            "This recipient is no longer next.",
            409,
        )
        check(valid(db, r), "Consent changed. Skip this recipient.", 409)
        record(
            db,
            r,
            "needs_review",
            "Awaiting WhatsApp acknowledgement",
            sender_number=state.get("number"),
            sending_until=(now() + timedelta(seconds=60)).isoformat(),
        )
        refresh(db, b)
    status = "needs_review"
    reason = "Check WhatsApp before marking the outcome."
    receipt = {}
    extra = media_payload(db, (c.get("message_version") or {}).get("media_id"))
    try:
        if valid(db, r):
            receipt = bridge(
                db,
                "send",
                chat=r["phone"],
                text=r["rendered_message"],
                expectedNumber=state.get("number"),
                **extra,
            )
            for part in r.get("rendered_extra_messages") or []:
                if not (part.get("text") or "").strip() and not part.get("media_id"):
                    continue
                time.sleep(0.8)
                p_extra = media_payload(db, part.get("media_id"))
                bridge(
                    db,
                    "send",
                    chat=r["phone"],
                    text=(part.get("text") or "").strip(),
                    expectedNumber=state.get("number"),
                    **p_extra,
                )
            if (receipt.get("ack") or 0) > 0:
                status = "confirmed_sent"
                reason = ""
            elif receipt.get("ack") == -1:
                status = "failed"
                reason = "Rejected by WhatsApp"
        else:
            status = "skipped"
            reason = "Consent changed"
    except HTTPException:
        pass
    with db.atomic():
        r = db.one("rows", key)
        check(r["status"] == "needs_review", "Already reviewed.", 409)
        record(
            db,
            r,
            status,
            reason,
            sending_until=None,
            receipt_id=receipt.get("id"),
            ack=receipt.get("ack"),
        )
        return dict(status=status, batch=refresh(db, db.one("batches", b["id"])))
