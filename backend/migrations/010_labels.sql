-- labels: tenant-defined tags a lead can be given, independent of
-- leads.status -- see docs/superpowers/specs/2026-12-08-triage-history-labels-design.md.
-- name is citext so "VIP" and "vip" can't both exist in one tenant, same
-- pattern as tenants.slug / users.email.

CREATE TABLE labels (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    name       citext NOT NULL,
    color      text NOT NULL CHECK (color IN (
                   '#2563eb', '#0f9d58', '#d97706', '#dc2626',
                   '#7c3aed', '#0891b2', '#db2777', '#64748b'
               )),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, name)
);
CREATE INDEX labels_tenant_idx ON labels (tenant_id);

CREATE TABLE lead_labels (
    tenant_id  uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    lead_id    uuid NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    label_id   uuid NOT NULL REFERENCES labels(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (lead_id, label_id)
);
CREATE INDEX lead_labels_label_idx ON lead_labels (label_id);

DO $$
DECLARE t text;
BEGIN
    FOREACH t IN ARRAY ARRAY['labels', 'lead_labels'] LOOP
        EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY tenant_isolation ON %I USING '
            '(tenant_id = current_setting(''app.tenant_id'', true)::uuid)', t);
    END LOOP;
END $$;
