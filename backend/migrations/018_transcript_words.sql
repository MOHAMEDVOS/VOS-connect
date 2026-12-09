-- Per-word times in seconds (AssemblyAI's own clock), so the call player can
-- highlight the word being spoken. Nullable: transcripts made before this have none.
ALTER TABLE call_transcripts ADD COLUMN words jsonb;
