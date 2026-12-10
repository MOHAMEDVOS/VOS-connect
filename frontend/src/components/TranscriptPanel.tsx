import { useEffect, useState } from "react";
import { api, errorMessage, type Intent, type TranscriptInfo } from "../api";
import { useAudioElement } from "../lib/audioRegistry";
import TranscriptBox from "./TranscriptBox";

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
  audioUrl,
  onReadFull,
  reading = false,
}: {
  contactId: string;
  initial: TranscriptInfo | null;
  canTranscribe: boolean;
  /** When set, the full text is shown by the caller (e.g. a row underneath) instead of here. */
  onReadFull?: () => void;
  reading?: boolean;
  audioUrl?: string;
}) {
  const [info, setInfo] = useState<TranscriptInfo | null>(initial);
  const [detail, setDetail] = useState<TranscriptInfo | null>(null);
  const audioEl = useAudioElement(audioUrl);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const processing = info?.status === "processing";

  useEffect(() => {
    if (!processing) return;
    const t = setInterval(() => {
      api.transcript(contactId)
        .then((next) => {
          setInfo(next);
          setError(null);
        })
        .catch((e) => setError(errorMessage(e, "Could not check the transcript")));
    }, 4000);
    return () => clearInterval(t);
  }, [processing, contactId]);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      setInfo(await api.transcribe(contactId));
    } catch (e) {
      setError(errorMessage(e, "Could not start the transcript"));
    } finally {
      setBusy(false);
    }
  }

  async function toggleText() {
    if (detail !== null) return setDetail(null);
    try {
      setDetail(await api.transcript(contactId));
    } catch (e) {
      setError(errorMessage(e, "Could not load the transcript"));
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
          <p className={onReadFull ? "line-clamp-2 text-t-secondary" : "max-w-[60ch] text-t-secondary"}>{info.summary}</p>
          <button onClick={onReadFull ?? toggleText} className={`${LINK} self-start`}>
            {(onReadFull ? reading : detail !== null) ? "Hide transcript" : "Show transcript"}
          </button>
          {!onReadFull && detail !== null && (
            <div className="max-w-[60ch]">
              <TranscriptBox words={detail.words} audioEl={audioEl} fallbackText={detail.transcript ?? ""} />
            </div>
          )}
        </div>
      )}
      {error && <p className="mt-1 text-[var(--semantic-error)]">{error}</p>}
    </div>
  );
}
