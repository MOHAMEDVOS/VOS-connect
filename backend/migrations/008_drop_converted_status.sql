-- "Converted" removed as a tracked lead outcome. There is no system here that
-- tracks whether a deal actually closed -- that lives in the client's own CRM,
-- outside this app -- so the field went stale the moment anyone set it and
-- was worse than not having it. New / Qualified / Lost are the only
-- outcomes now.
--
-- Verified before writing this migration: no leads currently have
-- status = 'converted', so there is nothing to migrate.

ALTER TABLE leads DROP CONSTRAINT IF EXISTS leads_status_check;
ALTER TABLE leads ADD CONSTRAINT leads_status_check
    CHECK (status IN ('new', 'qualified', 'lost'));
