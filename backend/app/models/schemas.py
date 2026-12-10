import re
from datetime import date
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StringConstraints
from pydantic_core import PydanticCustomError

from app.services.phone import to_e164


def _is_dialable(raw: str, normalized: str) -> bool:
    """to_e164 guesses so inbound webhooks never fail; a number a person types in
    must be real, or every call to it rings a dead line with no error.
    No "+": must be a US number (10 digits, or 11 with a leading 1).
    With "+": 8-15 digits, and +1 means exactly 11."""
    digits = normalized[1:]
    if raw.strip().startswith("+"):
        return 8 <= len(digits) <= 15 and (not digits.startswith("1") or len(digits) == 11)
    return len(digits) == 11 and digits.startswith("1")


def _as_e164(raw: str) -> str:
    normalized = to_e164(raw)
    if normalized is None or not _is_dialable(raw, normalized):
        raise PydanticCustomError(
            "invalid_phone",
            "Invalid phone number. Use 10 digits, or start with + for another country.",
        )
    return normalized


E164 = Annotated[
    str, StringConstraints(min_length=8, max_length=20), AfterValidator(_as_e164)
]


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class InviteUserRequest(BaseModel):
    email: EmailStr
    # No password: they sign in with Google, matched by email. Set only for dev when allow_password_login is on.
    password: str | None = Field(default=None, min_length=8)
    full_name: str | None = None
    role: str = Field(default="member", pattern="^(owner|admin|member)$")


class GoogleLoginRequest(BaseModel):
    credential: str  # the ID token JWT from Google Identity Services


class CampaignCreate(BaseModel):
    name: str = Field(min_length=1, max_length=200)
    list_name: str | None = None
    mailed_at: date | None = None
    mailed_count: int = Field(default=0, ge=0)
    notes: str | None = None


class CampaignUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=200)
    list_name: str | None = None
    mailed_at: date | None = None
    mailed_count: int | None = Field(default=None, ge=0)
    notes: str | None = None


class LeadStatusUpdate(BaseModel):
    status: str = Field(min_length=1, max_length=40)
    note: str | None = None


class NoteCreate(BaseModel):
    body: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]


class PurchaseNumberRequest(BaseModel):
    campaign_id: UUID
    phone_e164: E164
    destination_e164: E164
    name: str | None = Field(default=None, max_length=120)
    whisper_message: str | None = Field(default=None, max_length=300)
    record_calls: bool = True
    forward_sms: bool = True


class NumberUpdate(BaseModel):
    # Releasing is DELETE /numbers/{id}; a PATCH must not switch a number off while Twilio keeps billing it.
    model_config = ConfigDict(extra="forbid")

    name: str | None = Field(default=None, max_length=120)
    # Not Optional: omitting it is fine, but explicit null must still 422, not clear it.
    destination_e164: E164 = None  # type: ignore[assignment]
    whisper_message: str | None = Field(default=None, max_length=300)
    record_calls: bool | None = None
    forward_sms: bool | None = None
    campaign_id: UUID | None = None


class BulkDeleteRequest(BaseModel):
    ids: list[UUID] = Field(min_length=1, max_length=500)


STATUS_COLORS = (
    "#2563eb", "#0f9d58", "#d97706", "#dc2626",
    "#7c3aed", "#0891b2", "#db2777", "#64748b",
)


class LeadStatusCreate(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    color: str = Field(pattern="^(" + "|".join(re.escape(c) for c in STATUS_COLORS) + ")$")
    # Tells the AI when to pick this status. Optional: without it the AI only has the name.
    description: str | None = Field(default=None, max_length=200)


class StatusDescriptionUpdate(BaseModel):
    """Sets a custom status's description. Omitted or empty clears it."""
    description: str | None = Field(default=None, max_length=200)


class TimezoneUpdate(BaseModel):
    timezone: str = Field(min_length=1, max_length=64)
