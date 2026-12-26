"""MongoDB Atlas sync service for HK Connect (hk_connect_db)."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any

try:
    from dotenv import load_dotenv

    load_dotenv()
except ImportError:
    pass


def get_mongo_db():
    """Return the configured MongoDB database instance, or None if not configured."""
    uri = os.getenv("MONGODB_URI", "").strip()
    db_name = os.getenv("MONGODB_DB_NAME", "hk_connect_db").strip() or "hk_connect_db"
    if not uri:
        return None
    try:
        from pymongo import MongoClient

        client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        return client[db_name]
    except Exception:
        return None


def ensure_mongo_collections() -> dict[str, Any]:
    """Verify MongoDB connection and ensure core collections exist in hk_connect_db."""
    db = get_mongo_db()
    if db is None:
        return {"connected": False, "error": "MONGODB_URI not configured or pymongo unavailable"}
    try:
        db.command("ping")
        existing = set(db.list_collection_names())
        for name in ("contacts", "campaigns", "batches", "activity_logs"):
            if name not in existing:
                db.create_collection(name)
        db["app_meta"].update_one(
            {"_id": "hk_connect"},
            {"$set": {"app": "HK Connect", "updated_at": datetime.now(timezone.utc)}},
            upsert=True,
        )
        return {"connected": True, "database": db.name, "collections": db.list_collection_names()}
    except Exception as exc:
        return {"connected": False, "error": str(exc)}
