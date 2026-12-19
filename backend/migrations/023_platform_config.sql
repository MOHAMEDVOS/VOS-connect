-- Settings the platform owner changes from the app instead of the server environment.
-- Platform-wide (shared by every client), so no tenant_id and no row-level policy;
-- only the owner-gated integrations router writes it. Values are stored encrypted.
CREATE TABLE IF NOT EXISTS platform_config (
    name       text PRIMARY KEY CHECK (name IN (
        'assemblyai_api_key', 'twilio_account_sid', 'twilio_auth_token', 'public_base_url', 'recording_announcement'
    )),
    value      text NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);
