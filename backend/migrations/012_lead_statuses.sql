-- lead_statuses: tenant-defined extra outcomes a lead can be set to
-- (e.g. "Not interested", "Maybe later"), alongside the fixed New /
-- Qualified / Lost outcomes that drive the KPI math in app/routers/stats.py.
-- A custom status is never "qualified" or "lost" for that math -- it is
-- just an extra bucket. name is citext, same pattern as labels was.

CREATE TABLE lead_statuses (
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
CREATE INDEX lead_statuses_tenant_idx ON lead_statuses (tenant_id);

ALTER TABLE lead_statuses ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON lead_statuses USING
    (tenant_id = current_setting('app.tenant_id', true)::uuid);

-- leads.status was CHECK-constrained to the fixed 3 (008_drop_converted_status.sql).
-- A custom status now has to be allowed too, so the column itself is no
-- longer constrained to a fixed list; app code (leads.py update_status)
-- validates it's one of BUILTIN_STATUSES or a row in lead_statuses instead.
ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_status_check;
