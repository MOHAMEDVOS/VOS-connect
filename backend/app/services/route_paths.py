"""URL prefixes shared by the routers, the response builders and the SPA fallback in main.py."""

API_PREFIX = "/api"
WEBHOOK_PREFIX = "/webhooks"
RECORDINGS_PREFIX = f"{API_PREFIX}/recordings"
RECORDING_AUDIO_ROUTE = "/{contact_id}/audio"   # relative to RECORDINGS_PREFIX
