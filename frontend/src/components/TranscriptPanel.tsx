import { useEffect, useState, type MouseEvent, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { api, errorMessage, type Intent, type TranscriptInfo } from "../api";
import { useAudioElement } from "../lib/audioRegistry";
import { Cell } from "./ui";
import TranscriptBox from "./TranscriptBox";
import TranscriptText from "./TranscriptText";

const INTENT_LABEL: Record<Intent, string> = {
  interested: "Interested",
  not_interested: "Not interested",
  wrong_number: "Wrong number",
  callback_requested: "Callback requested",
  unclear: "Unclear",
};

const LINK = "text-[12px] font-medium text-t-secondary hover:text-t-primary hover:underline disabled:opacity-50";

/** One call's transcript state: loads what the list had, polls while a job runs, starts a job. */
function useTranscriptState(contactId: string, initial: TranscriptInfo | null) {
  const [info, setInfo] = useState<TranscriptInfo | null>(initial);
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

  return { info, busy, error, processing, start };
}

/** The AI's read of the call: what it was about, and the intent. */
function AiReview({ info }: { info: TranscriptInfo | null }): ReactNode {
  if (info?.status === "processing") return <span className="text-t-secondary">Transcribing… 1–2 min</span>;
  if (info?.status === "failed") return <p className="text-[var(--semantic-error)]">{info.error}</p>;
  if (info?.status === "completed") {
    return (
      <div className="flex max-w-[320px] flex-col gap-1">
        {info.intent && (
          <span className="self-start rounded-full bg-[var(--surface-soft)] px-2.5 py-0.5 text-[12px] font-medium text-t-secondary">
            {INTENT_LABEL[info.intent]}
          </span>
        )}
        <p className="text-[13px] leading-relaxed text-t-secondary">{info.summary}</p>
      </div>
    );
  }
  return <span className="text-t-secondary">—</span>;
}

/** Table cells for one call: the AI review, then the full transcript shown straight away. */
export function TranscriptCells({
  contactId,
  initial,
  canTranscribe,
  audioUrl,
  stop,
}: {
  contactId: string;
  initial: TranscriptInfo | null;
  canTranscribe: boolean;
  audioUrl: string;
  stop: (e: MouseEvent) => void;
}) {
  const { info, busy, error, processing, start } = useTranscriptState(contactId, initial);
  const [expanded, setExpanded] = useState(false);
  return (
    <>
      <Cell className="min-w-[240px] max-w-[320px]" onClick={stop}>
        <AiReview info={info} />
      </Cell>
      <Cell onClick={stop} className="min-w-[160px] align-top">
        {info?.status === "completed" && (
          <div className="w-[460px] max-w-full">
            <TranscriptText contactId={contactId} audioUrl={audioUrl}
              maxHeight={expanded ? "max-h-none" : "max-h-[72px]"} />
            <button
              onClick={() => setExpanded(!expanded)}
              aria-label={expanded ? "Collapse transcript" : "Expand transcript"}
              aria-expanded={expanded}
              className="mt-1 flex w-full justify-center text-t-secondary hover:text-t-primary"
            >
              <ChevronDown size={16} className={`transition-transform ${expanded ? "rotate-180" : ""}`} />
            </button>
          </div>
        )}
        {!processing && (!info || info.status === "failed") && canTranscribe && (
          <button onClick={start} disabled={busy} className={LINK}>
            {busy ? "Starting…" : info ? "Try again" : "Transcribe"}
          </button>
        )}
        {error && <p className="text-[var(--semantic-error)]">{error}</p>}
      </Cell>
    </>
  );
}

/** Per-call transcript for the lead page: review, button, then the text under it. */
export default function TranscriptPanel({
  contactId,
  initial,
  canTranscribe,
  audioUrl,
}: {
  contactId: string;
  initial: TranscriptInfo | null;
  canTranscribe: boolean;
  audioUrl?: string;
}) {
  const { info, busy, error, start } = useTranscriptState(contactId, initial);
  const [detail, setDetail] = useState<TranscriptInfo | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const audioEl = useAudioElement(audioUrl);

  async function toggleText() {
    if (detail !== null) return setDetail(null);
    try {
      setDetail(await api.transcript(contactId));
    } catch (e) {
      setLoadError(errorMessage(e, "Could not load the transcript"));
    }
  }

  return (
    <div className="mt-2 flex flex-col gap-2 text-[13px]">
      <AiReview info={info} />
      {(!info || info.status === "failed") && canTranscribe && (
        <button onClick={start} disabled={busy} className={`${LINK} self-start`}>
          {busy ? "Starting…" : info ? "Try again" : "Transcribe"}
        </button>
      )}
      {info?.status === "completed" && (
        <button onClick={toggleText} className={`${LINK} self-start`}>
          {detail === null ? "Show transcript" : "Hide transcript"}
        </button>
      )}
      {detail !== null && (
        <div className="max-w-[60ch]">
          <TranscriptBox words={detail.words} audioEl={audioEl} fallbackText={detail.transcript ?? ""} />
        </div>
      )}
      {(error || loadError) && <p className="text-[var(--semantic-error)]">{error || loadError}</p>}
    </div>
  );
}
