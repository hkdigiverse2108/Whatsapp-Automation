from zoneinfo import available_timezones
from typing import Literal
from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from bson import BSON
from app.database import DATA, Workspace, uid, check, col, get_db, stamp

router = APIRouter(prefix="/api")
DB = Depends(get_db)


class Prefs(BaseModel):
    app_name: str = Field(min_length=1, max_length=60)
    company_name: str = Field(max_length=120)
    default_country_code: str = Field(pattern=r"^\+[1-9]\d{0,2}$")
    default_daily_limit: int = Field(ge=1, le=5000)
    overall_daily_limit: int = Field(ge=1, le=50000)
    timezone: str
    theme: Literal["light", "dark"]
    auto_local_backup: bool = False


class Theme(BaseModel):
    theme: Literal["light", "dark"]


def write(db, **changes):
    update = {"$set": {"prefs." + k: v for k, v in changes.items()}}
    col("users").update_one({"id": db.user["id"]}, update, session=db.session)
    return {**db.prefs, **changes}


@router.get("/settings")
def read(db: Workspace = DB):
    return db.prefs


@router.put("/settings")
def save(d: Prefs, db: Workspace = DB):
    check(
        d.timezone in available_timezones() and d.app_name.strip(),
        "Enter a name and valid timezone.",
    )
    check(
        d.default_daily_limit <= d.overall_daily_limit,
        "Default batch size exceeds overall limit.",
    )
    with db.atomic():
        db.log("settings", "update", "Workspace preferences updated")
        result = write(db, **d.model_dump())
    from app.services.access import publish

    publish(db.ws, "preferences")
    return result


@router.put("/theme")
def theme(d: Theme, db: Workspace = DB):
    from app.services.access import publish

    result = write(db, theme=d.theme)
    publish(db.ws, "preferences")
    return result


def snapshot(db, kind):
    key = uid()
    n = 0
    for name in DATA:
        docs = []
        for r in db.find(name):
            n += len(BSON.encode(r))
            docs.append(dict(backup=key, kind=name, data=r))
            if len(docs) == 500:
                db.many("snapshot", docs)
                docs = []
        db.many("snapshot", docs)
    return db.insert(
        "backups",
        dict(
            id=key,
            filename=f"HK-{stamp()[:10]}-{key}",
            backup_type=kind,
            file_size_bytes=n,
        ),
    )


@router.get("/backups")
def backups(db: Workspace = DB):
    return list(db.find("backups").sort("created_at", -1))


@router.post("/backups")
def backup(db: Workspace = DB):
    with db.atomic():
        db.log("system", "backup", "Workspace snapshot created")
        return snapshot(db, "manual")


def clear(db):
    # Keep audit history and delivery ledger so a restore never replays sends.
    for name in DATA:
        if name == "campaigns":
            db.change(name, {}, status="deleted")
        elif name in ("rows", "batches"):
            db.change(name, {}, removed=True)
        else:
            db.delete(name, {})


@router.post("/settings/reset")
def reset(db: Workspace = DB):
    with db.atomic():
        snapshot(db, "safety")
        clear(db)
        db.log("system", "reset", "Cleared current workspace view")
    return {"ok": True}


@router.post("/backups/{key}/restore")
def restore(key: int, db: Workspace = DB):
    with db.atomic():
        db.one("backups", key)
        snapshot(db, "safety")
        clear(db)
        for name in DATA:
            q = dict(backup=key, kind=name)
            if name in ("campaigns", "batches", "rows"):
                ids = [
                    x["data"]["id"]
                    for x in db.find("snapshot", q)
                    if not x["data"].get("removed")
                    and x["data"].get("status") != "deleted"
                ]
                db.change(
                    name,
                    {"id": {"$in": ids}},
                    **(
                        {"status": "paused"}
                        if name == "campaigns"
                        else {"removed": False}
                    ),
                )
            else:
                db.many(name, [x["data"] for x in db.find("snapshot", q)])
        blocked = [x["phone"] for x in db.find("blocked")]
        db.change(
            "contacts",
            {"phone": {"$in": blocked}},
            eligible=False,
            consent_verified=False,
            consent_status="opted_out",
        )
        db.log("system", "restore", "Snapshot restored. Restored campaigns paused.")
    return {"ok": True}
