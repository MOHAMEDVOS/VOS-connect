"""Per-call transcripts. Started by a button (it costs money), run in the
background, saved once. Transcript text is private customer speech: tenant-scoped,
never logged, never in a URL, never cached, and only returned by the GET below --
list endpoints carry the summary and intent but not the text."""

import json
from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status

from app.db import tenant_tx
from app.services import transcription
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok

router = APIRouter(prefix="/api/recordings", tags=["transcripts"])

_STATUS = "SELECT status, summary, intent, error FROM call_transcripts WHERE contact_id = $1"


@router.post("/{contact_id}/transcribe")
async def transcribe(
    contact_id: UUID, background: BackgroundTasks, user: CurrentUser = Depends(require_admin)
):
    if missing := transcription.missing_key():
        raise HTTPException(status.HTTP_409_CONFLICT, f"Transcription is not set up: add {missing} to the server settings")
    async with tenant_tx(user.tenant_id) as conn:
        url = await conn.fetchval(
            "SELECT recording_url FROM contacts WHERE id = $1 AND kind = 'call'", contact_id
        )
        if not url:
            raise HTTPException(status.HTTP_404_NOT_FOUND, "Recording not found")
        started = await transcription.claim_job(conn, user.tenant_id, contact_id)
        row = started or await conn.fetchrow(_STATUS, contact_id)
    if started:
        background.add_task(transcription.run_transcription, user.tenant_id, contact_id, url)
    return ok(dict(row))


@router.get("/{contact_id}/transcript")
async def get_transcript(
    contact_id: UUID, response: Response, user: CurrentUser = Depends(current_user)
):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            "SELECT status, summary, intent, error, transcript, words FROM call_transcripts WHERE contact_id = $1",
            contact_id,
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No transcript for this call")
    data = dict(row)
    if isinstance(data["words"], str):   # asyncpg hands jsonb back as text
        data["words"] = json.loads(data["words"])
    response.headers["Cache-Control"] = "private, no-store"
    return ok(data)
