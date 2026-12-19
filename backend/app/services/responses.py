from typing import Any
from uuid import UUID

from app.services.route_paths import RECORDING_AUDIO_ROUTE, RECORDINGS_PREFIX


def ok(data: Any = None) -> dict:
    return {"success": True, "data": data}


def fail(error: str) -> dict:
    return {"success": False, "error": error}


def with_audio_url(row: dict) -> dict:
    """Swaps the carrier's recording_url for audio_url (our proxy); the carrier URL never leaves the server."""
    url = row.pop("recording_url")
    return row | ({"audio_url": RECORDINGS_PREFIX + RECORDING_AUDIO_ROUTE.format(contact_id=row["id"])} if url else {})


def deleted_and_skipped(requested: list[UUID], deleted_rows) -> dict:
    """Which requested ids were deleted, and which were skipped (wrong tenant, gone, or not eligible)."""
    deleted = {r["id"] for r in deleted_rows}
    return {"deleted": list(deleted), "skipped": [i for i in requested if i not in deleted]}
