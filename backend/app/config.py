import os
from functools import lru_cache
from urllib.parse import quote, urlsplit, urlunsplit

from pydantic_settings import BaseSettings, SettingsConfigDict

_PLACEHOLDER_JWT_SECRET = "change-me-in-production"
_DEV_DB_PASSWORD = "resva_local_dev"   # committed in this file, so public


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # The OWNER role: runs migrations only, because table owners bypass row-level security.
    database_url: str = "postgresql://resva_app:resva_local_dev@localhost:5432/resva_test"

    # The unprivileged role the app serves requests as; an owner would silently disable tenant isolation.
    app_db_user: str = "resva_app"
    app_db_password: str = "resva_local_dev"

    @property
    def app_database_url(self) -> str:
        """database_url with the credentials swapped for the app role."""
        parts = urlsplit(self.database_url)
        host = parts.hostname or "localhost"
        netloc = f"{self.app_db_user}:{quote(self.app_db_password, safe='')}@{host}"
        if parts.port:
            netloc += f":{parts.port}"
        return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))

    # Placeholder: tokens are trusted by claim alone, so anyone could forge one. See assert_jwt_secret_configured.
    jwt_secret: str = _PLACEHOLDER_JWT_SECRET
    jwt_algorithm: str = "HS256"
    # 0 = logins never expire. Safe only because current_user re-checks the users table on
    # every request, so removing someone from the team still cuts them off at once.
    jwt_expire_minutes: int = 0

    # OAuth Client ID from Google Cloud Console: public by design, not a secret.
    google_client_id: str = ""

    # The one account that sees Settings -> Team; every other user, admins included, never does.
    owner_email: str = ""

    # Dev/test only: allow email+password login. Off in every deployed environment.
    allow_password_login: bool = False

    # Twilio signs every webhook with the account auth token.
    twilio_auth_token: str = ""
    # Only disable for local testing -- never in a deployed environment.
    verify_webhook_signatures: bool = True

    twilio_account_sid: str = ""

    # Several states require all-party consent before recording. Leave this set
    # unless you have confirmed every state you campaign in is one-party.
    recording_announcement: str = (
        "This call may be recorded for quality purposes."
    )

    # Service account that creates the export Sheets; separate from google_client_id, which only verifies sign-in.
    google_service_account_json: str = ""
    google_exports_folder_id: str = ""

    # Call transcripts: AssemblyAI transcribes, Groq summarises. Unset = the Transcribe button names the missing key.
    assemblyai_api_key: str = ""
    groq_api_key: str = ""

    public_base_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


def assert_app_db_password_set() -> None:
    """On Railway, refuse the public dev password: anyone who reads this repo could log in with it."""
    if os.environ.get("RAILWAY_ENVIRONMENT") and get_settings().app_db_password == _DEV_DB_PASSWORD:
        raise RuntimeError(
            "Refusing to start: APP_DB_PASSWORD is unset, so the database role uses the "
            "public dev password. Set APP_DB_PASSWORD on Railway (openssl rand -hex 24)."
        )


def assert_owner_email_configured() -> None:
    """Refuse to start without OWNER_EMAIL: nobody could sign in first or reach Team and Integrations."""
    if not get_settings().owner_email:
        raise RuntimeError("Refusing to start: OWNER_EMAIL is unset. Set it to the Google account that owns this workspace.")


def assert_jwt_secret_configured() -> None:
    """Refuse to start if JWT_SECRET was never overridden -- otherwise this fails silently."""
    if get_settings().jwt_secret == _PLACEHOLDER_JWT_SECRET:
        raise RuntimeError(
            "Refusing to start: JWT_SECRET is unset, so tokens would be signed "
            "with the placeholder value committed in app/config.py. Set a real "
            "JWT_SECRET in the environment (openssl rand -hex 32) before deploying."
        )
