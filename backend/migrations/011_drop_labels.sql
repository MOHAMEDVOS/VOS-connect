-- Labels (010_labels.sql) are replaced by tenant-defined lead statuses
-- instead -- see 012_lead_statuses.sql. Reversing 010 rather than editing
-- it, since an applied migration is never rewritten.

DROP TABLE IF EXISTS lead_labels;
DROP TABLE IF EXISTS labels;
