# Transcript box that follows the call Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Keep AssemblyAI's per-word times and show them in a transcript box that highlights the word being spoken while the recording plays.

**Architecture:** The backend saves `[{word, start, end, speaker}]` (seconds) in a new `call_transcripts.words` jsonb column next to the text and returns it from the transcript endpoint only. The frontend shares the player's `<audio>` element through a tiny registry keyed by the audio URL, and a new `TranscriptBox` reads `currentTime` to light up the active word.

**Tech Stack:** FastAPI + asyncpg + Postgres, React 18 + TS + Tailwind v4 (Vite), `backend/tests/test_flow.py` end-to-end script.

**Spec:** `docs/superpowers/specs/2026-12-09-transcript-follow-design.md`

## Global Constraints

- Word times are saved in **seconds** (AssemblyAI sends milliseconds: divide by 1000). Keys exactly: `word`, `start`, `end`, `speaker` (`speaker` may be null).
- Words and transcript text are private: tenant row policy, never logged, never in list endpoints or lead detail, only in `GET /api/recordings/{id}/transcript`. Responses stay `Cache-Control: private, no-store`.
- A failed job keeps stored text and words; a retry reuses them (AssemblyAI is billed once).
- No new frontend or backend dependency. No test framework is added to the frontend.
- Frontend: React 18, Tailwind v4 with the project tokens (`src/styles/tokens.css` is vendored, do not edit it); global styles stay out of unlayered CSS; the box must read correctly in light and dark; respect `prefers-reduced-motion`; no colour-only meaning.
- Python snake_case, async I/O, `{"success": true, "data": ...}` response shape via `ok(...)`.

## Review Focus

- Old transcript with no words (`words` NULL): the box shows plain text, no error, no highlight.
- AssemblyAI response with no `utterances` (speaker labels off or one speaker): words come from the top-level `words` array.
- Words array very large (long call): only the transcript endpoint carries it; lists stay small.
- Audio not loaded yet (the user has not pressed Play) or the audio element goes away (player unmounts, list re-renders): the box must not throw or keep a stale animation frame running.
- Seeking while paused (click a word, drag the waveform): the active word updates without playing.
- Two calls on one page: each box follows only its own recording.

---

### Task 1: Save and return word times

**Files:**
- Create: `backend/migrations/018_transcript_words.sql`
- Modify: `backend/app/services/transcription.py` (`_assemblyai_transcribe`, `_save`, `run_transcription`, new `_words`)
- Modify: `backend/app/routers/transcripts.py` (`get_transcript`)
- Test: `backend/tests/test_flow.py` (the transcription block with the `fake_aai` fake, and the provider-shape test near the `_assemblyai_transcribe(b"AUDIO-BYTES")` call)

**Interfaces:**
- Produces SQL: `ALTER TABLE call_transcripts ADD COLUMN words jsonb;` (nullable).
- Produces `def _words(body: dict) -> list[dict]` in `transcription.py`: from a completed AssemblyAI body, returns `[{"word": str, "start": float, "end": float, "speaker": str | None}, ...]` in spoken order; uses `utterances[].words[]` when `body["utterances"]` is non-empty, otherwise top-level `body["words"]`, otherwise `[]`. `start`/`end` are milliseconds / 1000, rounded to 3 decimals; `speaker` is the word's own `speaker` or its utterance's.
- Changes `async def _assemblyai_transcribe(audio: bytes) -> tuple[str, list[dict]]` to return `(dialogue_text, words)` (same text as before).
- Changes `_save(...)` to accept `words: list[dict] | None = None` and write it with `COALESCE($n::jsonb, words)` (pass `json.dumps(words)` or None) so a later save never nulls it.
- Changes `GET /api/recordings/{contact_id}/transcript` data to include `words`: a list of dicts, or `None` (asyncpg returns jsonb as text: `json.loads` it).

- [ ] **Step 1: Write the failing tests.** In `test_flow.py`: (a) update `fake_aai` to return `(mode["text"], mode.get("words", []))`, set `mode["words"]` to a two-word list for the main happy-path call and assert after `POST /api/recordings/{c}/transcribe` that `GET .../transcript` returns `data["words"] == [{"word": "hello", "start": 0.0, "end": 0.4, "speaker": "A"}, {"word": "there", "start": 0.5, "end": 0.9, "speaker": "B"}]`; (b) `check("the lead list and Call History never carry word times")`: `"words"` not in the recordings list rows and not in the lead detail contacts, and the word text not in `lst.text`; (c) `check("a failed summary keeps the word times and a retry reuses them")`: reuse the existing Groq-fails-once scenario and assert `words` is still the stored list after the failure and the AssemblyAI call count is unchanged after the retry; (d) `check("an old transcript with no word times returns words null")`: insert a completed `call_transcripts` row directly with no words and assert `data["words"] is None` (and the text is still returned); (e) unit-style checks on `_words` with three bodies: utterances with per-word speakers, utterances whose words lack `speaker` (speaker falls back to the utterance's), no utterances but top-level `words`, and `{}` returns `[]`; (f) update the provider-shape test that calls `_assemblyai_transcribe(b"AUDIO-BYTES")` to unpack `(text, words)` and add `utterances[0].words` to its mock completed body, asserting `words[0]["start"] == 0.1` for `"start": 100`.
- [ ] **Step 2: Run to verify they fail.** Run: `backend/.venv/bin/python backend/tests/test_flow.py` from the repo root. Expected: the new checks FAIL (`words` missing / `_words` undefined / unpack error).
- [ ] **Step 3: Implement.** Migration 018 (comment: nullable, old calls have none). `_words(body)` per the Interfaces block. `_assemblyai_transcribe` returns `(_dialogue(body), _words(body))`. In `run_transcription`: `text, words = await _assemblyai_transcribe(...)` then `_save(..., transcript=text, words=words)`; the stored-transcript reuse path needs no change (words stay in the row). `get_transcript` selects `words` too and does `json.loads` when it is a string (None stays None). Keep list endpoints untouched.
- [ ] **Step 4: Run the suite.** Expected: `ALL CHECKS PASSED`, including the existing checks that no transcript text appears in any log line.
- [ ] **Step 5: Live check against AssemblyAI** (keys are in `backend/.env`; never print them): from `backend/` run `PYTHONPATH=. .venv/bin/python /private/tmp/claude-501/s/897385964008/scratchpad/smoke.py /private/tmp/claude-501/s/897385964008/scratchpad/call.wav` after changing nothing in it, then a one-off snippet calling `transcription._assemblyai_transcribe` on that wav and printing only the first three entries of `words`. Expected: three dicts with `word`, `start`, `end` in seconds and `speaker` `"A"`. Report the output in your report.
- [ ] **Step 6: Commit** `git add backend/migrations/018_transcript_words.sql backend/app/services/transcription.py backend/app/routers/transcripts.py backend/tests/test_flow.py && git commit -m "Save the time of every word in a transcript"` with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Never use `git add -A`: other files in the working tree are not part of this task.

### Task 2: The following transcript box

**Files:**
- Create: `frontend/src/lib/audioRegistry.ts`
- Create: `frontend/src/components/TranscriptBox.tsx`
- Modify: `frontend/src/api.ts` (`TranscriptInfo`, new `TranscriptWord`)
- Modify: `frontend/src/components/AudioPlayer.tsx` (register the audio element)
- Modify: `frontend/src/components/TranscriptPanel.tsx` (new `audioUrl` prop, use the box)
- Modify: `frontend/src/pages/LeadDetail.tsx`, `frontend/src/pages/Recordings.tsx` (pass `audioUrl`)
- Reference (read, do not copy classes): `/Users/vos/Desktop/projects/vos-tool/webapp/src/components/KaraokeTranscript.tsx`

**Interfaces:**
- Consumes: `GET /api/recordings/{id}/transcript` now returns `words: TranscriptWord[] | null` (Task 1).
- Produces in `api.ts`: `export interface TranscriptWord { word: string; start: number; end: number; speaker: string | null }` and `words?: TranscriptWord[] | null` on `TranscriptInfo`.
- Produces `audioRegistry.ts`: `export function registerAudio(key: string, el: HTMLAudioElement | null): void` and `export function useAudioElement(key: string | undefined): HTMLAudioElement | null` (built on `useSyncExternalStore`; a `Map` of key to element with a listener set; registering `null` removes the key and notifies).
- Produces `TranscriptBox.tsx`: `export default function TranscriptBox({ words, audioEl, fallbackText }: { words: TranscriptWord[] | null | undefined; audioEl: HTMLAudioElement | null; fallbackText: string })` and exported pure `export function findActiveIndex(words: TranscriptWord[], time: number): number` (index of the word whose `[start, end]` contains `time`, else the last word that started before it, else -1; binary search).
- Changes `TranscriptPanel` props: adds `audioUrl?: string`.
- Changes `AudioPlayer`: registers its `<audio>` element under its `url` prop on mount and unregisters on unmount (callback ref).

- [ ] **Step 1: Types and registry.** Add the `api.ts` types. Write `audioRegistry.ts` per Interfaces (about 25 lines, no dependency).
- [ ] **Step 2: Register from `AudioPlayer`.** Attach a callback ref to the `<audio>` element that calls `registerAudio(url, el)`; keep the existing `audioRef` working (merge the two refs). Nothing else about the player changes.
- [ ] **Step 3: `TranscriptBox`.** Behavior to match vos-tool, written for our tokens: a bordered box with max height about 220 px and its own scroll; words grouped into speaker segments with a short "Speaker A" label (label text, not colour alone); the active word has a filled highlight, past words are muted, future words normal; clicking a word sets `audioEl.currentTime = word.start` and plays if paused; `requestAnimationFrame` runs only while the audio is playing (start on `play`, stop on `pause` and `ended`), the active word also updates on `seeked`; auto-scroll keeps the active word inside the box and pauses for 3 seconds after the user scrolls the box; all listeners and the frame are cleaned up when `audioEl` or `words` change or on unmount; `prefers-reduced-motion` removes the scale/transition on the active word (highlight colour only). When `words` is null/empty or `audioEl` is null the box renders `fallbackText` as plain preformatted text with the "No speech was detected." fallback for empty text, and no timers run. A one-line hint "Click a word to jump there" shows only when words exist.
- [ ] **Step 4: Wire `TranscriptPanel`.** Replace the `<pre>` with `<TranscriptBox words={...} audioEl={useAudioElement(audioUrl)} fallbackText={text} />`; keep the Show/Hide transcript button; `toggleText` stores the whole `TranscriptInfo` (text and words), not just the text. Pass `audioUrl={c.audio_url}` in `LeadDetail.tsx` and `audioUrl={r.audio_url}` in `Recordings.tsx`.
- [ ] **Step 5: Build.** Run: `cd frontend && npm run build`. Expected: `tsc -b` clean and `vite build` succeeds.
- [ ] **Step 6: Check it in the browser** with the dev server (`preview_start` per `.claude/launch.json`, or the project's usual way): seed a completed transcript WITH words for an existing call in the local dev database (small `psql` insert, tenant of the dev login; do not touch other rows), play a real sample recording, and confirm: the highlight follows the audio, clicking a word seeks, the box scrolls, and a second call with no words shows plain text. Use the Browser pane screenshots for proof. If a recording file cannot be played locally, say so and test the box against an `<audio>` element fed a short generated wav. Report what you could and could not check. Do not leave servers running.
- [ ] **Step 7: Commit** `git add` the files above by explicit path and `git commit -m "Show the transcript in a box that follows the call word by word"` with the trailer `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`. Never `git add -A`: `CLAUDE.md`, `AddNumberWizard.tsx`, `AppShell.tsx`, `ConfirmDialog.tsx` have unrelated uncommitted edits and must not be staged or touched.
