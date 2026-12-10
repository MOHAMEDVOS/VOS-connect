"""Call audio kept in our own database: downloaded from Twilio once, then served from here."""

import logging
from uuid import UUID

from app.db import tenant_tx
from app.services import twilio_client

log = logging.getLogger(__name__)


async def load_audio(tenant_id: UUID, contact_id: UUID, recording_url: str) -> bytes | None:
    """The stored copy if we have one; otherwise fetch from Twilio and keep it.
    None when Twilio refuses. Network errors propagate to the caller."""
    async with tenant_tx(tenant_id) as conn:
        audio = await conn.fetchval("SELECT audio FROM call_audio WHERE contact_id = $1", contact_id)
    if audio is not None:
        return audio
    resp = await twilio_client.fetch_recording(recording_url)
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
