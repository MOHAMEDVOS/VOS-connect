from datetime import date
from typing import Annotated
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, EmailStr, Field, StringConstraints
from pydantic_core import PydanticCustomError

from app.models.statuses import STATUS_COLOR_PATTERN
from app.services.phone import to_e164


def _is_dialable(raw: str, normalized: str) -> bool:
    """A typed number must be real, or calls to it ring dead. No "+": US number (10 digits, or 11 starting with 1); with "+": 8-15 digits, +1 means 11."""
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
    # no password: Google sign-in matches by email (dev fallback only)
    password: str | None = Field(default=None, min_length=8)
    full_name: str | None = None
    role: str = Field(default="member", pattern="^(owner|admin|member)$")


class GoogleLoginRequest(BaseModel):
    credential: str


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


class LeadStatusCreate(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    color: str = Field(pattern=STATUS_COLOR_PATTERN)
    # tells the AI when to pick this status
    description: str | None = Field(default=None, max_length=200)


class StatusDescriptionUpdate(BaseModel):
    """Sets a custom status's description. Omitted or empty clears it."""
    description: str | None = Field(default=None, max_length=200)


class BuiltinStatusUpdate(BaseModel):
    label: str = Field(min_length=1, max_length=40)
    color: str = Field(pattern=STATUS_COLOR_PATTERN)
    description: str | None = Field(default=None, max_length=200)


class TimezoneUpdate(BaseModel):
    timezone: str = Field(min_length=1, max_length=64)
