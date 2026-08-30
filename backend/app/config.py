from functools import lru_cache
from urllib.parse import quote

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # The URL Railway (or your Postgres plugin) provides. This is the OWNER
    # role: it runs migrations and nothing else, because table owners bypass
    # row-level security.
    database_url: str = "postgresql://resva_app:resva_local_dev@localhost:5432/resva_test"

    # The unprivileged role the app actually serves requests as. Owners bypass
    # RLS, so connecting as one would silently disable tenant isolation.
    app_db_user: str = "resva_app"
    app_db_password: str = "resva_local_dev"

    @property
    def app_database_url(self) -> str:
        """database_url with the credentials swapped for the app role."""
        from urllib.parse import urlsplit, urlunsplit

        parts = urlsplit(self.database_url)
        host = parts.hostname or "localhost"
        netloc = f"{self.app_db_user}:{quote(self.app_db_password, safe='')}@{host}"
        if parts.port:
            netloc += f":{parts.port}"
        return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))

    # Placeholder only -- every login token is trusted by claim alone with no
    # per-request DB re-check (see auth_dep.current_user), so signing with this
    # checked-in value would let anyone forge an owner token. assert_jwt_secret_configured()
    # refuses to start the app if this was never overridden.
    jwt_secret: str = "change-me-in-production"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 60 * 12

    # Sign-in is Google only. This is the OAuth Client ID from Google Cloud
    # Console -- public by design, it identifies the app, not a secret.
    google_client_id: str = ""

    # The one account allowed to see and use Settings -> Team (add/remove
    # users). Every other signed-in user -- including other admins -- never
    # sees that tab, client or server side.
    owner_email: str = "mohamedibrahimpayonner@gmail.com"

    # Dev/test escape hatch: allow the old email+password login. Defaults off,
    # matching every deployed environment; local dev turns it on explicitly
    # via .env when there's no Google credentials configured.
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

    public_base_url: str = "http://localhost:8000"
    cors_origins: str = "http://localhost:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


@lru_cache
def get_settings() -> Settings:
    return Settings()


_PLACEHOLDER_JWT_SECRET = "change-me-in-production"


def assert_jwt_secret_configured() -> None:
    """Refuse to start if JWT_SECRET was never overridden.

    Same reasoning as db.assert_isolation_enforced(): a missing env var here
    fails *silently* otherwise -- the app boots fine and signs tokens with a
    secret anyone can read in this file on GitHub.
    """
    if get_settings().jwt_secret == _PLACEHOLDER_JWT_SECRET:
        raise RuntimeError(
            "Refusing to start: JWT_SECRET is unset, so tokens would be signed "
            "with the placeholder value committed in app/config.py. Set a real "
            "JWT_SECRET in the environment (openssl rand -hex 32) before deploying."
        )
