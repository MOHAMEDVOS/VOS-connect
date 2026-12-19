import type { TranscriptFields, TranscriptInfo } from "../api";

/** Labels come from the server (/api/public/config); an unlabelled intent shows its raw key. */
export const intentLabel = (labels: Record<string, string> | undefined, intent: string): string =>
  labels?.[intent] ?? intent;

export const transcriptOf = (c: TranscriptFields): TranscriptInfo | null =>
  c.transcript_status ? { status: c.transcript_status, summary: c.summary, intent: c.intent, error: null } : null;

export const isProcessing = (info: TranscriptInfo | null): boolean => info?.status === "processing";
export const isFailed = (info: TranscriptInfo | null): boolean => info?.status === "failed";

export function transcriptStatusLine(info: TranscriptInfo | null): string | null {
  if (isProcessing(info)) return "Transcribing… 1–2 min";
  if (isFailed(info)) return info?.error ?? "Transcription failed";
  return null;
}

export const canStartTranscript = (info: TranscriptInfo | null, canTranscribe: boolean, audioUrl?: string): boolean =>
  !!audioUrl && canTranscribe && (!info || isFailed(info));
