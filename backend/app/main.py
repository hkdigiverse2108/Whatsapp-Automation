"""Single-origin HTTP entry point. All workspace routers require an active account."""

from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Request, HTTPException
from fastapi.responses import JSONResponse, FileResponse
from fastapi.staticfiles import StaticFiles
from pymongo.errors import DuplicateKeyError, PyMongoError
from app.database import setup, mongo
from app.config import settings
from app.routes import (
    admin,
    auth,
    bot,
    campaigns,
    contacts,
    reports,
    settings as preferences,
    templates,
    whatsapp,
)
from app.routes.auth import require_current_user
from app.routes.admin import bootstrap_admin


@asynccontextmanager
async def lifespan(app):
    if (
        not settings.smtp_host
        or not settings.smtp_from
        or len(settings.otp_secret) < 32
        or len(settings.bridge_secret) < 32
    ):
        raise RuntimeError(
            "Configure SMTP_HOST, SMTP_FROM, OTP_SECRET and BRIDGE_SECRET."
        )
    setup()
    bootstrap_admin()
    from app.database import Workspace, col
    from app.routes.settings import snapshot

    for user in col("users").find({"prefs.auto_local_backup": True}):
        db = Workspace(user)
        with db.atomic():
            snapshot(db, "auto")
    from app.services.access import monitor

    with monitor(mongo()):
        yield
    mongo().client.close()
    mongo.cache_clear()


app = FastAPI(
    title="HK Connect",
    version="3.1",
    lifespan=lifespan,
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.middleware("http")
async def protect(request: Request, call_next):
    if (
        request.method not in {"GET", "HEAD", "OPTIONS"}
        and not request.url.path.startswith("/api/internal/")
        and request.headers.get("x-hk-request") != "1"
    ):
        return JSONResponse({"detail": "Use the HK Connect application."}, 403)
    if int(request.headers.get("content-length", "0")) > 105 * 1024 * 1024:
        return JSONResponse({"detail": "Upload exceeds 100 MB."}, 413)
    response = await call_next(request)
    response.headers.update(
        {
            "X-Content-Type-Options": "nosniff",
            "Referrer-Policy": "no-referrer",
            "X-Frame-Options": "DENY",
            "Content-Security-Policy": "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
        }
    )
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


@app.exception_handler(DuplicateKeyError)
async def conflict(request, exc):
    return JSONResponse(
        {"detail": "This record already exists or is used by another record."}, 409
    )


@app.exception_handler(PyMongoError)
async def db_error(request, exc):
    if exc.has_error_label("TransientTransactionError"):
        return JSONResponse({"detail": "Concurrent change. Refresh and retry."}, 409)
    return JSONResponse(
        {"detail": "Database unavailable. Check status before retrying."}, 503
    )


@app.get("/api/health")
def health():
    from app.services.cache import cache_status

    mongo().command("ping")
    return {"status": "ok", "version": "3.1", "cache": cache_status()}


app.include_router(auth.router, prefix="/api")
app.include_router(admin.router, prefix="/api")
app.include_router(bot.internal_router)
for module in (
    whatsapp,
    contacts,
    templates,
    campaigns,
    bot,
    reports,
    preferences,
):
    app.include_router(module.router, dependencies=[Depends(require_current_user)])

dist = settings.frontend_dist_path
if (dist / "assets").exists():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")


@app.get("/")
def home():
    if not (dist / "index.html").is_file():
        raise HTTPException(503, "Build the frontend first.")
    return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})


@app.post("/api/internal/whatsapp-event")
def linked_update(request: Request, workspace: str):
    import hmac, re
    from app.services.access import publish

    if not hmac.compare_digest(
        request.headers.get("authorization", "").encode(),
        ("Bearer " + settings.bridge_secret).encode(),
    ) or not re.fullmatch(r"ws_[a-f0-9]{16}", workspace):
        raise HTTPException(403, "Private bridge only.")
    from app.services.cache import cache_del

    cache_del(workspace, "wa:chats")
    publish(workspace, "whatsapp")
    return {"ok": True}
