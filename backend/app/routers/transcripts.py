"""Per-call transcripts, started by a button (it costs money). Text is private: returned only by the GET, never cached or logged."""

from uuid import UUID

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Response, status

from app.db import tenant_tx
from app.services import transcription
from app.services.auth_dep import CurrentUser, current_user, require_admin
from app.services.responses import ok
from app.services.route_paths import RECORDINGS_PREFIX

router = APIRouter(prefix=RECORDINGS_PREFIX, tags=["transcripts"])


@router.post("/{contact_id}/transcribe")
async def transcribe(
    contact_id: UUID, background: BackgroundTasks, user: CurrentUser = Depends(require_admin)
):
    try:
        await transcription.start_transcript(background, user.tenant_id, contact_id)
    except transcription.MissingKey as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, f"Transcription is not set up: add {exc} to the server settings") from None
    except transcription.NoRecording:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Recording not found") from None
    return ok(dict(await transcription.job_row(user.tenant_id, contact_id)))


@router.get("/{contact_id}/transcript")
async def get_transcript(
    contact_id: UUID, response: Response, user: CurrentUser = Depends(current_user)
):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            f"SELECT {transcription.JOB_COLUMNS}, transcript, words FROM call_transcripts WHERE contact_id = $1",
            contact_id,
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No transcript for this call")
    response.headers["Cache-Control"] = "private, no-store"
    return ok(dict(row))
