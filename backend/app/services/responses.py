from typing import Any
from uuid import UUID


def ok(data: Any = None) -> dict:
    return {"success": True, "data": data}


def audio_url(contact_id: UUID) -> str:
    """What the browser plays: our authenticated proxy, never the carrier's URL."""
    return f"/api/recordings/{contact_id}/audio"


def deleted_and_skipped(requested: list[UUID], deleted_rows) -> dict:
    """Common bulk-delete shape: which requested ids were removed, and which
    weren't (wrong tenant, already gone, didn't qualify)."""
    deleted = {r["id"] for r in deleted_rows}
    return {"deleted": list(deleted), "skipped": [i for i in requested if i not in deleted]}
