from datetime import date, datetime
from uuid import UUID

from pydantic import BaseModel, EmailStr, Field


# ----------------------------------------------------------------- auth
class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1)


class InviteUserRequest(BaseModel):
    email: EmailStr
    # No password by default -- they sign in with Google, which links to this
    # row on first login by matching email. Only set if allow_password_login is
    # on, for local/dev accounts.
    password: str | None = Field(default=None, min_length=8)
    full_name: str | None = None
    role: str = Field(default="member", pattern="^(owner|admin|member)$")


class GoogleLoginRequest(BaseModel):
    credential: str  # the ID token JWT from Google Identity Services


class UserOut(BaseModel):
    id: UUID
    tenant_id: UUID
    email: str
    full_name: str | None
    role: str


# ------------------------------------------------------------ campaigns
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


# ------------------------------------------------------ tracking numbers
class TrackingNumberCreate(BaseModel):
    phone_e164: str = Field(min_length=8, max_length=20)
    destination_e164: str = Field(min_length=8, max_length=20)
    campaign_id: UUID | None = None
    provider: str = Field(default="twilio", pattern="^(twilio|telnyx)$")
    provider_number_id: str | None = None


# ---------------------------------------------------------------- leads
class LeadStatusUpdate(BaseModel):
    status: str = Field(pattern="^(new|qualified|lost)$")
    note: str | None = None


class LeadOut(BaseModel):
    id: UUID
    campaign_id: UUID
    phone_e164: str
    first_contact_at: datetime
    last_contact_at: datetime
    status: str
    status_note: str | None
    contact_count: int = 0


class PurchaseNumberRequest(BaseModel):
    campaign_id: UUID
    phone_e164: str = Field(min_length=8, max_length=20)
    destination_e164: str = Field(min_length=8, max_length=20)
    name: str | None = Field(default=None, max_length=120)
    whisper_message: str | None = Field(default=None, max_length=300)
    record_calls: bool = True
    forward_sms: bool = True


class NumberUpdate(BaseModel):
    name: str | None = Field(default=None, max_length=120)
    destination_e164: str | None = Field(default=None, min_length=8, max_length=20)
    whisper_message: str | None = Field(default=None, max_length=300)
    record_calls: bool | None = None
    forward_sms: bool | None = None
    is_active: bool | None = None
    campaign_id: UUID | None = None


class BulkDeleteRequest(BaseModel):
    ids: list[UUID] = Field(min_length=1, max_length=500)
