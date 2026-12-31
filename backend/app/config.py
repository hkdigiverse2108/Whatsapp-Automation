from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=PROJECT_ROOT / ".env", extra="ignore")
    mongodb_uri: str = ""
    mongodb_db: str = ""
    admin_email: str = ""
    admin_password: str = ""
    admin_name: str = "Main Admin"
    cookie_secure: bool = True
    bridge_url: str = "http://127.0.0.1:3100"
    bridge_secret: str = ""
    redis_url: str = ""
    otp_secret: str = ""
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    smtp_ssl: bool = False
    ai_url: str = ""
    ai_model: str = ""
    ai_key: str = ""

    @property
    def frontend_dist_path(self):
        return PROJECT_ROOT / "frontend" / "dist"


settings = Settings()
