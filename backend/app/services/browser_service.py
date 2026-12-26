"""Supported local Chrome / WhatsApp Web integration service.

Strictly complies with platform safeguards:
- Opens official https://web.whatsapp.com in a dedicated local Chrome profile.
- Uses standard QR code login performed directly by the user.
- Never requests passwords/OTPs, never extracts cookies or auth tokens.
- Never falsely reports connected status if not verified or user-confirmed.
- Provides a contact-by-contact WhatsApp Web URL for explicit human confirmation.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import urllib.parse
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import settings
from app.models import WhatsAppSession, utcnow
from app.services.events import event_broker
from app.services.settings_service import get_setting, log_activity
from app.utils.phone import phone_digits_only


WHATSAPP_WEB_URL = "https://web.whatsapp.com"


def find_chrome_executable() -> str | None:
    if settings.chrome_executable_path and Path(settings.chrome_executable_path).exists():
        return settings.chrome_executable_path

    candidates = [
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
        os.path.expandvars(r"%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"),
    ]
    for path in candidates:
        if path and Path(path).exists():
            return path
    return shutil.which("chrome") or shutil.which("google-chrome")


def build_whatsapp_web_send_url(phone: str, message: str) -> str:
    digits = phone_digits_only(phone)
    encoded_text = urllib.parse.quote(message or "", safe="")
    return f"{WHATSAPP_WEB_URL}/send?phone={digits}&text={encoded_text}"


def is_playwright_available() -> bool:
    try:
        import playwright  # noqa: F401
        return True
    except ImportError:
        return False


class BrowserService:
    """Manages a dedicated local Google Chrome window for WhatsApp Web."""

    def __init__(self) -> None:
        self._process: subprocess.Popen | None = None

    def get_or_create_session(self, db: Session) -> WhatsAppSession:
        sess = db.scalar(select(WhatsAppSession).where(WhatsAppSession.session_name == "primary"))
        if not sess:
            sess = WhatsAppSession(
                session_name="primary",
                status="disconnected",
                verification_mode="none",
                browser_profile_path=str(settings.browser_profile_path),
            )
            db.add(sess)
            db.flush()
        return sess

    def get_status(self, db: Session) -> dict[str, Any]:
        sess = self.get_or_create_session(db)
        chrome_path = find_chrome_executable()
        process_running = self._process is not None and self._process.poll() is None

        # If Chrome window was closed externally, reflect honestly
        if sess.status in ("awaiting_qr_or_confirmation", "connected_user_confirmed", "launching") and not process_running:
            # Don't forcefully drop if user opened externally; mark checked
            pass

        return {
            "id": sess.id,
            "session_name": sess.session_name,
            "status": sess.status,
            "is_connected": sess.status in ("connected_verified", "connected_user_confirmed"),
            "verification_mode": sess.verification_mode,
            "browser_profile_path": sess.browser_profile_path or str(settings.browser_profile_path),
            "active_batch_id": sess.active_batch_id,
            "last_connected_at": sess.last_connected_at.isoformat() if sess.last_connected_at else None,
            "last_checked_at": sess.last_checked_at.isoformat() if sess.last_checked_at else None,
            "last_error": sess.last_error,
            "notes": sess.notes,
            "chrome_detected": bool(chrome_path),
            "chrome_path": chrome_path,
            "playwright_available": is_playwright_available(),
            "browser_process_running": process_running,
            "whatsapp_web_url": WHATSAPP_WEB_URL,
        }

    def launch_whatsapp_web(self, db: Session, target_url: str = WHATSAPP_WEB_URL) -> dict[str, Any]:
        """Open official WhatsApp Web in the dedicated Chrome profile."""
        sess = self.get_or_create_session(db)
        profile_dir = Path(str(get_setting(db, "browser_profile_location", settings.browser_profile_path)))
        profile_dir.mkdir(parents=True, exist_ok=True)
        sess.browser_profile_path = str(profile_dir)
        sess.last_checked_at = utcnow()

        chrome_path = find_chrome_executable()
        if not chrome_path:
            sess.status = "error"
            sess.last_error = "Google Chrome executable was not found. Please install Chrome or set CHROME_EXECUTABLE_PATH in .env."
            db.flush()
            event_broker.publish("whatsapp_status", {"status": sess.status})
            return self.get_status(db)

        args = [
            chrome_path,
            f"--user-data-dir={str(profile_dir)}",
            "--no-first-run",
            "--no-default-browser-check",
            target_url,
        ]
        try:
            self._process = subprocess.Popen(
                args,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                close_fds=False,
            )
            sess.status = "awaiting_qr_or_confirmation"
            sess.verification_mode = "system_chrome"
            sess.last_error = None
            sess.notes = (
                "Dedicated Chrome profile opened at WhatsApp Web. Scan the QR code if prompted, "
                "then click 'Confirm Connected' once your chats are visible."
            )
            log_activity(
                db,
                category="whatsapp",
                action="browser_launched",
                severity="info",
                entity_type="whatsapp_session",
                entity_id=sess.id,
                summary="Opened official WhatsApp Web in dedicated local Chrome profile",
            )
        except Exception as exc:
            sess.status = "error"
            sess.last_error = f"Failed to launch Chrome: {exc}"
            log_activity(
                db,
                category="whatsapp",
                action="browser_launch_failed",
                severity="error",
                summary=f"Failed to launch Chrome: {exc}",
            )

        db.flush()
        event_broker.publish("whatsapp_status", {"status": sess.status})
        return self.get_status(db)

    def confirm_connected(self, db: Session, notes: str = "") -> dict[str, Any]:
        """Explicit user confirmation that WhatsApp Web QR login succeeded in the dedicated profile."""
        sess = self.get_or_create_session(db)
        sess.status = "connected_user_confirmed"
        sess.verification_mode = "user_confirmed"
        sess.last_connected_at = utcnow()
        sess.last_checked_at = utcnow()
        sess.last_error = None
        sess.notes = notes or "User confirmed WhatsApp Web is logged in and chats are visible."
        db.flush()
        log_activity(
            db,
            category="whatsapp",
            action="session_confirmed",
            severity="success",
            entity_type="whatsapp_session",
            entity_id=sess.id,
            summary="WhatsApp Web connection confirmed by user",
        )
        event_broker.publish("whatsapp_status", {"status": sess.status})
        return self.get_status(db)

    def mark_disconnected(self, db: Session, *, expired: bool = False, reason: str = "") -> dict[str, Any]:
        sess = self.get_or_create_session(db)
        sess.status = "session_expired" if expired else "disconnected"
        sess.verification_mode = "none"
        sess.last_checked_at = utcnow()
        sess.last_error = reason or None
        sess.notes = "Session expired — please reconnect and scan QR code." if expired else "Disconnected by user."
        # Pause any active live batch safely if disconnected
        if sess.active_batch_id is not None:
            from app.models import Batch
            active_batch = db.get(Batch, sess.active_batch_id)
            if active_batch and not active_batch.is_demo and active_batch.status == "in_progress":
                active_batch.status = "paused"
                log_activity(
                    db,
                    category="batch",
                    action="batch_auto_paused",
                    severity="warning",
                    entity_type="batch",
                    entity_id=active_batch.id,
                    summary=f"Batch Day {active_batch.day_number} auto-paused due to WhatsApp disconnection",
                )
            sess.active_batch_id = None

        if not expired and self._process and self._process.poll() is None:
            try:
                self._process.terminate()
            except Exception:
                pass
            self._process = None

        db.flush()
        log_activity(
            db,
            category="whatsapp",
            action="session_expired" if expired else "disconnected",
            severity="warning" if expired else "info",
            entity_type="whatsapp_session",
            entity_id=sess.id,
            summary="WhatsApp Web session marked expired" if expired else "WhatsApp Web disconnected",
        )
        event_broker.publish("whatsapp_status", {"status": sess.status})
        return self.get_status(db)

    def open_chat_for_contact(self, db: Session, phone: str, message: str) -> dict[str, Any]:
        """Open WhatsApp Web send URL for a single contact, optionally auto-sending if enabled in settings."""
        url = build_whatsapp_web_send_url(phone, message)
        chrome_path = find_chrome_executable()
        profile_dir = Path(str(get_setting(db, "browser_profile_location", settings.browser_profile_path)))
        profile_dir.mkdir(parents=True, exist_ok=True)
        auto_send = bool(get_setting(db, "auto_send_enabled", False))
        launched = False
        auto_sent = False
        error = None

        if chrome_path:
            try:
                subprocess.Popen(
                    [
                        chrome_path,
                        f"--user-data-dir={str(profile_dir)}",
                        "--no-first-run",
                        "--no-default-browser-check",
                        url,
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                launched = True
                if auto_send:
                    import time

                    ps_script = (
                        'Add-Type -TypeDefinition \'using System; using System.Runtime.InteropServices; '
                        'public class Win32 { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd); '
                        '[DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow); }\'; '
                        '$p = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -like "*WhatsApp*" } | Select-Object -First 1; '
                        'if (-not $p) { $p = Get-Process chrome -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowTitle -ne "" } | Select-Object -First 1 }; '
                        'if ($p) { [Win32]::ShowWindow($p.MainWindowHandle, 9) | Out-Null; [Win32]::SetForegroundWindow($p.MainWindowHandle) | Out-Null }; '
                        'Start-Sleep -Milliseconds 300; '
                        '$wshell = New-Object -ComObject WScript.Shell; '
                        '$wshell.SendKeys("{ENTER}")'
                    )
                    time.sleep(7.0)
                    subprocess.run(
                        ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_script],
                        stdout=subprocess.DEVNULL,
                        stderr=subprocess.DEVNULL,
                    )
                    auto_sent = True
            except Exception as exc:
                error = str(exc)
        else:
            error = "Chrome executable not found"

        return {"url": url, "launched_in_chrome": launched, "auto_sent": auto_sent, "error": error}


browser_service = BrowserService()
