-- The name the homeowner gives on the call, as the AI heard it. Shown in place of the phone number.
ALTER TABLE call_transcripts ADD COLUMN caller_name text
    CHECK (caller_name IS NULL OR length(caller_name) <= 80);
