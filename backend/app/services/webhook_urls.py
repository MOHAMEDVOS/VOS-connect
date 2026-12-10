"""Where Twilio calls us back. The webhook routes and everything that hands Twilio one of these read them here."""

from app.config import get_settings

VOICE = "/webhooks/twilio/voice"
VOICE_STATUS = "/webhooks/twilio/voice/status"
WHISPER = "/webhooks/twilio/whisper"
RECORDING = "/webhooks/twilio/recording"
SMS = "/webhooks/twilio/sms"


def webhook_url(path: str) -> str:
    """Absolute URL for a path on this server -- what a carrier calls back to."""
    return get_settings().public_base_url.rstrip("/") + path
