import type { TranscriptState } from "../hooks/useTranscriptState";
import { LINK } from "./ui/styles";

export default function TranscribeButton({ t, className = "" }: { t: TranscriptState; className?: string }) {
  if (!t.canStart) return null;
  return (
    <button type="button" onClick={t.start} disabled={t.busy} className={`${LINK} ${className}`}>
      {t.busy ? "Starting…" : t.info ? "Try again" : "Transcribe"}
    </button>
  );
}
