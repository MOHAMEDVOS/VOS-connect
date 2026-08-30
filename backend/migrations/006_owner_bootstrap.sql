-- tenants is deliberately read-only for resva_app (migration 002) so a bug
-- elsewhere in the app can never create or rename a tenant. The owner's very
-- first Google sign-in is the one legitimate exception -- it has to create a
-- tenant with nothing yet in the database. Same pattern as the other
-- SECURITY DEFINER functions: one narrow, auditable hole instead of a
-- table-wide grant.

CREATE OR REPLACE FUNCTION bootstrap_owner_tenant(
    p_tenant_name text,
    p_tenant_slug text,
    p_email       text,
    p_full_name   text,
    p_google_sub  text,
    p_avatar_url  text
)
RETURNS TABLE (
    id        uuid,
    tenant_id uuid,
    email     text,
    full_name text,
    role      text,
    is_active boolean
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_tenant_id uuid;
BEGIN
    INSERT INTO tenants (name, slug) VALUES (p_tenant_name, p_tenant_slug)
    RETURNING tenants.id INTO v_tenant_id;

    RETURN QUERY
    INSERT INTO users (tenant_id, email, full_name, role, google_sub, avatar_url)
    VALUES (v_tenant_id, p_email::citext, p_full_name, 'owner', p_google_sub, p_avatar_url)
    RETURNING users.id, users.tenant_id, users.email::text, users.full_name,
              users.role, users.is_active;
END;
$$;

GRANT EXECUTE ON FUNCTION
    bootstrap_owner_tenant(text, text, text, text, text, text) TO resva_app;
