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

REVOKE ALL ON FUNCTION attach_call_recording(text, text, text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION attach_call_recording(text, text, text, integer) TO resva_app;

-- These two become built-in statuses (set by auto-transcribe). A tenant that already
-- made custom statuses with these names may have leads and history under its own
-- capitalisation. Those move onto the built-in lowercase names before the duplicates go.
UPDATE leads SET status = 'needs follow-up'
    WHERE lower(status) = 'needs follow-up' AND status <> 'needs follow-up';
UPDATE leads SET status = 'needs manual review'
    WHERE lower(status) = 'needs manual review' AND status <> 'needs manual review';

UPDATE lead_status_events SET
    from_status = CASE WHEN lower(from_status) = 'needs follow-up' THEN 'needs follow-up'
                       WHEN lower(from_status) = 'needs manual review' THEN 'needs manual review'
                       ELSE from_status END,
    to_status   = CASE WHEN lower(to_status) = 'needs follow-up' THEN 'needs follow-up'
                       WHEN lower(to_status) = 'needs manual review' THEN 'needs manual review'
                       ELSE to_status END
WHERE lower(from_status) IN ('needs follow-up', 'needs manual review')
   OR lower(to_status) IN ('needs follow-up', 'needs manual review');

DELETE FROM lead_statuses WHERE lower(name::text) IN ('needs follow-up', 'needs manual review');
