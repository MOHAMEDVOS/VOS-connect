"""Webhook paths, shared by the routes and by everything that gives Twilio a URL."""

from app.config import get_settings
from app.services.route_paths import WEBHOOK_PREFIX

VOICE = f"{WEBHOOK_PREFIX}/twilio/voice"
VOICE_STATUS = f"{WEBHOOK_PREFIX}/twilio/voice/status"
WHISPER = f"{WEBHOOK_PREFIX}/twilio/whisper"
RECORDING = f"{WEBHOOK_PREFIX}/twilio/recording"
SMS = f"{WEBHOOK_PREFIX}/twilio/sms"


def webhook_url(path: str) -> str:
    """Absolute URL a carrier calls back to."""
    return get_settings().public_base_url.rstrip("/") + path
