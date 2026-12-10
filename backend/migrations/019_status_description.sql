-- A custom status's description tells the AI when to choose it, e.g.
-- "Appointment Set": "the homeowner agreed to a meeting or visit time".
ALTER TABLE lead_statuses ADD COLUMN description text
    CHECK (description IS NULL OR length(description) <= 200);
