"""FastAPI entrypoint for HK Connect – WhatsApp Campaign Manager."""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import SessionLocal
from app.migrations import run_migrations
from app.routes import admin, auth, batches, campaigns, contacts, dashboard, reports, settings as settings_route, templates, user, whatsapp
from app.services.backup_service import create_backup
from app.services.settings_service import get_setting

# Configure local file logging
settings.ensure_storage_dirs()
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
    handlers=[
        logging.FileHandler(settings.logs_path / "hk_connect.log", encoding="utf-8"),
        logging.StreamHandler(),
    ],
)
logger = logging.getLogger("hk_connect")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    logger.info("Initializing HK Connect database and storage...")
    run_migrations()
    # Optional automatic startup backup
    try:
        with SessionLocal() as db:
            if get_setting(db, "auto_local_backup", True) and settings.db_file.exists():
                create_backup(db, backup_type="auto", notes="Automatic startup backup")
                db.commit()
    except Exception as exc:
        logger.warning("Startup auto-backup skipped: %s", exc)
    yield
    logger.info("Shutting down HK Connect cleanly.")


app = FastAPI(
    title="HK Connect – WhatsApp Campaign Manager",
    description="Local-only internal REST API for consent-based WhatsApp Web campaign management.",
    version="1.0.0",
    lifespan=lifespan,
)

# Restrict CORS strictly to localhost origins
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:8000",
        "http://localhost:8000",
        "http://127.0.0.1:5173",
        "http://localhost:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def global_exception_handler(_request: Request, exc: Exception):
    logger.exception("Unhandled error: %s", exc)
    return JSONResponse(status_code=500, content={"detail": "Internal server error. Check local logs for details."})


# Register internal API routers
app.include_router(auth.router, prefix="/api")
app.include_router(user.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(dashboard.router)
app.include_router(whatsapp.router)
app.include_router(contacts.router)
app.include_router(templates.router)
app.include_router(campaigns.router)
app.include_router(batches.router)
app.include_router(reports.router)
app.include_router(settings_route.router)

# Serve built React frontend statically if present
dist_dir: Path = settings.frontend_dist_path
if (dist_dir / "assets").exists():
    app.mount("/assets", StaticFiles(directory=str(dist_dir / "assets")), name="assets")


@app.get("/{full_path:path}")
def serve_spa(full_path: str):
    if full_path.startswith("api/"):
        raise HTTPException(404, "API endpoint not found.")
    index_file = dist_dir / "index.html"
    if full_path:
        candidate = (dist_dir / full_path).resolve()
        try:
            candidate.relative_to(dist_dir.resolve())
            if candidate.is_file():
                return FileResponse(candidate)
        except ValueError:
            raise HTTPException(403, "Forbidden.")
    if index_file.exists():
        return FileResponse(index_file)
    return JSONResponse(
        {
            "app": "HK Connect",
            "status": "Backend running",
            "docs": "/docs",
            "note": "Frontend build not found in frontend/dist. Run setup.bat or npm run build.",
        }
    )
