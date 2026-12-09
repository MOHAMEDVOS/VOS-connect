# Auto-transcribe and AI lead status (approved 2026-12-09)

## Intent
Homeowners call our tracking number after getting a mail piece. Today an admin presses
**Transcribe** on each recording. Instead, every recorded call is transcribed and summarised
on its own, and Groq's verdict sets the lead's status, so the team only looks at calls that
need a human.

## Goals
- Every recorded call is transcribed and summarised with no button press.
- Groq's verdict sets the lead status (mapping below).
- A status a person set by hand is never overwritten.
- Nothing slips through silently: a failed or undecidable call lands in a review status.

## Non-goals
- No per-account on/off switch, no minimum call length (user chose "every call").
- No queue for Groq's free-tier rate limit (add only if it is hit; failed jobs are retried with the button).
- No change to the privacy rules: transcript text never logged, never in a URL, never in list payloads; provider copy deleted.

## Approaches considered
1. **Trigger in the existing recording webhook, reuse the existing job** (chosen). Smallest change; idempotent start already exists.
2. Separate poller that scans for untranscribed recordings. Extra moving part, delay, no benefit.
3. Switch + minimum length + queue. Rejected by the user: they want every call.

## Design
- **Trigger.** `/webhooks/twilio/recording` attaches the recording as now, then starts the transcription job as a FastAPI background task (Twilio gets its reply at once). Missing API keys: skip and log one line.
- **Owner lookup.** Migration 017 replaces `attach_call_recording` so it returns the call id and its tenant id (still keyed only by Twilio's opaque call id, `SECURITY DEFINER`).
- **One start step.** The `_START` upsert moves from `routers/transcripts.py` into `services/transcription.py` (`start_job`). The button and the webhook both call it, so a repeat Twilio callback or a click cannot start a second paid job.
- **Statuses.** Two new built-ins: `needs follow-up`, `needs manual review` (backend `BUILTIN_STATUSES`, frontend `BUILTIN_STATUSES`). Migration 017 deletes any tenant custom status with those names, as 016 did for "interested".

| Outcome | Lead status |
|---|---|
| interested | interested |
| not_interested | not interested |
| callback_requested | needs follow-up |
| unclear, wrong_number, malformed Groq output | needs manual review |
| transcription failed | needs manual review |
| no speech (hangup) | unchanged (stays new) |

- **Overwrite rule.** The job changes the status only if the lead is `new`, or the lead's latest status event has `changed_by IS NULL` (set by the AI). The status change and its `lead_status_events` row (changed_by NULL, note "Set by AI after call transcript") are written in the same transaction as the transcript.
- **Prompt.** Reworded: the homeowner is calling in after receiving our mail; answer `unclear` whenever unsure.

## Constraints / risks
- Every call is billed by AssemblyAI, hangups included.
- Groq free tier (about 8K tokens/min) can reject several simultaneous calls; those show as failed and flag manual review.
- `llama-3.3-70b-versatile` may not be on Groq's free tier; model name is one line (`GROQ_MODEL`).
- A wrong AI verdict is visible and reversible: it is marked AI-set in the history and a person can change it.

## Left to the builder
Test layout in `backend/tests/test_flow.py`; exact event note wording; how to share the status-write between `run_transcription` and the existing manual path.

## Calls made by the assistant (approved by the user)
Wrong number goes to manual review, not "not interested". Hangups stay new. Failed transcription goes to manual review.
