-- Google sign-in replaces passwords.
--
-- password_hash becomes nullable because a Google user never has one. The column
-- stays so the dev/test password path keeps working behind a config flag; in a
-- deployed environment that flag is off and the column is simply unused.

ALTER TABLE users
    ALTER COLUMN password_hash DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS google_sub  text,
    ADD COLUMN IF NOT EXISTS avatar_url  text,
    ADD COLUMN IF NOT EXISTS last_seen_at timestamptz;

-- Google's `sub` is the stable account id. Email can change; sub cannot.
CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub_key
    ON users (google_sub) WHERE google_sub IS NOT NULL;

-- Sign-in resolves a Google account to a user before any tenant scope exists,
-- same pattern as the other pre-auth lookups.
CREATE OR REPLACE FUNCTION lookup_user_by_google(p_email text, p_google_sub text)
RETURNS TABLE (
    id         uuid,
    tenant_id  uuid,
    email      text,
    full_name  text,
    role       text,
    is_active  boolean,
    google_sub text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id, tenant_id, email::text, full_name, role, is_active, google_sub
    FROM users
    WHERE google_sub = p_google_sub OR email = p_email::citext
    ORDER BY (google_sub = p_google_sub) DESC
    LIMIT 1;
$$;

-- Binds a Google account to an existing invited user on their first sign-in,
-- and records the visit.
CREATE OR REPLACE FUNCTION link_google_account(
    p_user_id uuid, p_google_sub text, p_avatar_url text
)
RETURNS void
LANGUAGE sql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
    UPDATE users
       SET google_sub   = COALESCE(google_sub, p_google_sub),
           avatar_url   = COALESCE(p_avatar_url, avatar_url),
           last_seen_at = now()
     WHERE id = p_user_id;
$$;

GRANT EXECUTE ON FUNCTION lookup_user_by_google(text, text) TO resva_app;
GRANT EXECUTE ON FUNCTION link_google_account(uuid, text, text) TO resva_app;
