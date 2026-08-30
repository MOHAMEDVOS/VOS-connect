-- Per-number call handling: recording, whisper message, SMS relay toggle.
--
-- `whisper_message` is the useful one: it plays to the CLIENT as they pick up,
-- so they hear "Call from Spring Mailer" before saying hello. The homeowner
-- never hears it.

ALTER TABLE tracking_numbers
    ADD COLUMN IF NOT EXISTS name            text,
    ADD COLUMN IF NOT EXISTS whisper_message text,
    ADD COLUMN IF NOT EXISTS record_calls    boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS forward_sms     boolean NOT NULL DEFAULT true;

-- Existing rows get a sensible label rather than a blank column.
UPDATE tracking_numbers SET name = 'Tracking number ' || right(phone_e164, 4)
WHERE name IS NULL;

-- The resolver feeds the voice webhook, so it has to carry the new options.
-- Its return type changes here, and Postgres will not replace a function whose
-- OUT parameters differ -- it has to be dropped first.
DROP FUNCTION IF EXISTS resolve_tracking_number(text);

CREATE FUNCTION resolve_tracking_number(p_phone_e164 text)
RETURNS TABLE (
    tracking_number_id uuid,
    tenant_id          uuid,
    campaign_id        uuid,
    destination_e164   text,
    provider           text,
    whisper_message    text,
    record_calls       boolean,
    forward_sms        boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    SELECT id, tenant_id, campaign_id, destination_e164, provider,
           whisper_message, record_calls, forward_sms
    FROM tracking_numbers
    WHERE phone_e164 = p_phone_e164
      AND is_active
    LIMIT 1;
$$;

GRANT EXECUTE ON FUNCTION resolve_tracking_number(text) TO resva_app;
