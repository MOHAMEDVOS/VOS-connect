# Auto-transcribe and AI lead status Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every recorded call is transcribed and summarised automatically, and Groq's verdict sets the lead's status without overwriting a status a person chose.

**Architecture:** The existing `/webhooks/twilio/recording` handler, after attaching the recording, queues the existing `run_transcription` job as a background task (idempotent via the existing `call_transcripts` upsert). The job saves the transcript and the lead status change in one tenant transaction. Two new built-in statuses carry the "needs a human" outcomes.

**Tech Stack:** FastAPI, asyncpg, Postgres RLS, React + TS (Vite), end-to-end test script `backend/tests/test_flow.py` against a live local Postgres.

**Spec:** `docs/superpowers/specs/2026-12-09-auto-transcribe-design.md`

## Global Constraints

- Status names, lowercase in the database: `interested`, `not interested`, `needs follow-up`, `needs manual review` (UI shows them capitalised: "Needs follow-up", "Needs manual review").
- Transcript text is never logged, never in a URL, never in list payloads. Failure logs carry the contact id and exception class only.
- AI-set status events: `lead_status_events.changed_by IS NULL` and `note = 'Set by AI after call transcript'` (constant `AI_NOTE`).
- A status is changed by the job only if the lead is `new`, or its latest `lead_status_events` row is an AI event (see above). Never otherwise.
- Tenant isolation: every job write runs inside `tenant_tx(tenant_id)`.
- Python snake_case, async I/O, tests are `check(label, cond, detail)` calls in `backend/tests/test_flow.py`.

## Review Focus

- Twilio resends the same recording callback: exactly one paid job, one status event.
- A person sets a status, a later call arrives: the person's status stays.
- The person who set a status is later deleted (`changed_by` becomes NULL): their status is not mistaken for an AI one (this is why `AI_NOTE` is also checked).
- Recording callback for a call SID we never logged: reply 200, no job, no crash.
- API keys missing when a recording arrives: reply 200, no job, no error shown to Twilio.
- Groq returns broken JSON or the provider fails: lead goes to `needs manual review`, not silently left as `new`.

---

### Task 1: Recording attach returns the owning account

**Files:**
- Create: `backend/migrations/017_auto_transcribe.sql`
- Modify: `backend/app/services/ingest.py:136-153` (`attach_recording`)
- Test: `backend/tests/test_flow.py` (new section after the "4. Call status and recording" block, ~line 124)

**Interfaces:**
- Produces: SQL `attach_call_recording(p_provider text, p_provider_event_id text, p_recording_url text, p_duration_seconds integer) RETURNS TABLE(contact_id uuid, tenant_id uuid)` (zero rows when the call is unknown).
- Produces: `async def attach_recording(*, provider: str, provider_event_id: str, recording_url: str, duration_seconds: int | None = None) -> tuple[UUID, UUID] | None` returning `(contact_id, tenant_id)`.

- [ ] **Step 1: Write the failing test.** After section 4, add: `check("the recording callback returns the owning account", ...)` calling `asyncio.run(ingest.attach_recording(provider="twilio", provider_event_id="CA_test_001", recording_url="https://api.twilio.com/rec/RE123", duration_seconds=142))` (import `asyncio`, `ingest`; the app pool must be initialised, so run it inside the `TestClient` context the file already uses, via `client.portal.call(...)` or `anyio.from_thread` as the file does elsewhere; follow the existing pattern for calling async service code) and assert the result is `(contact_uuid, UUID(TENANT_A))`. Also assert an unknown SID returns `None`.
- [ ] **Step 2: Run to verify it fails.** Run: `python backend/tests/test_flow.py` (project venv, local Postgres up). Expected: the new check FAILs (returns a bare id / bool).
- [ ] **Step 3: Write `017_auto_transcribe.sql` part 1.** `DROP FUNCTION attach_call_recording(text, text, text, integer);` then recreate it with the same body, `RETURNS TABLE(contact_id uuid, tenant_id uuid)`, `UPDATE contacts SET ... RETURNING id, contacts.tenant_id`, same `SECURITY DEFINER SET search_path = public`, and `GRANT EXECUTE ... TO resva_app`. Part 2 (used by Task 2): `DELETE FROM lead_statuses WHERE lower(name::text) IN ('needs follow-up', 'needs manual review');` with a comment like migration 016's.
- [ ] **Step 4: Update `attach_recording`** to `SELECT contact_id, tenant_id FROM attach_call_recording($1,$2,$3,$4)` with `fetchrow`, return `(row["contact_id"], row["tenant_id"])` or `None`; keep the existing warning log for the `None` case.
- [ ] **Step 5: Run the suite.** Expected: new checks PASS and the existing recording checks (`recording URL attached`, bulk-delete section) still PASS.
- [ ] **Step 6: Commit** `git add backend/migrations/017_auto_transcribe.sql backend/app/services/ingest.py backend/tests/test_flow.py && git commit -m "Return the owning account when a recording attaches"`

### Task 2: The two new built-in statuses

**Files:**
- Modify: `backend/app/models/schemas.py:102` (`BUILTIN_STATUSES`)
- Modify: `frontend/src/api.ts:173` (`BUILTIN_STATUSES`)
- Modify: `frontend/src/components/ui.tsx:~52-57` (`STATUS_STYLE`)
- Test: `backend/tests/test_flow.py` (new checks near the lead-status tests; find them with `grep -n "lead-statuses" backend/tests/test_flow.py`)

**Interfaces:**
- Produces: `BUILTIN_STATUSES == ("new", "interested", "not interested", "needs follow-up", "needs manual review")` in both backend and frontend (frontend `as const`).

- [ ] **Step 1: Write failing tests.** (a) `PATCH /api/leads/{lead}/status` with `{"status": "needs manual review"}` returns 200 and the lead row holds exactly that string; same for `"needs follow-up"`. (b) `POST /api/lead-statuses` with `{"name": "Needs follow-up", "color": "#2563eb"}` is rejected (built-in names are reserved; use the status code the existing "Interested" reservation check asserts).
- [ ] **Step 2: Run to verify they fail.** Expected: FAIL (400 "Unknown status"; custom create succeeds).
- [ ] **Step 3: Add the two names** to both `BUILTIN_STATUSES` tuples, in the order above.
- [ ] **Step 4: Add badge styles** in `STATUS_STYLE`: `"needs follow-up"` uses `var(--semantic-warning-bg)` / `var(--semantic-warning)`, label "Needs follow-up"; `"needs manual review"` uses `var(--surface-soft)` bg with `var(--semantic-warning)` text, label "Needs manual review" (so it differs from New). Labels always ship with the colour.
- [ ] **Step 5: Run the suite and `cd frontend && npm run build`.** Expected: `ALL CHECKS PASSED` and a clean build (`tsc -b` has no errors).
- [ ] **Step 6: Commit** `git commit -m "Add Needs follow-up and Needs manual review statuses"` with the touched files.

### Task 3: The job sets the lead status

**Files:**
- Modify: `backend/app/services/transcription.py` (`_PROMPT`, `_save`, `run_transcription`; new constants and `_apply_lead_status`)
- Modify: `backend/app/routers/transcripts.py` (import `claim_job` from the service in place of the local `_START`)
- Test: `backend/tests/test_flow.py` P5 section (the transcription block starting at the `SECRET = ...` fakes, before the "P5. Provider request shapes" heading)

**Interfaces:**
- Produces in `transcription.py`: `AI_NOTE = "Set by AI after call transcript"`; `REVIEW_STATUS = "needs manual review"`; `STATUS_FOR_INTENT: dict[str, str]` = `{"interested": "interested", "not_interested": "not interested", "callback_requested": "needs follow-up", "unclear": "needs manual review", "wrong_number": "needs manual review"}`.
- Produces: `async def claim_job(conn: asyncpg.Connection, tenant_id: UUID, contact_id: UUID) -> asyncpg.Record | None`: the existing `_START` upsert moved verbatim; `None` means a job is already running or done.
- Produces: `async def _apply_lead_status(conn, tenant_id: UUID, contact_id: UUID, new_status: str) -> None`.
- Changes: `_save(tenant_id, contact_id, *, lead_status: str | None = None, **fields)` applies `lead_status` in the same transaction as the transcript update.

- [ ] **Step 1: Write failing tests.** Add a helper `new_lead_call(status="new", user=None)` that inserts a fresh lead (columns as in the `LEAD_E` insert, ~line 563, with `status`) plus one call contact with a recording URL, returns `(lead_id, contact_id)`. Then checks, each driven through `POST /api/recordings/{contact}/transcribe` with `mode["intent"]` set:
  1. `check("interested call sets the lead to interested", status == "interested")` and a `lead_status_events` row exists with `to_status='interested'`, `changed_by IS NULL`, `note = AI_NOTE`.
  2. A loop over `{"not_interested": "not interested", "callback_requested": "needs follow-up", "unclear": "needs manual review", "wrong_number": "needs manual review"}` asserting each resulting lead status.
  3. `check("a status a person chose is never overwritten")`: lead created with status `not interested` plus an event with `changed_by` = a real user id; transcribe with intent `interested`; status still `not interested`, no new event.
  4. `check("a status set by AI can be updated by a later call")`: after check 1's lead, add a second call to the same lead, transcribe with `callback_requested`; status is `needs follow-up`.
  5. `check("a deleted person's status is not mistaken for the AI's")`: lead with an event whose `changed_by` is NULL and note `'manual note'`, status `interested`; transcribe with `not_interested`; status stays `interested`.
  6. `check("a failed job sends a new lead to manual review")`: `mode["fail"] = True`; lead status `needs manual review`, transcript row `failed`. Reset `mode["fail"]`.
  7. `check("broken Groq output sends the lead to manual review")`: make `fake_groq` raise `ValueError` once; same assertion.
  8. `check("a silent recording leaves the lead as new")`: `mode["text"] = ""`; status `new`, no event. Reset `mode["text"]`.
  9. `check("a lead already at the target status gets no duplicate event")`: transcribe `interested` for a lead already AI-set `interested`; event count unchanged.
- [ ] **Step 2: Run to verify they fail.** Expected: checks 1-9 FAIL (status never changes).
- [ ] **Step 3: Move `_START` into `transcription.py` as `claim_job`** (same SQL, `conn.fetchrow(_START, tenant_id, contact_id)`), update `transcripts.py` to call `transcription.claim_job(conn, user.tenant_id, contact_id)`. Run the suite: the existing transcript checks must still PASS before continuing.
- [ ] **Step 4: Implement `_apply_lead_status`.** In the open connection: `SELECT l.id, l.status, (SELECT e.changed_by IS NULL AND e.note = $2 FROM lead_status_events e WHERE e.lead_id = l.id ORDER BY e.changed_at DESC LIMIT 1) AS last_by_ai FROM leads l JOIN contacts c ON c.lead_id = l.id WHERE c.id = $1 FOR UPDATE OF l`. Do nothing unless `status == 'new' or last_by_ai is True`, and do nothing if `status == new_status`. Otherwise `UPDATE leads SET status, status_note = NULL, status_updated_at = now(), status_updated_by = NULL` and insert the `lead_status_events` row (`from_status` = previous, `changed_by` NULL, `note` = `AI_NOTE`).
- [ ] **Step 5: Wire `_save` and `run_transcription`.** `_save` calls `_apply_lead_status` after its UPDATE when `lead_status` is given. Completed with text: `lead_status=STATUS_FOR_INTENT[intent]`. Both failure branches: `lead_status=REVIEW_STATUS`. No-speech completion: `lead_status=None`. Reword `_PROMPT`: the homeowner is *calling in* after receiving our mail (not cold-called); keep "reply `unclear` whenever you are not sure"; keep the untrusted-data line and the JSON shape.
- [ ] **Step 6: Run the suite.** Expected: checks 1-9 and all earlier transcript checks PASS, including "transcript text ... never appeared in any log line".
- [ ] **Step 7: Commit** `git commit -m "Set the lead status from the call transcript"` with the touched files.

### Task 4: Start the job when a recording arrives

**Files:**
- Modify: `backend/app/services/transcription.py` (new `auto_start`)
- Modify: `backend/app/routers/webhooks.py:161-182` (`twilio_recording`)
- Modify: `README.md:98-105` (Transcripts section)
- Test: `backend/tests/test_flow.py` P5 section

**Interfaces:**
- Consumes: `attach_recording(...) -> tuple[UUID, UUID] | None` (Task 1), `claim_job` (Task 3).
- Produces: `async def auto_start(background: BackgroundTasks, tenant_id: UUID, contact_id: UUID) -> None` in `transcription.py`: returns silently (one info log line, no text) if `missing_key()`; otherwise in `tenant_tx` reads the contact's `recording_url`, calls `claim_job`, and when it returns a row queues `background.add_task(run_transcription, tenant_id, contact_id, url)`.

- [ ] **Step 1: Write failing tests** in the P5 block. Missing-keys check goes right after `check("and nothing was started", ...)` (keys still blank): post a signed `/webhooks/twilio/recording` for a logged call (`post_twilio`; log the call first with `/webhooks/twilio/voice` as section 4 does) and assert status 200 and `call_transcripts` count unchanged. The rest go after the keys are set and use fresh calls:
  1. `check("a recording arriving starts a transcript on its own")`: log a call, post the recording callback, assert `call_transcripts.status = 'completed'`, `calls == {"aai": n+1, "groq": m+1}`, and the lead status matches `mode["intent"]`.
  2. `check("Twilio resending the callback does not pay twice")`: post the same callback again; counts unchanged, one status event only.
  3. `check("a recording for an unknown call is ignored")`: post with a CallSid never logged; status 200, counts unchanged.
  4. `check("the transcript belongs to the right account")`: `call_transcripts.tenant_id` equals `TENANT_A` for that contact.
- [ ] **Step 2: Run to verify they fail.** Expected: the new checks FAIL (no job starts).
- [ ] **Step 3: Implement `auto_start`** as described above and change `twilio_recording(request: Request, background: BackgroundTasks)` to: `attached = await ingest.attach_recording(...)`, then `if attached: await transcription.auto_start(background, attached[1], attached[0])`. Import `BackgroundTasks` and `transcription`.
- [ ] **Step 4: Run the suite.** Expected: all new and old checks PASS.
- [ ] **Step 5: Update README Transcripts section:** transcripts start automatically when a recording arrives; the button remains for retrying failures; lead status is set from the verdict and never overwrites a person's choice; note the two new statuses; keys still required.
- [ ] **Step 6: Manual check in the running app.** Start the backend and frontend with the project's dev launch config; with test keys left blank confirm a call recording still saves and the lead page shows no error. Report that live Groq/AssemblyAI calls were not exercised unless real keys are set.
- [ ] **Step 7: Commit** `git commit -m "Transcribe every call automatically when its recording arrives"` with the touched files.

## Known limits (from the spec, not tasks)

- Every recorded call is billed by AssemblyAI, hangups included.
- A Groq rate-limit failure marks the call failed and the lead `needs manual review`; pressing Transcribe re-runs AssemblyAI too (the transcript is not reused). Add a queue or reuse only if this happens in practice.
- `llama-3.3-70b-versatile` may not be on Groq's free tier (`GROQ_MODEL` is one line to change).
