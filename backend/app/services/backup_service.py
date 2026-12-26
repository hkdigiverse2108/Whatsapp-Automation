"""Local SQLite backup, restore, and safe application reset service."""
from __future__ import annotations

import shutil
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import reconfigure_database
from app.migrations import run_migrations
from app.models import BackupHistory
from app.services.settings_service import get_setting, log_activity
from app.utils.security import ensure_within_dir


def create_backup(db: Session, *, backup_type: str = "manual", notes: str = "") -> dict[str, Any]:
    backup_dir = Path(str(get_setting(db, "backup_location", settings.backups_path)))
    backup_dir.mkdir(parents=True, exist_ok=True)
    db_file = settings.db_file
    if not db_file.exists():
        raise ValueError("Database file does not exist yet.")

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    filename = f"hk_connect_{backup_type}_{stamp}.db"
    target = backup_dir / filename

    # Safe online backup using SQLite backup API
    src = sqlite3.connect(str(db_file))
    dst = sqlite3.connect(str(target))
    try:
        src.backup(dst)
    finally:
        dst.close()
        src.close()

    size_bytes = target.stat().st_size
    rec = BackupHistory(
        filename=filename,
        file_path=str(target),
        file_size_bytes=size_bytes,
        backup_type=backup_type,
        status="completed",
        notes=notes or None,
    )
    db.add(rec)
    db.flush()

    log_activity(
        db,
        category="system",
        action="backup_created",
        severity="success",
        entity_type="backup",
        entity_id=rec.id,
        summary=f"Created local database backup '{filename}' ({size_bytes // 1024} KB)",
    )
    return {
        "id": rec.id,
        "filename": rec.filename,
        "file_path": rec.file_path,
        "file_size_bytes": rec.file_size_bytes,
        "backup_type": rec.backup_type,
        "status": rec.status,
        "notes": rec.notes,
        "created_at": rec.created_at.isoformat(),
    }


def list_backups(db: Session) -> list[dict[str, Any]]:
    rows = db.scalars(select(BackupHistory).order_by(BackupHistory.created_at.desc())).all()
    return [
        {
            "id": r.id,
            "filename": r.filename,
            "file_path": r.file_path,
            "file_size_bytes": r.file_size_bytes,
            "backup_type": r.backup_type,
            "status": r.status,
            "notes": r.notes,
            "created_at": r.created_at.isoformat(),
        }
        for r in rows
    ]


def restore_backup(db: Session, backup_id: int) -> dict[str, Any]:
    rec = db.get(BackupHistory, backup_id)
    if not rec:
        raise ValueError("Backup record not found.")

    backup_dir = Path(str(get_setting(db, "backup_location", settings.backups_path)))
    backup_path = ensure_within_dir(Path(rec.file_path), backup_dir)
    if not backup_path.exists():
        raise ValueError(f"Backup file missing on disk: {backup_path.name}")

    # Verify SQLite integrity before restoring
    chk = sqlite3.connect(str(backup_path))
    try:
        res = chk.execute("PRAGMA integrity_check;").fetchone()
        if not res or res[0] != "ok":
            raise ValueError("Backup file failed SQLite integrity check.")
    finally:
        chk.close()

    target_db = settings.db_file
    db.close()
    database.engine.dispose()
    shutil.copy2(str(backup_path), str(target_db))
    reconfigure_database(target_db)
    run_migrations()
    return {"restored": True, "filename": rec.filename}


def reset_application_data(db: Session, *, create_pre_reset_backup: bool = True) -> dict[str, Any]:
    if create_pre_reset_backup:
        create_backup(db, backup_type="pre_reset", notes="Automatic safety backup before application reset")
        db.commit()

    from app.database import Base
    db.close()
    database.engine.dispose()
    Base.metadata.drop_all(bind=database.engine)
    run_migrations()
    return {"reset": True}
