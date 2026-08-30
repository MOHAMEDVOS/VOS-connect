from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, status
from google.auth.transport import requests as google_requests
from google.oauth2 import id_token as google_id_token

from app.config import get_settings
from app.db import tenant_tx, unscoped_tx
from app.models.schemas import GoogleLoginRequest, InviteUserRequest, LoginRequest
from app.services.auth_dep import CurrentUser, current_user, require_owner
from app.services.responses import ok
from app.services.security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])

_google_request = google_requests.Request()


@router.post("/google")
async def google_login(payload: GoogleLoginRequest):
    """Sign-in with Google is the only way in. Three cases on a verified token:

    1. Someone already invited this email (or it's already linked) -> sign in.
    2. Nobody exists yet and this is the owner's own email -> bootstrap a new
       tenant for them. This is what makes the very first sign-in work with an
       empty database.
    3. Anyone else with no invitation -> rejected. Google proves who they are,
       not that they are allowed in; that still requires an invite from you.
    """
    settings = get_settings()
    if not settings.google_client_id:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "Google sign-in is not configured. Set GOOGLE_CLIENT_ID on the server.",
        )

    try:
        claims = google_id_token.verify_oauth2_token(
            payload.credential, _google_request, settings.google_client_id
        )
    except ValueError as exc:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid Google token") from exc

    if not claims.get("email_verified", False):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Google email is not verified")

    email = claims["email"]
    google_sub = claims["sub"]
    is_owner_email = email.lower() == settings.owner_email.lower()

    async with unscoped_tx() as conn:
        row = await conn.fetchrow(
            "SELECT * FROM lookup_user_by_google($1, $2)", email, google_sub
        )

        if row is None:
            if not is_owner_email:
                raise HTTPException(
                    status.HTTP_403_FORBIDDEN,
                    "This Google account has not been added. Ask the account owner to invite you.",
                )
            # First-ever sign-in for the owner: create their tenant and account
            # in one go. tenants is read-only for this role otherwise (migration
            # 002), so this goes through the one function allowed to write it.
            row = await conn.fetchrow(
                "SELECT * FROM bootstrap_owner_tenant($1, $2, $3, $4, $5, $6)",
                claims.get("name") or email.split("@")[0],
                email.split("@")[0].lower().replace(".", "-")[:60],
                email, claims.get("name"), google_sub, claims.get("picture"),
            )
            await conn.execute("SELECT set_config('app.tenant_id', $1, true)", str(row["tenant_id"]))
        else:
            if not row["is_active"]:
                raise HTTPException(status.HTTP_403_FORBIDDEN, "Account is disabled")
            await conn.execute("SELECT set_config('app.tenant_id', $1, true)", str(row["tenant_id"]))
            await conn.execute(
                "SELECT link_google_account($1, $2, $3)",
                row["id"], google_sub, claims.get("picture"),
            )

    token = create_access_token(row["id"], row["tenant_id"], row["role"], email)
    return ok({
        "token": token,
        "user": {
            "id": str(row["id"]),
            "tenant_id": str(row["tenant_id"]),
            "email": row["email"],
            "full_name": row["full_name"],
            "role": row["role"],
            "is_owner": email.lower() == settings.owner_email.lower(),
            "avatar_url": row["avatar_url"],
        },
    })


@router.post("/login")
async def login(payload: LoginRequest):
    """Email+password fallback, dev/test only -- disabled in any deployed
    environment via ALLOW_PASSWORD_LOGIN=false."""
    if not get_settings().allow_password_login:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")

    async with unscoped_tx() as conn:
        row = await conn.fetchrow("SELECT * FROM lookup_user_for_login($1)", payload.email)

    if row is None or not row["password_hash"] or not verify_password(
        payload.password, row["password_hash"]
    ):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid email or password")
    if not row["is_active"]:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "Account is disabled")

    token = create_access_token(row["id"], row["tenant_id"], row["role"], row["email"])
    return ok({
        "token": token,
        "user": {
            "id": str(row["id"]),
            "tenant_id": str(row["tenant_id"]),
            "email": row["email"],
            "full_name": row["full_name"],
            "role": row["role"],
            "is_owner": row["email"].lower() == get_settings().owner_email.lower(),
            # Password sign-in is dev/test only and never carries a Google picture.
            "avatar_url": None,
        },
    })


@router.get("/me")
async def me(user: CurrentUser = Depends(current_user)):
    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            "SELECT id, tenant_id, email::text AS email, full_name, role, avatar_url"
            " FROM users WHERE id = $1",
            user.id,
        )
    if row is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User no longer exists")
    is_owner = row["email"].lower() == get_settings().owner_email.lower()
    return ok(
        dict(row)
        | {"id": str(row["id"]), "tenant_id": str(row["tenant_id"]), "is_owner": is_owner}
    )


# ---------------------------------------------------------------- team
# Everything below is gated by require_owner, not require_admin: only the one
# account named by OWNER_EMAIL can see who's on the team or change it. Every
# other signed-in user gets a 404 here, and the frontend never renders the tab
# for them in the first place.

@router.post("/users")
async def invite_user(payload: InviteUserRequest, user: CurrentUser = Depends(require_owner)):
    """Add a user to the owner's tenant. They sign in with Google using this
    exact email -- no password is set unless the dev fallback is enabled."""
    settings = get_settings()
    pw_hash = None
    if payload.password:
        if not settings.allow_password_login:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                "Password sign-in is disabled; invite by email only.",
            )
        pw_hash = hash_password(payload.password)

    async with tenant_tx(user.tenant_id) as conn:
        existing = await conn.fetchrow(
            "SELECT id, is_active FROM users WHERE email = $1::citext", payload.email
        )
        if existing and existing["is_active"]:
            raise HTTPException(status.HTTP_409_CONFLICT, "Email already registered")
        if existing:
            # Re-inviting someone previously removed reactivates their original
            # row instead of being blocked forever -- their history (past status
            # changes, contacts they touched) stays attributed to one real account.
            row = await conn.fetchrow(
                """
                UPDATE users
                   SET is_active = true, role = $2, full_name = $3, password_hash = $4
                 WHERE id = $1
                 RETURNING id, tenant_id, email::text AS email, full_name, role
                """,
                existing["id"], payload.role, payload.full_name, pw_hash,
            )
        else:
            row = await conn.fetchrow(
                """
                INSERT INTO users (tenant_id, email, password_hash, full_name, role)
                VALUES ($1, $2::citext, $3, $4, $5)
                RETURNING id, tenant_id, email::text AS email, full_name, role
                """,
                user.tenant_id, payload.email, pw_hash, payload.full_name, payload.role,
            )
    return ok(dict(row) | {"id": str(row["id"]), "tenant_id": str(row["tenant_id"])})


@router.get("/users")
async def list_users(user: CurrentUser = Depends(require_owner)):
    async with tenant_tx(user.tenant_id) as conn:
        rows = await conn.fetch(
            """
            SELECT id, email::text AS email, full_name, role, is_active, created_at
            FROM users WHERE is_active ORDER BY created_at
            """
        )
    return ok([dict(r) | {"id": str(r["id"])} for r in rows])


@router.delete("/users/{user_id}")
async def remove_user(user_id: UUID, user: CurrentUser = Depends(require_owner)):
    """Deactivates rather than deletes -- their past status changes stay
    attributed to a real account in the audit trail."""
    if user_id == user.id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot remove your own account")

    async with tenant_tx(user.tenant_id) as conn:
        row = await conn.fetchrow(
            "UPDATE users SET is_active = false WHERE id = $1 RETURNING id", user_id
        )
    if row is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "User not found")
    return ok({"id": str(user_id), "is_active": False})
