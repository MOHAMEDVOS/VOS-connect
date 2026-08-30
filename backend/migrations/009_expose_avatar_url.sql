-- avatar_url has been captured from Google since migration 005
-- (bootstrap_owner_tenant, link_google_account) but neither lookup function
-- returned it, so the API never had it to hand to the frontend. This closes
-- that gap. Both functions change their RETURNS TABLE column list, which
-- CREATE OR REPLACE does not allow -- drop first, same as migration 003.

DROP FUNCTION IF EXISTS lookup_user_by_google(text, text);

CREATE FUNCTION lookup_user_by_google(p_email text, p_google_sub text)
RETURNS TABLE (
    id         uuid,
    tenant_id  uuid,
    email      text,
    full_name  text,
    role       text,
    is_active  boolean,
    google_sub text,
    avatar_url text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id, tenant_id, email::text, full_name, role, is_active, google_sub, avatar_url
    FROM users
    WHERE google_sub = p_google_sub OR email = p_email::citext
    ORDER BY (google_sub = p_google_sub) DESC
    LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION lookup_user_by_google(text, text) TO resva_app;

DROP FUNCTION IF EXISTS bootstrap_owner_tenant(text, text, text, text, text, text);

CREATE FUNCTION bootstrap_owner_tenant(
    p_tenant_name text,
    p_tenant_slug text,
    p_email       text,
    p_full_name   text,
    p_google_sub  text,
    p_avatar_url  text
)
RETURNS TABLE (
    id         uuid,
    tenant_id  uuid,
    email      text,
    full_name  text,
    role       text,
    is_active  boolean,
    avatar_url text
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
              users.role, users.is_active, users.avatar_url;
END;
$$;

GRANT EXECUTE ON FUNCTION
    bootstrap_owner_tenant(text, text, text, text, text, text) TO resva_app;
