"""Settings, local backup/restore, reset, and Demo Mode routes."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.schemas import SettingsUpdateRequest
from app.services.backup_service import create_backup, list_backups, reset_application_data, restore_backup
from app.services.demo_service import clear_demo_data, seed_demo_data
from app.services.settings_service import get_all_settings, log_activity, set_setting

router = APIRouter(prefix="/api", tags=["settings"])

ALLOWED_SETTINGS = {
    "app_name",
    "company_name",
    "company_logo",
    "default_country_code",
    "default_daily_limit",
    "overall_daily_limit",
    "timezone",
    "working_days",
    "theme",
    "browser_profile_location",
    "export_folder",
    "backup_location",
    "auto_local_backup",
    "auto_send_enabled",
    "demo_mode",
}


@router.get("/settings")
def read_settings(db: Session = Depends(get_db)):
    return get_all_settings(db)


@router.put("/settings")
def update_settings(payload: SettingsUpdateRequest, db: Session = Depends(get_db)):
    for key, val in payload.values.items():
        if key in ALLOWED_SETTINGS:
            set_setting(db, key, val)
    log_activity(
        db,
        category="settings",
        action="settings_updated",
        severity="info",
        summary="Updated application settings",
    )
    db.commit()
    return get_all_settings(db)


@router.get("/backups")
def get_backups(db: Session = Depends(get_db)):
    return list_backups(db)


@router.post("/backups", status_code=201)
def create_manual_backup(db: Session = Depends(get_db)):
    try:
        rec = create_backup(db, backup_type="manual", notes="Manual backup from Settings")
        db.commit()
        return rec
    except Exception as exc:
        db.rollback()
        raise HTTPException(500, str(exc))


@router.post("/backups/{backup_id}/restore")
def restore_from_backup(backup_id: int, db: Session = Depends(get_db)):
    try:
        return restore_backup(db, backup_id)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.post("/settings/reset")
def reset_application(db: Session = Depends(get_db)):
    try:
        return reset_application_data(db, create_pre_reset_backup=True)
    except Exception as exc:
        raise HTTPException(500, str(exc))


@router.post("/demo/enable")
def enable_demo_mode(db: Session = Depends(get_db)):
    res = seed_demo_data(db)
    db.commit()
    return {"demo_mode": True, **res}


@router.post("/demo/disable")
def disable_demo_mode(db: Session = Depends(get_db)):
    set_setting(db, "demo_mode", False)
    db.commit()
    return {"demo_mode": False}


@router.post("/demo/reset")
def reset_demo_mode(db: Session = Depends(get_db)):
    clear_demo_data(db, keep_mode=True)
    res = seed_demo_data(db)
    db.commit()
    return {"demo_mode": True, **res}
