import { useEffect, useState } from "react";
import { api, type Intent, type TranscriptInfo } from "../api";

const INTENT_LABEL: Record<Intent, string> = {
  interested: "Interested",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
  callback_requested: "Callback requested",
  unclear: "Unclear",
};

const LINK = "text-[12px] font-medium text-t-secondary hover:text-t-primary hover:underline disabled:opacity-50";

/** Per-call transcript: a button (it costs money), then summary + intent, then the text on demand. */
export default function TranscriptPanel({
  contactId,
  initial,
  canTranscribe,
}: {
  contactId: string;
  initial: TranscriptInfo | null;
  canTranscribe: boolean;
}) {
  const [info, setInfo] = useState<TranscriptInfo | null>(initial);
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const processing = info?.status === "processing";

  // The job runs on the server; check back until it is no longer processing.
  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => {
      api.transcript(contactId).then(setInfo).catch(() => {});
    }, 4000);
    return () => clearInterval(t);
  }, [processing, contactId]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setInfo(await api.transcribe(contactId));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not start the transcript");
    } finally {
      setBusy(false);
    }
  }

  async function toggleText() {
    if (text !== null) return setText(null);
    try {
      setText((await api.transcript(contactId)).transcript ?? "");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load the transcript");
    }
  }

  return (
    <div className="mt-2 text-[13px]">
      {processing && <span className="text-t-muted">Transcribing… this can take a minute or two.</span>}
      {info?.status === "failed" && <p className="text-[var(--semantic-error)]">{info.error}</p>}
      {(!info || info.status === "failed") && canTranscribe && (
        <button onClick={start} disabled={busy} className={LINK}>
          {busy ? "Starting…" : info ? "Try again" : "Transcribe"}
        </button>
      )}
      {info?.status === "completed" && (
        <div className="flex flex-col gap-1.5">
          {info.intent && (
            <span className="self-start rounded-full bg-[var(--surface-soft)] px-2.5 py-0.5 text-[12px] font-medium text-t-secondary">
              {INTENT_LABEL[info.intent]}
            </span>
          )}
          <p className="max-w-[60ch] text-t-secondary">{info.summary}</p>
          <button onClick={toggleText} className={`${LINK} self-start`}>
            {text === null ? "Show transcript" : "Hide transcript"}
          </button>
          {text !== null && (
            <pre className="max-w-[60ch] whitespace-pre-wrap font-sans text-[12px] text-t-secondary">
              {text || "No speech was detected."}
            </pre>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-[var(--semantic-error)]">{error}</p>}
    </div>
  );
}
