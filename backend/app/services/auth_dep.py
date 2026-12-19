from dataclasses import dataclass
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import get_settings
from app.db import tenant_tx
from app.services.security import decode_access_token


def is_owner_email(email: str) -> bool:
    """The OWNER_EMAIL account, checked against config so no database row or token can grant it."""
    return email.lower() == get_settings().owner_email.lower()


_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    tenant_id: UUID
    role: str
    email: str


def is_admin(user: CurrentUser) -> bool:
    return user.role in ("owner", "admin")


async def current_user(
    creds: HTTPAuthorizationCredentials | None = Depends(_bearer),
) -> CurrentUser:
    if creds is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    try:
        payload = decode_access_token(creds.credentials)
    except jwt.ExpiredSignatureError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Token expired") from None
    except jwt.PyJWTError:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid token") from None

    user_id, tenant_id = UUID(payload["sub"]), UUID(payload["tenant"])
    # read per request, not from the token, so removals and role changes apply at once
    async with tenant_tx(tenant_id) as conn:
        row = await conn.fetchrow(
            "SELECT role, email::text AS email FROM users WHERE id = $1 AND is_active", user_id
        )
    if row is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Your account is no longer active")
    return CurrentUser(id=user_id, tenant_id=tenant_id, role=row["role"], email=row["email"])


async def require_admin(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    if not is_admin(user):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin role required")
    return user


async def require_owner(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    """Gate for Settings -> Team: the one owner account, not a role."""
    if not is_owner_email(user.email):
        # 404, not 403: non-owners must not learn the feature exists
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return user
