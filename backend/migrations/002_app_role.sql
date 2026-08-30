-- The application connects as `resva_app`, which is NOT the table owner, so the
-- row-level policies from 001 genuinely apply to it. Each request opens a
-- transaction, does SET LOCAL app.tenant_id = '<uuid>', and every query is then
-- fenced to that tenant by the database itself.
--
-- Carrier webhooks are the one flow with no logged-in user: they arrive knowing
-- only a phone number. resolve_tracking_number() is SECURITY DEFINER (runs as
-- the owner, which RLS does not force) so it can map that number to a tenant.
-- That is the single, deliberate hole -- it returns routing metadata only, never
-- lead or contact rows.

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'resva_app') THEN
        CREATE ROLE resva_app LOGIN PASSWORD 'resva_local_dev';
    END IF;
END $$;

GRANT USAGE ON SCHEMA public TO resva_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO resva_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO resva_app;

-- tenants has no tenant_id of its own; keep it read-only for the app role.
REVOKE INSERT, UPDATE, DELETE ON tenants FROM resva_app;

CREATE OR REPLACE FUNCTION resolve_tracking_number(p_phone_e164 text)
RETURNS TABLE (
    tracking_number_id uuid,
    tenant_id          uuid,
    campaign_id        uuid,
    destination_e164   text,
    provider           text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id, tenant_id, campaign_id, destination_e164, provider
    FROM tracking_numbers
    WHERE phone_e164 = p_phone_e164
      AND is_active
    LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION resolve_tracking_number(text) TO resva_app;

-- Login has the same chicken-and-egg problem as webhooks: we know an email but
-- not yet a tenant, and RLS hides users until a scope is set. This returns only
-- what authentication needs, for one email at a time.
CREATE OR REPLACE FUNCTION lookup_user_for_login(p_email text)
RETURNS TABLE (
    id            uuid,
    tenant_id     uuid,
    email         text,
    password_hash text,
    full_name     text,
    role          text,
    is_active     boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id, tenant_id, email::text, password_hash, full_name, role, is_active
    FROM users
    WHERE email = p_email::citext
    LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION lookup_user_for_login(text) TO resva_app;

-- Recording callbacks carry only the carrier's call id -- no phone numbers, so
-- nothing to derive a tenant from before RLS would hide the row. This updates
-- exactly one call by its opaque provider id and returns nothing else.
CREATE OR REPLACE FUNCTION attach_call_recording(
    p_provider          text,
    p_provider_event_id text,
    p_recording_url     text,
    p_duration_seconds  integer
)
RETURNS uuid
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
    UPDATE contacts SET
        recording_url    = p_recording_url,
        duration_seconds = COALESCE(p_duration_seconds, duration_seconds)
    WHERE provider = p_provider
      AND provider_event_id = p_provider_event_id
    RETURNING id;
$$;

GRANT EXECUTE ON FUNCTION attach_call_recording(text, text, text, integer) TO resva_app;
