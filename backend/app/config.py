import os
from functools import lru_cache
from urllib.parse import quote, urlsplit, urlunsplit

from pydantic_settings import BaseSettings, SettingsConfigDict

_PLACEHOLDER_JWT_SECRET = "change-me-in-production"
_PLACEHOLDER_VALUES = {"change-me", _PLACEHOLDER_JWT_SECRET}   # .env.example ships "change-me"
_DEV_DB_PASSWORD = "resva_local_dev"   # committed in this file, so public


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # migrations only: table owners bypass row-level security
    database_url: str = f"postgresql://resva_app:{_DEV_DB_PASSWORD}@localhost:5432/resva_test"

    # unprivileged on purpose: an owner would bypass tenant isolation
    app_db_user: str = "resva_app"
    app_db_password: str = _DEV_DB_PASSWORD

    @property
    def app_database_url(self) -> str:
        parts = urlsplit(self.database_url)
        host = parts.hostname or "localhost"
        netloc = f"{self.app_db_user}:{quote(self.app_db_password, safe='')}@{host}"
        if parts.port:
            netloc += f":{parts.port}"
        return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))

    # Placeholder: tokens are trusted by claim alone, so anyone could forge one. See assert_jwt_secret_configured.
    jwt_secret: str = _PLACEHOLDER_JWT_SECRET
    # 0 = no expiry
    jwt_expire_minutes: int = 0

    # OAuth Client ID from Google Cloud Console: public by design, not a secret.
    google_client_id: str = ""

    # the one account that sees Settings -> Team
    owner_email: str = ""

    # Dev/test only: allow email+password login. Off in every deployed environment.
    allow_password_login: bool = False

    # Twilio signs webhooks with this token
    twilio_auth_token: str = ""
    # Only disable for local testing -- never in a deployed environment.
    verify_webhook_signatures: bool = True

    twilio_account_sid: str = ""

    # all-party-consent states need this notice; keep it unless every campaign state is one-party
    recording_announcement: str = (
        "This call may be recorded for quality purposes."
    )

    # Service account that creates the export Sheets; separate from google_client_id, which only verifies sign-in.
    google_service_account_json: str = ""
    google_exports_folder_id: str = ""

    # unset keys: the Transcribe button names the missing one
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
    if _on_railway() and get_settings().app_db_password in {_DEV_DB_PASSWORD, *_PLACEHOLDER_VALUES}:
        raise RuntimeError(
            "Refusing to start: APP_DB_PASSWORD is unset or a placeholder, so the database role uses "
            "a public password. Set APP_DB_PASSWORD on Railway (openssl rand -hex 24)."
        )


def assert_webhook_signatures_enabled() -> None:
    """On Railway, refuse to run with signature checks off: every Twilio webhook would be accepted unverified."""
    if _on_railway() and not get_settings().verify_webhook_signatures:
        raise RuntimeError("Refusing to start: VERIFY_WEBHOOK_SIGNATURES is false on Railway. Set it to true.")


def _on_railway() -> bool:
    return bool(os.environ.get("RAILWAY_ENVIRONMENT"))


def assert_owner_email_configured() -> None:
    """Refuse to start without OWNER_EMAIL: nobody could sign in first or reach Team and Integrations."""
    if not get_settings().owner_email:
        raise RuntimeError("Refusing to start: OWNER_EMAIL is unset. Set it to the Google account that owns this workspace.")


def assert_jwt_secret_configured() -> None:
    """Refuse to start if JWT_SECRET was never overridden -- otherwise this fails silently."""
    if get_settings().jwt_secret in _PLACEHOLDER_VALUES:
        raise RuntimeError(
            "Refusing to start: JWT_SECRET is unset, so tokens would be signed "
            "with the placeholder value committed in app/config.py. Set a real "
            "JWT_SECRET in the environment (openssl rand -hex 32) before deploying."
        )
