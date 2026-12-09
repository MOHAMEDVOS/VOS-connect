-- Charts and date ranges follow the tenant's own clock, not UTC: a call at
-- 8pm Phoenix time is "evening", not tomorrow 03:00. IANA name, e.g. America/Phoenix.
-- Default is Eastern, the most common US zone; Settings -> General changes it.
ALTER TABLE tenants ADD COLUMN timezone text NOT NULL DEFAULT 'America/New_York';

-- resva_app cannot UPDATE tenants (002), and tenants has no tenant_id column for
-- a row policy. This is the one write it needs: it touches ONLY the caller's own
-- tenant (read from the transaction's app.tenant_id, never from an argument), and
-- only accepts a name Postgres itself knows. Returns NULL when either check fails.
CREATE FUNCTION set_tenant_timezone(p_timezone text)
RETURNS text
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
    UPDATE tenants SET timezone = p_timezone
    WHERE id = nullif(current_setting('app.tenant_id', true), '')::uuid
      AND EXISTS (SELECT 1 FROM pg_timezone_names WHERE name = p_timezone)
    RETURNING timezone;
$$;

REVOKE ALL ON FUNCTION set_tenant_timezone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION set_tenant_timezone(text) TO resva_app;
