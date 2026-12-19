"""Call audio kept in our own database: downloaded from Twilio once, then served from here."""

import logging
from uuid import UUID

import httpx

from app.db import tenant_tx
from app.services import twilio_client

log = logging.getLogger(__name__)


class RecordingUnavailable(Exception):
    """Twilio could not be reached for this recording."""


async def recording_url(conn, contact_id: UUID) -> str | None:
    """The carrier URL of a call's recording, or None when the call has none."""
    return await conn.fetchval("SELECT recording_url FROM contacts WHERE id = $1 AND kind = 'call'", contact_id)


async def load_audio(tenant_id: UUID, contact_id: UUID, recording_url: str) -> bytes | None:
    """The stored copy, or fetched from Twilio once and kept. None when Twilio refuses; RecordingUnavailable when unreachable."""
    async with tenant_tx(tenant_id) as conn:
        audio = await conn.fetchval("SELECT audio FROM call_audio WHERE contact_id = $1", contact_id)
    if audio is not None:
        return audio
    try:
        resp = await twilio_client.fetch_recording(recording_url)
    except httpx.HTTPError as exc:
        raise RecordingUnavailable(type(exc).__name__) from exc
    if resp.status_code >= 300:
        return None
    async with tenant_tx(tenant_id) as conn:
        await conn.execute(
            "INSERT INTO call_audio (contact_id, tenant_id, audio) VALUES ($1, $2, $3) "
            "ON CONFLICT (contact_id) DO NOTHING",
            contact_id, tenant_id, resp.content,
        )
    return resp.content


async def save_when_ready(tenant_id: UUID, contact_id: UUID, recording_url: str) -> None:
    """Background job from the recording webhook. A failure only means the first play fetches it instead."""
    try:
        await load_audio(tenant_id, contact_id, recording_url)
    except Exception as exc:
        log.warning("could not store recording for contact %s: %s", contact_id, type(exc).__name__)
