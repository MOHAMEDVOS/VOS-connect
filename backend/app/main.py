import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, Response, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import (
    assert_app_db_password_set, assert_jwt_secret_configured, assert_owner_email_configured,
    assert_webhook_signatures_enabled, get_settings,
)
from app.db import assert_isolation_enforced, close_pool, init_pool
from app.routers import (
    auth, campaigns, integrations, lead_statuses, leads, numbers, public, recordings, settings, stats, transcripts, webhooks,
)
from app.services.google_sheets import SheetsNotConfigured
from app.services.platform_config import load_overrides
from app.services.responses import fail, ok
from app.services.route_paths import API_PREFIX, WEBHOOK_PREFIX
from app.services.signatures import BadSignature
from app.services.twilio_client import TwilioError, TwilioNotConfigured

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    assert_jwt_secret_configured()
    assert_owner_email_configured()
    assert_app_db_password_set()
    assert_webhook_signatures_enabled()
    await init_pool()
    await assert_isolation_enforced()
    await load_overrides()
    yield
    await close_pool()


app = FastAPI(title="VOS Connect", version="0.1.0", lifespan=lifespan)

app.add_middleware(
    CORSMiddleware,
    allow_origins=get_settings().cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


# every error has the success shape too, so the frontend never branches on kind
@app.exception_handler(HTTPException)
async def http_error(request, exc: HTTPException):
    return JSONResponse(status_code=exc.status_code, content=fail(exc.detail))


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc: RequestValidationError):
    first = exc.errors()[0]
    field = ".".join(str(p) for p in first["loc"][1:]) or "request"
    return JSONResponse(status_code=422, content=fail(f"{field}: {first['msg']}"))


# routers raise these and never catch them
@app.exception_handler(TwilioNotConfigured)
@app.exception_handler(SheetsNotConfigured)
async def not_configured(request, exc: Exception):
    return JSONResponse(status_code=409, content=fail(str(exc)))


@app.exception_handler(TwilioError)
async def twilio_error(request, exc: TwilioError):
    return JSONResponse(status_code=502, content=fail(str(exc)))


# plain text: Twilio only reads the status code
@app.exception_handler(BadSignature)
async def bad_signature(request, exc: BadSignature):
    return Response(status_code=403, content="invalid signature")


app.include_router(public.router)
app.include_router(auth.router)
app.include_router(campaigns.router)
app.include_router(leads.router)
app.include_router(integrations.router)
app.include_router(lead_statuses.router)
app.include_router(numbers.router)
app.include_router(recordings.router)
app.include_router(settings.router)
app.include_router(stats.router)
app.include_router(transcripts.router)
app.include_router(webhooks.router)


@app.get("/health")
async def health():
    return ok({"status": "ok"})


# the Vite build is served from this service: one origin, no CORS
_STATIC = Path(__file__).resolve().parent.parent / "static"
_API_PATHS = tuple(prefix.lstrip("/") + "/" for prefix in (API_PREFIX, WEBHOOK_PREFIX))   # kept out of the SPA fallback

if _STATIC.is_dir():
    app.mount("/assets", StaticFiles(directory=_STATIC / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        if full_path.startswith(_API_PATHS):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
        # resolve before serving: full_path is attacker-controlled ("../" traversal)
        candidate = (_STATIC / full_path).resolve()
        if full_path and candidate.is_relative_to(_STATIC) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_STATIC / "index.html")
