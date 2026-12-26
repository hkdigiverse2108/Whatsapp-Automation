"""Application configuration for HK Connect."""
from __future__ import annotations

import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(PROJECT_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "HK Connect"
    company_name: str = "HK Connect Workspace"
    host: str = "127.0.0.1"
    port: int = 8000
    default_country_code: str = "+91"
    default_daily_limit: int = 70
    overall_daily_limit: int = 100
    default_timezone: str = "Asia/Kolkata"
    debug: bool = False

    database_path: str = "storage/database/hk_connect.db"
    browser_profile_dir: str = "storage/browser-profile"
    uploads_dir: str = "storage/uploads"
    exports_dir: str = "storage/exports"
    backups_dir: str = "storage/backups"
    logs_dir: str = "storage/logs"

    chrome_executable_path: str = ""
    browser_integration_mode: str = "auto"  # auto | playwright | system_chrome

    def resolve_path(self, raw_path: str) -> Path:
        p = Path(raw_path)
        if p.is_absolute():
            return p
        return (PROJECT_ROOT / p).resolve()

    @property
    def db_file(self) -> Path:
        override = os.environ.get("HK_CONNECT_DB_PATH")
        if override:
            return Path(override).resolve()
        return self.resolve_path(self.database_path)

    @property
    def browser_profile_path(self) -> Path:
        return self.resolve_path(self.browser_profile_dir)

    @property
    def uploads_path(self) -> Path:
        return self.resolve_path(self.uploads_dir)

    @property
    def exports_path(self) -> Path:
        return self.resolve_path(self.exports_dir)

    @property
    def backups_path(self) -> Path:
        return self.resolve_path(self.backups_dir)

    @property
    def logs_path(self) -> Path:
        return self.resolve_path(self.logs_dir)

    @property
    def frontend_dist_path(self) -> Path:
        return PROJECT_ROOT / "frontend" / "dist"

    def ensure_storage_dirs(self) -> None:
        for path in [
            self.db_file.parent,
            self.browser_profile_path,
            self.uploads_path,
            self.exports_path,
            self.backups_path,
            self.logs_path,
        ]:
            path.mkdir(parents=True, exist_ok=True)


settings = Settings()
