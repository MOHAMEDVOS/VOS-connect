-- Per-tenant edits to the five built-in statuses. The status itself stays keyed
-- by its fixed name (leads and the KPI math use that); only how it is shown
-- (label, color) and when the AI picks it (description) can change.
CREATE TABLE builtin_status_overrides (
    tenant_id   uuid NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    key         text NOT NULL CHECK (key IN ('new', 'interested', 'not interested', 'needs follow-up', 'needs manual review')),
    label       text NOT NULL CHECK (length(label) BETWEEN 1 AND 40),
    color       text NOT NULL CHECK (color IN (
                    '#2563eb', '#0f9d58', '#d97706', '#dc2626',
                    '#7c3aed', '#0891b2', '#db2777', '#64748b'
                )),
    description text CHECK (description IS NULL OR length(description) <= 200),
    PRIMARY KEY (tenant_id, key)
);

ALTER TABLE builtin_status_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON builtin_status_overrides USING
    (tenant_id = current_setting('app.tenant_id', true)::uuid);
