-- The recording callback now returns the owning account too, so the transcription
-- step can run as that tenant without a second lookup. Zero rows when the call is unknown.
DROP FUNCTION attach_call_recording(text, text, text, integer);

CREATE FUNCTION attach_call_recording(
    p_provider          text,
    p_provider_event_id text,
    p_recording_url     text,
    p_duration_seconds  integer
)
RETURNS TABLE(contact_id uuid, tenant_id uuid)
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
    RETURNING id, contacts.tenant_id;
$$;

GRANT EXECUTE ON FUNCTION attach_call_recording(text, text, text, integer) TO resva_app;

-- These two become built-in statuses (set by auto-transcribe). A tenant that already
-- made custom statuses with these names would clash with them, so the duplicates go.
DELETE FROM lead_statuses WHERE lower(name::text) IN ('needs follow-up', 'needs manual review');
