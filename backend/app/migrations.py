"""Versioned SQLite database migrations and initial seed defaults."""
from __future__ import annotations

import json
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import database
from app.config import settings
from app.database import Base, SessionLocal
from app.models import (
    AppSetting,
    MessageTemplate,
    SchemaMigration,
    User,
    WhatsAppSession,
)


DEFAULT_SETTINGS: list[tuple[str, str, str, str]] = [
    ("app_name", "HK Connect", "string", "Application display name"),
    ("company_name", "HK Connect Workspace", "string", "Business or organization name"),
    ("company_logo", "", "string", "Optional company logo data URL or filename"),
    ("default_country_code", "+91", "string", "Default country calling code"),
    ("default_daily_limit", "70", "integer", "Default per-campaign daily contact limit"),
    ("overall_daily_limit", "100", "integer", "Overall daily workload limit across all campaigns"),
    ("timezone", "Asia/Kolkata", "string", "Timezone for daily quotas and batch scheduling"),
    ("working_days", json.dumps([0, 1, 2, 3, 4, 5]), "json", "Working days (0=Mon .. 6=Sun)"),
    ("theme", "light", "string", "UI theme preference (light or dark)"),
    ("browser_profile_location", str(settings.browser_profile_path), "string", "Dedicated Chrome profile folder"),
    ("database_location", str(settings.db_file), "string", "SQLite database path"),
    ("export_folder", str(settings.exports_path), "string", "Folder for exported Excel/CSV reports"),
    ("backup_location", str(settings.backups_path), "string", "Folder for local SQLite backups"),
    ("auto_local_backup", "true", "boolean", "Automatically back up database on startup"),
    ("demo_mode", "false", "boolean", "When true, dashboard displays isolated synthetic demo data"),
]

DEFAULT_TEMPLATES: list[dict] = [
    {
        "name": "Welcome Greeting",
        "category": "Welcome",
        "body": "Hello {{name}}, welcome to {{company}}! Thank you for opting in to receive updates from us. Reply anytime if you have questions.",
        "include_opt_out": True,
    },
    {
        "name": "Customer Follow-up",
        "category": "Customer Follow-up",
        "body": "Hi {{name}}, following up on our recent conversation regarding {{company}}. Please let us know a convenient time to connect with our team in {{city}}.",
        "include_opt_out": True,
    },
    {
        "name": "Appointment Reminder",
        "category": "Appointment Reminder",
        "body": "Dear {{name}}, this is a friendly reminder about your upcoming appointment with our team. Reach out if you need to reschedule.",
        "include_opt_out": False,
    },
    {
        "name": "Service Update",
        "category": "Service Update",
        "body": "Hello {{name}}, we wanted to share an important service update for {{company}}. Thank you for choosing us!",
        "include_opt_out": False,
    },
    {
        "name": "Promotional Announcement",
        "category": "Promotional",
        "body": "Hi {{name}}, we have a new seasonal offer exclusively for our opted-in customers in {{city}}. Message us to learn more!",
        "include_opt_out": True,
    },
]


def _seed_defaults(db: Session) -> None:
    if not db.scalar(select(User).where(User.username == "local_admin")):
        db.add(
            User(
                username="local_admin",
                display_name="Workspace Admin",
                role="admin",
                is_active=True,
            )
        )

    existing_keys = {row[0] for row in db.execute(select(AppSetting.key)).all()}
    for key, val, val_type, desc in DEFAULT_SETTINGS:
        if key not in existing_keys:
            db.add(AppSetting(key=key, value=val, value_type=val_type, description=desc))

    if not db.scalar(select(WhatsAppSession).where(WhatsAppSession.session_name == "primary")):
        db.add(
            WhatsAppSession(
                session_name="primary",
                status="disconnected",
                verification_mode="none",
                browser_profile_path=str(settings.browser_profile_path),
            )
        )

    existing_template_count = len(db.scalars(select(MessageTemplate).where(MessageTemplate.is_demo.is_(False))).all())
    if existing_template_count == 0:
        for t in DEFAULT_TEMPLATES:
            db.add(
                MessageTemplate(
                    name=t["name"],
                    category=t["category"],
                    body=t["body"],
                    include_opt_out=t["include_opt_out"],
                    opt_out_text="Reply STOP to opt out of future messages.",
                    variables_used=",".join(
                        v for v in ["name", "phone", "company", "city"] if f"{{{{{v}}}}}" in t["body"]
                    ),
                    is_demo=False,
                )
            )


def _ensure_columns() -> None:
    """Idempotently add new columns to existing SQLite tables if missing."""
    from sqlalchemy import text

    alter_statements = [
        ("users", "workspace_id", "INTEGER"),
        ("users", "full_name", "VARCHAR(120) DEFAULT '' NOT NULL"),
        ("users", "company_name", "VARCHAR(160) DEFAULT '' NOT NULL"),
        ("users", "mobile_number", "VARCHAR(30)"),
        ("users", "password_hash", "VARCHAR(255) DEFAULT '' NOT NULL"),
        ("users", "account_status", "VARCHAR(30) DEFAULT 'active' NOT NULL"),
        ("users", "must_change_password", "BOOLEAN DEFAULT 0 NOT NULL"),
        ("users", "avatar_filename", "VARCHAR(255)"),
        ("users", "company_logo_filename", "VARCHAR(255)"),
        ("users", "email_verified_at", "DATETIME"),
        ("users", "last_login_at", "DATETIME"),
        ("whatsapp_sessions", "workspace_id", "INTEGER"),
        ("contacts", "workspace_id", "INTEGER"),
        ("contact_groups", "workspace_id", "INTEGER"),
        ("consent_records", "workspace_id", "INTEGER"),
        ("suppression_list", "workspace_id", "INTEGER"),
        ("import_history", "workspace_id", "INTEGER"),
        ("message_templates", "workspace_id", "INTEGER"),
        ("campaigns", "workspace_id", "INTEGER"),
        ("batches", "workspace_id", "INTEGER"),
        ("daily_usage", "workspace_id", "INTEGER"),
        ("activity_logs", "workspace_id", "INTEGER"),
        ("backup_history", "workspace_id", "INTEGER"),
    ]
    with database.engine.begin() as conn:
        for table, col, col_def in alter_statements:
            existing = {row[1] for row in conn.execute(text(f"PRAGMA table_info({table})")).fetchall()}
            if existing and col not in existing:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {col_def}"))


def run_migrations() -> None:
    """Create schema and apply idempotent versioned migrations."""
    settings.ensure_storage_dirs()
    Base.metadata.create_all(bind=database.engine)
    _ensure_columns()

    with SessionLocal() as db:
        applied = {m.version for m in db.scalars(select(SchemaMigration)).all()}

        if 1 not in applied:
            _seed_defaults(db)
            db.add(SchemaMigration(version=1, name="initial_schema_and_defaults"))
            db.commit()
        else:
            # Always ensure core defaults exist if missing
            _seed_defaults(db)
            db.commit()
