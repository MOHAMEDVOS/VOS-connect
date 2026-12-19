"""Config the frontend needs before anyone is signed in."""

from fastapi import APIRouter

from app.config import get_settings
from app.models.intents import INTENT_LABELS
from app.models.statuses import STATUS_COLORS
from app.services.responses import ok

router = APIRouter(prefix="/api/public", tags=["public"])


@router.get("/config")
async def public_config():
    settings = get_settings()
    return ok({
        "google_client_id": settings.google_client_id,
        "password_login_enabled": settings.allow_password_login,
        "status_colors": list(STATUS_COLORS),
        "intent_labels": INTENT_LABELS,
    })
