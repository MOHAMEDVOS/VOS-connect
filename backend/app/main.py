import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException, status
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import assert_jwt_secret_configured, get_settings
from app.db import assert_isolation_enforced, close_pool, init_pool
from app.routers import (
    auth, campaigns, integrations, lead_statuses, leads, numbers, public, recordings, settings, stats, transcripts, webhooks,
)
from app.services.twilio_client import TwilioError, TwilioNotConfigured

logging.basicConfig(
    level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s"
)


@asynccontextmanager
async def lifespan(app: FastAPI):
    assert_jwt_secret_configured()
    await init_pool()
    await assert_isolation_enforced()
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


# Every error leaves through the same shape the success path uses, so the
# frontend never has to branch on which kind of failure it got.
@app.exception_handler(HTTPException)
async def http_error(request, exc: HTTPException):
    return JSONResponse(
        status_code=exc.status_code, content={"success": False, "error": exc.detail}
    )


@app.exception_handler(RequestValidationError)
async def validation_error(request, exc: RequestValidationError):
    first = exc.errors()[0]
    field = ".".join(str(p) for p in first["loc"][1:]) or "request"
    return JSONResponse(
        status_code=422,
        content={"success": False, "error": f"{field}: {first['msg']}"},
    )


# Twilio provisioning (search/buy a number) hits the same two failure modes
# everywhere it's called, so the routers raise these and never catch them.
@app.exception_handler(TwilioNotConfigured)
async def twilio_not_configured(request, exc: TwilioNotConfigured):
    return JSONResponse(status_code=409, content={"success": False, "error": str(exc)})


@app.exception_handler(TwilioError)
async def twilio_error(request, exc: TwilioError):
    return JSONResponse(status_code=502, content={"success": False, "error": str(exc)})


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
    return {"success": True, "data": {"status": "ok"}}


# In production the Vite build is copied to ./static and served from this same
# service, so the dashboard and the API share one origin -- no CORS, one Railway
# domain, and the /api prefix is identical in dev and prod.
_STATIC = Path(__file__).resolve().parent.parent / "static"

if _STATIC.is_dir():
    app.mount("/assets", StaticFiles(directory=_STATIC / "assets"), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    async def spa(full_path: str):
        # Anything that is not an API or webhook route is a client-side route,
        # so hand back index.html and let React Router resolve it.
        if full_path.startswith(("api/", "webhooks/", "health")):
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
        # Resolve before serving -- full_path is attacker-controlled, and
        # "../.env" would otherwise escape _STATIC entirely (StaticFiles
        # guards against this for /assets; this hand-rolled fallback didn't).
        candidate = (_STATIC / full_path).resolve()
        if full_path and candidate.is_relative_to(_STATIC) and candidate.is_file():
            return FileResponse(candidate)
        return FileResponse(_STATIC / "index.html")
