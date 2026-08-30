from dataclasses import dataclass
from uuid import UUID

import jwt
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.services.security import decode_access_token

_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class CurrentUser:
    id: UUID
    tenant_id: UUID
    role: str
    email: str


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

    return CurrentUser(
        id=UUID(payload["sub"]),
        tenant_id=UUID(payload["tenant"]),
        role=payload.get("role", "member"),
        email=payload.get("email", ""),
    )


async def require_admin(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    if user.role not in ("owner", "admin"):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Admin role required")
    return user


async def require_owner(user: CurrentUser = Depends(current_user)) -> CurrentUser:
    """Gate for Settings -> Team. Not a role -- one specific email, checked
    against the server's own config so it cannot be changed by editing a
    database row or forging a JWT with a different role.
    """
    from app.config import get_settings

    if user.email.lower() != get_settings().owner_email.lower():
        # 404, not 403 -- a non-owner should not learn that a team-management
        # feature exists at all.
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    return user
