-- One transcript + AI summary per recorded call, paid for once: contact_id is
-- UNIQUE, so a second "Transcribe" click finds the row instead of starting a job.
-- This is private customer speech: tenant row-level policy like every other table,
-- and the app never returns `transcript` in list payloads (only on its own endpoint).
CREATE TABLE call_transcripts (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    contact_id  uuid NOT NULL UNIQUE REFERENCES contacts(id) ON DELETE CASCADE,
    status      text NOT NULL CHECK (status IN ('processing', 'completed', 'failed')),
    transcript  text,
    summary     text,
    intent      text CHECK (intent IN ('interested', 'not_interested', 'wrong_number',
                                       'callback_requested', 'unclear')),
    error       text,   -- our own short message, never a provider response
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX call_transcripts_tenant_idx ON call_transcripts (tenant_id);

ALTER TABLE call_transcripts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON call_transcripts USING
    (tenant_id = current_setting('app.tenant_id', true)::uuid);
