"""Webhook paths, shared by the routes and by everything that gives Twilio a URL."""

from app.config import get_settings

VOICE = "/webhooks/twilio/voice"
VOICE_STATUS = "/webhooks/twilio/voice/status"
WHISPER = "/webhooks/twilio/whisper"
RECORDING = "/webhooks/twilio/recording"
SMS = "/webhooks/twilio/sms"


def webhook_url(path: str) -> str:
    """Absolute URL a carrier calls back to."""
    return get_settings().public_base_url.rstrip("/") + path
