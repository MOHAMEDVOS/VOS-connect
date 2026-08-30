-- CallRail support removed. Twilio is the only carrier this app talks to now.
--
-- The provider CHECK constraint on tracking_numbers allowed 'callrail'; narrow
-- it to the carriers actually supported. Safe to run even with existing rows
-- since none use that value (verified before writing this migration).

ALTER TABLE tracking_numbers DROP CONSTRAINT IF EXISTS tracking_numbers_provider_check;
ALTER TABLE tracking_numbers ADD CONSTRAINT tracking_numbers_provider_check
    CHECK (provider IN ('twilio', 'telnyx'));
