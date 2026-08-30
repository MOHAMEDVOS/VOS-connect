-- The whisper callback arrives with only the number id in its query string and
-- no tenant scope, same shape as the other carrier callbacks. Returns one
-- string and nothing else.
CREATE OR REPLACE FUNCTION whisper_for_number(p_number_id uuid)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT whisper_message FROM tracking_numbers WHERE id = p_number_id AND is_active;
$$;

GRANT EXECUTE ON FUNCTION whisper_for_number(uuid) TO resva_app;
