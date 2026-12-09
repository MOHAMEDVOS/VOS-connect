-- The built-in outcomes are now "interested" and "not interested" (were "qualified"
-- and "lost"). Existing leads and the status history move over in place.
UPDATE leads SET status = 'interested'     WHERE status = 'qualified' OR lower(status) = 'interested';
UPDATE leads SET status = 'not interested' WHERE status = 'lost'      OR lower(status) = 'not interested';

UPDATE lead_status_events SET
    from_status = CASE WHEN from_status = 'qualified' THEN 'interested'
                       WHEN from_status = 'lost'      THEN 'not interested' ELSE from_status END,
    to_status   = CASE WHEN to_status   = 'qualified' THEN 'interested'
                       WHEN to_status   = 'lost'      THEN 'not interested' ELSE to_status END
WHERE from_status IN ('qualified', 'lost') OR to_status IN ('qualified', 'lost');

-- A tenant may already have made its own "Interested" / "Not interested" status.
-- Its leads were just folded into the built-in ones above, and the built-in names
-- are reserved, so the duplicate custom entries go.
DELETE FROM lead_statuses WHERE lower(name::text) IN ('interested', 'not interested');
