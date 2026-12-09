# Transcript box that follows the call word by word (approved 2026-12-09)

## Intent
A call's transcript is shown in a box that highlights the word being spoken while the
recording plays, scrolls with it, labels speakers, and jumps the audio when a word is
clicked. Same idea as vos-tool's `KaraokeTranscript.tsx`.

## Goals
- New transcripts keep AssemblyAI's per-word times and show the following box.
- Old transcripts (no word times) show the same box as plain text, no highlight.
- Works on the lead page and on the Recordings table.

## Non-goals
- No re-transcribing old calls (costs AssemblyAI credits) unless the user asks.
- No new dependency, no test framework added to the frontend.
- The box stays behind the existing "Show transcript" button; it is not open by default.

## Approaches considered
1. **Save word times, add a following box, share the audio element through a small registry** (chosen).
2. A wrapper component holding player + transcript: rejected, the Recordings table puts the player and the transcript in different table cells.
3. Highlight by sentence (utterance) only: rejected, the user asked for word by word.

## Design
- **Backend.** Migration 018 adds `call_transcripts.words jsonb`. `_assemblyai_transcribe` returns `(text, words)`; words come from the completed response (`utterances[].words[]`, else top-level `words`), each saved as `{"word", "start", "end", "speaker"}` with start/end in seconds (AssemblyAI sends milliseconds). Saved in the same early committed write as the text, kept on failure, reused on retry like the text. `GET /api/recordings/{id}/transcript` returns `words` (list or null). List endpoints and lead detail never carry words (same privacy rule as the text: tenant row policy, never logged).
- **Frontend.** `TranscriptWord` type; `AudioPlayer` registers its `<audio>` element in a tiny shared registry keyed by its `url`; `TranscriptPanel` gets an `audioUrl` prop and renders a new `TranscriptBox` (active word by binary search on `currentTime`, `requestAnimationFrame` only while playing, click a word to seek, auto-scroll that pauses for 3 s after the user scrolls, speaker labels, `prefers-reduced-motion` respected). With no words it shows the plain text.
- Styling uses the project's design tokens; the box is theme-safe (light and dark).

## Risks
- Word times exist only for calls transcribed after this ships.
- The highlight only moves once the user has pressed Play (recordings load on demand).
