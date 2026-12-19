"""Settings the owner changes in the app. Saved values (encrypted in platform_config) replace the server environment's
on the live Settings object, so the rest of the code keeps reading get_settings() as before.
Applied per process: with several server workers, the others pick a change up on restart."""

import base64
import hashlib

import httpx
from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings
from app.db import unscoped_tx

ASSEMBLYAI = "assemblyai_api_key"
TWILIO_SID = "twilio_account_sid"
TWILIO_TOKEN = "twilio_auth_token"
PUBLIC_URL = "public_base_url"
ANNOUNCEMENT = "recording_announcement"

_env_values: dict[str, str] = {}   # what the server environment had, so Clear can go back to it
_owner_set: set[str] = set()


def _fernet() -> Fernet:
    # Derived from the JWT secret, so rotating that secret makes saved values unreadable: set them again.
    return Fernet(base64.urlsafe_b64encode(hashlib.sha256(get_settings().jwt_secret.encode()).digest()))


def _apply(name: str, value: str) -> None:
    settings = get_settings()
    _env_values.setdefault(name, getattr(settings, name))
    setattr(settings, name, value)
    _owner_set.add(name)


async def load_overrides() -> None:
    """At startup: put every saved value onto the live settings."""
    async with unscoped_tx() as conn:
        rows = await conn.fetch("SELECT name, value FROM platform_config")
    for row in rows:
        try:
            _apply(row["name"], _fernet().decrypt(row["value"].encode()).decode())
        except InvalidToken:
            pass   # saved under another JWT secret: the server's value stays in use


async def save(name: str, value: str) -> None:
    async with unscoped_tx() as conn:
        await conn.execute(
            """INSERT INTO platform_config (name, value) VALUES ($1, $2)
               ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, updated_at = now()""",
            name, _fernet().encrypt(value.encode()).decode(),
        )
    _apply(name, value)


async def clear(*names: str) -> None:
    """Back to the server environment's value."""
    async with unscoped_tx() as conn:
        await conn.execute("DELETE FROM platform_config WHERE name = ANY($1::text[])", list(names))
    for name in names:
        if name in _owner_set:
            setattr(get_settings(), name, _env_values[name])
            _owner_set.discard(name)


def source(name: str) -> str | None:
    """"owner" if set in the app, "server" if only the environment has it, None if neither."""
    if name in _owner_set:
        return "owner"
    return "server" if getattr(get_settings(), name) else None


def mask(value: str) -> str | None:
    return f"…{value[-4:]}" if len(value) > 8 else None


async def assemblyai_key_works(key: str) -> bool:
    """AssemblyAI answers 401 for a key it does not know. Anything else (even an outage) is not blamed on the key."""
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get("https://api.assemblyai.com/v2/transcript?limit=1", headers={"authorization": key})
    return resp.status_code != 401


async def twilio_credentials_work(sid: str, token: str) -> bool:
    """Twilio answers 401 or 404 for an account it does not accept; an outage is not blamed on the credentials."""
    async with httpx.AsyncClient(timeout=15) as client:
        resp = await client.get(f"https://api.twilio.com/2010-04-01/Accounts/{sid}.json", auth=(sid, token))
    return resp.status_code not in (401, 403, 404)
