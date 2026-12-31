"""Single Mongo database. Only a verified session can select a workspace."""

from contextlib import contextmanager
from datetime import datetime, timezone
from functools import lru_cache
from zoneinfo import ZoneInfo
import re, secrets
from fastapi import HTTPException, Request
from pymongo import MongoClient
from app.config import settings

FEATURES = [
    "dashboard",
    "whatsapp",
    "inbox",
    "contacts",
    "campaigns",
    "batches",
    "templates",
    "reports",
    "logs",
    "settings",
]
DEFAULTS = dict(
    app_name="HK Connect",
    company_name="",
    company_logo="",
    default_country_code="+91",
    default_daily_limit=100,
    overall_daily_limit=500,
    overall_weekly_limit=3000,
    overall_monthly_limit=10000,
    timezone="Asia/Kolkata",
    working_days=list(range(7)),
    theme="light",
    auto_local_backup=False,
)
DATA = [
    "contacts",
    "groups",
    "templates",
    "campaigns",
    "batches",
    "rows",
    "imports",
    "rejected",
    "consents",
    "chatflags",
]


def now():
    return datetime.now(timezone.utc)


def stamp():
    return now().isoformat(timespec="milliseconds")


def uid():
    return secrets.randbits(52) or 1


def check(condition, message="Invalid request.", status=422):
    if not condition:
        raise HTTPException(status, message)


@lru_cache
def mongo():
    if not settings.mongodb_uri:
        raise RuntimeError("Set MONGODB_URI in .env")
    client = MongoClient(
        settings.mongodb_uri,
        serverSelectionTimeoutMS=8000,
        tz_aware=True,
        appname="HK Connect",
    )
    return (
        client[settings.mongodb_db]
        if settings.mongodb_db
        else client.get_default_database()
    )


def col(name):
    return mongo()["hk_live_" + name]


def setup():
    db = mongo()
    hello = db.command("hello")
    if not (hello.get("setName") or hello.get("msg") == "isdbgrid"):
        raise RuntimeError(
            "Use MongoDB Atlas or a replica set for transactional writes."
        )
    for key in ["email", "workspace_uuid", "id"]:
        col("users").create_index(key, unique=True)
    col("users").create_index(
        "role", unique=True, partialFilterExpression={"role": "super_admin"}
    )
    for name in ["sessions", "otp", "rates"]:
        col(name).create_index("expires", expireAfterSeconds=0)
    for name in DATA + ["logs", "blocked", "backups"]:
        col(name).create_index([("ws", 1), ("id", 1)], unique=True)
    for name, key in [
        ("contacts", "phone"),
        ("groups", "key"),
        ("blocked", "phone"),
        ("chatflags", "chat"),
    ]:
        col(name).create_index([("ws", 1), (key, 1)], unique=True)
    for key in ["batch_id", "campaign_id", "phone", "processed_date"]:
        col("rows").create_index([("ws", 1), (key, 1), ("status", 1)])
    col("logs").create_index([("ws", 1), ("created_at", -1)])
    col("sessions").create_index("user_id")
    col("otp").create_index("challenge", unique=True)
    col("otp").create_index("user_id")
    col("snapshot").create_index([("ws", 1), ("backup", 1)])


def search(query, fields):
    q = query.strip()
    check(
        len(query) <= 100 and not re.search(r"[\x00-\x1f]", query),
        "Search up to 100 printable characters.",
    )
    if not q:
        return {}
    phrases = [
        {field: {"$regex": re.escape(q), "$options": "i"}} for field in fields.split()
    ]
    digits = re.sub(r"\D", "", q)
    if "phone" in fields.split() and digits and re.fullmatch(r"[+() .0-9-]+", q):
        phrases.append({"phone": {"$regex": digits}})
    return {"$or": phrases}


class Workspace:
    def __init__(self, user):
        self.user = user
        self.ws = user["workspace_uuid"]
        self.prefs = {**DEFAULTS, **user.get("prefs", {})}
        self.session = None

    @property
    def today(self):
        return now().astimezone(ZoneInfo(self.prefs["timezone"])).date()

    def scope(self, q=None):
        return {**(q or {}), "ws": self.ws}

    def find(self, name, q=None, projection=None):
        return col(name).find(
            self.scope(q),
            {"_id": 0, "ws": 0} if projection is None else projection,
            session=self.session,
        )

    def count(self, name, q=None):
        return col(name).count_documents(self.scope(q), session=self.session)

    def one(self, name, q, required=True):
        if isinstance(q, int):
            q = {"id": q}
        obj = next(self.find(name, q).limit(1), None)
        if required:
            check(obj, "Record not found.", 404)
        return obj

    def insert(self, name, doc):
        item = {"id": uid(), "created_at": stamp(), **doc}
        col(name).insert_one(self.scope(item), session=self.session)
        return item

    def many(self, name, docs):
        if docs:
            col(name).insert_many(
                [self.scope({"id": uid(), **d}) for d in docs], session=self.session
            )

    def update(self, name, q, changes):
        if isinstance(q, int):
            q = {"id": q}
        return (
            col(name)
            .update_many(self.scope(q), changes, session=self.session)
            .modified_count
        )

    def change(self, collection, key, **data):
        self.update(collection, key, {"$set": {**data, "updated_at": stamp()}})

    def delete(self, name, q):
        return col(name).delete_many(self.scope(q), session=self.session)

    def log(self, category, action, summary, **details):
        self.insert(
            "logs",
            dict(
                category=category,
                action=action,
                summary=summary,
                severity="info",
                details=details,
                actor=self.user["full_name"],
                actor_id=self.user["id"],
            ),
        )

    def allowed(self, feature):
        return self.user["role"] == "super_admin" or feature in self.user["features"]

    @contextmanager
    def atomic(self):
        if self.session is not None:
            yield
            return
        with mongo().client.start_session() as s:
            self.session = s
            try:
                with s.start_transaction():
                    # Serialize changes in this workspace, including consent and daily allowance.
                    r = col("users").update_one(
                        {
                            "id": self.user["id"],
                            "version": self.user["version"],
                            "account_status": "active",
                            "revision": self.user.get("revision", 0),
                        },
                        {"$inc": {"writes": 1}},
                        session=s,
                    )
                    check(r.matched_count, "Workspace changed. Refresh and retry.", 409)
                    yield
                from app.services.access import publish

                publish(self.ws, "data")
            finally:
                self.session = None


def get_db(request: Request):
    db = Workspace(request.state.user)
    return db
