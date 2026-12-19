import type { TranscriptState } from "../hooks/useTranscriptState";
import { INTENT_LABEL, transcriptStatusLine } from "../lib/transcript";
import { Pill } from "./ui/Pill";
import SummaryText from "./SummaryText";
import TranscribeButton from "./TranscribeButton";

const ERROR = "text-[var(--semantic-error)]";

/** The AI's read of one call: intent, summary, progress or failure, and the Transcribe button. */
export default function TranscriptReview({ t, empty }: { t: TranscriptState; empty: string }) {
  const { info } = t;
  const line = transcriptStatusLine(info);
  return (
    <div className="flex flex-col gap-2 text-[13px]">
      {info?.status === "completed" && (
        <>
          {info.intent && <span className="self-start"><Pill>{INTENT_LABEL[info.intent]}</Pill></span>}
          {info.summary && <SummaryText text={info.summary} />}
        </>
      )}
      {line && <p className={info?.status === "failed" ? ERROR : "text-t-secondary"}>{line}</p>}
      {t.error && <p className={ERROR}>{t.error}</p>}
      {!info && <p className="text-t-secondary">{empty}</p>}
      <TranscribeButton t={t} className="self-start" />
    </div>
  );
}
