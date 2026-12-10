import logging
from urllib.parse import urlsplit

import httpx

from app.config import get_settings

log = logging.getLogger(__name__)
_API = "https://api.twilio.com/2010-04-01"


def webhook_url(path: str) -> str:
    """Absolute URL for a path on this server -- what a carrier calls back to."""
    return get_settings().public_base_url.rstrip("/") + path


async def fetch_recording(recording_url: str) -> httpx.Response:
    """Fetch a call recording from the carrier, authenticated if it's Twilio's own."""
    settings = get_settings()
    host = urlsplit(recording_url).hostname or ""
    is_twilio = host == "twilio.com" or host.endswith(".twilio.com")
    auth = (settings.twilio_account_sid, settings.twilio_auth_token) if settings.twilio_account_sid and is_twilio else None
    url = recording_url if recording_url.endswith(".mp3") else f"{recording_url}.mp3"
    async with httpx.AsyncClient(timeout=30, follow_redirects=True) as client:
        return await client.get(url, auth=auth)


def is_configured() -> bool:
    s = get_settings()
    return bool(s.twilio_account_sid and s.twilio_auth_token)


async def send_sms(*, from_e164: str, to_e164: str, body: str) -> str | None:
    """Send via Twilio, returning the SID or None. Logs failures rather than
    raising -- the lead is already recorded, and an error here would make
    Twilio retry the whole webhook and re-relay the message."""
    settings = get_settings()
    if not is_configured():
        log.warning("twilio credentials not configured; skipping relay to %s", to_e164)
        return None

    url = f"{_API}/Accounts/{settings.twilio_account_sid}/Messages.json"
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            resp = await client.post(
                url,
                auth=(settings.twilio_account_sid, settings.twilio_auth_token),
                data={"From": from_e164, "To": to_e164, "Body": body},
            )
        if resp.status_code >= 300:
            log.error("twilio relay failed %s: %s", resp.status_code, resp.text[:300])
            return None
        return resp.json().get("sid")
    except httpx.HTTPError as exc:
        log.error("twilio relay error to %s: %s", to_e164, exc)
        return None


class TwilioNotConfigured(Exception):
    """No Twilio credentials set, so provisioning is unavailable."""


class TwilioError(Exception):
    """Twilio rejected the request. Message is safe to show the user."""


def _creds() -> tuple[str, str]:
    s = get_settings()
    if not is_configured():
        raise TwilioNotConfigured(
            "Twilio is not connected. Set TWILIO_ACCOUNT_SID and TWILIO_AUTH_TOKEN "
            "in the server environment, then restart. Settings → Integrations shows "
            "the current status."
        )
    return s.twilio_account_sid, s.twilio_auth_token


async def search_available_numbers(
    *, area_code: str | None = None, contains: str | None = None, limit: int = 20
) -> list[dict]:
    """Local US numbers that can do both voice and SMS.

    Filtering on both capabilities up front avoids the trap of buying a
    voice-only number and discovering it silently drops texts.
    """
    sid, token = _creds()
    params: dict[str, str | int] = {
        "VoiceEnabled": "true",
        "SmsEnabled": "true",
        "PageSize": min(limit, 50),
    }
    if area_code:
        params["AreaCode"] = area_code
    if contains:
        params["Contains"] = contains

    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(
            f"{_API}/Accounts/{sid}/AvailablePhoneNumbers/US/Local.json",
            auth=(sid, token), params=params,
        )
    if resp.status_code >= 300:
        raise TwilioError(_message(resp))

    return [
        {
            "phone_e164": n["phone_number"],
            "friendly": n.get("friendly_name"),
            "locality": n.get("locality"),
            "region": n.get("region"),
        }
        for n in resp.json().get("available_phone_numbers", [])
    ]


async def buy_number(*, phone_e164: str, label: str) -> tuple[str, bool]:
    """Attach a number to this app and point its webhooks here in one call.

    A number can already be ours (trial freebie, bought outside this app) --
    Twilio rejects buying one you own, so this updates its webhooks in place
    instead. Returns (provider_number_id, already_owned): the caller needs to
    know which, so a failed DB insert only releases numbers it just bought.
    """
    sid, token = _creds()
    webhook_fields = {
        "FriendlyName": label[:64],
        "VoiceUrl": webhook_url("/webhooks/twilio/voice"),
        "VoiceMethod": "POST",
        "SmsUrl": webhook_url("/webhooks/twilio/sms"),
        "SmsMethod": "POST",
    }

    async with httpx.AsyncClient(timeout=20) as client:
        lookup = await client.get(
            f"{_API}/Accounts/{sid}/IncomingPhoneNumbers.json",
            auth=(sid, token),
            params={"PhoneNumber": phone_e164},
        )
        if lookup.status_code >= 300:
            raise TwilioError(_message(lookup))
        owned = lookup.json().get("incoming_phone_numbers", [])

        if owned:
            number_sid = owned[0]["sid"]
            resp = await client.post(
                f"{_API}/Accounts/{sid}/IncomingPhoneNumbers/{number_sid}.json",
                auth=(sid, token),
                data=webhook_fields,
            )
            already_owned = True
        else:
            resp = await client.post(
                f"{_API}/Accounts/{sid}/IncomingPhoneNumbers.json",
                auth=(sid, token),
                data={"PhoneNumber": phone_e164, **webhook_fields},
            )
            already_owned = False

    if resp.status_code >= 300:
        raise TwilioError(_message(resp))
    return resp.json()["sid"], already_owned


async def release_number(provider_number_id: str) -> None:
    """Give a number back to Twilio so it stops being billed."""
    sid, token = _creds()
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.delete(
            f"{_API}/Accounts/{sid}/IncomingPhoneNumbers/{provider_number_id}.json",
            auth=(sid, token),
        )
    if resp.status_code >= 300 and resp.status_code != 404:
        raise TwilioError(_message(resp))


def _message(resp: httpx.Response) -> str:
    """Twilio's own error text beats a bare status code for the user."""
    try:
        body = resp.json()
        return body.get("message") or f"Twilio returned {resp.status_code}"
    except ValueError:
        return f"Twilio returned {resp.status_code}"
