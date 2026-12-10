-- Our own copy of each call recording, saved once when Twilio says it is ready,
-- so playback no longer downloads from Twilio on every click. Private customer
-- speech: tenant row-level policy like every other table. Deleting the call
-- deletes its audio.
CREATE TABLE call_audio (
    contact_id  uuid PRIMARY KEY REFERENCES contacts(id) ON DELETE CASCADE,
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    audio       bytea NOT NULL,
    created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX call_audio_tenant_idx ON call_audio (tenant_id);

ALTER TABLE call_audio ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON call_audio USING
    (tenant_id = current_setting('app.tenant_id', true)::uuid);
