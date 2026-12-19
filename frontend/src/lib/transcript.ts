import type { Intent, TranscriptFields, TranscriptInfo } from "../api";

export const INTENT_LABEL: Record<Intent, string> = {
  interested: "Interested",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
  callback_requested: "Callback requested",
  unclear: "Unclear",
};

export const transcriptOf = (c: TranscriptFields): TranscriptInfo | null =>
  c.transcript_status ? { status: c.transcript_status, summary: c.summary, intent: c.intent, error: null } : null;

export function transcriptStatusLine(info: TranscriptInfo | null): string | null {
  if (info?.status === "processing") return "Transcribing… 1–2 min";
  if (info?.status === "failed") return info.error ?? "Transcription failed";
  return null;
}

export const canStartTranscript = (info: TranscriptInfo | null, canTranscribe: boolean, audioUrl?: string): boolean =>
  !!audioUrl && canTranscribe && (!info || info.status === "failed");
