-- Free-text notes a teammate leaves on a lead ("said call back after 5").
-- Same fence as every tenant table: tenant_id plus a row-level policy, so a
-- forgotten WHERE in Python cannot show one client's notes to another.
CREATE TABLE lead_notes (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id    uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    author_id  uuid REFERENCES users(id) ON DELETE SET NULL,
    body       text NOT NULL CHECK (length(btrim(body)) > 0 AND length(body) <= 2000),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX lead_notes_lead_idx ON lead_notes (lead_id, created_at DESC);

ALTER TABLE lead_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_notes USING
    (tenant_id = current_setting('app.tenant_id', true)::uuid);
