import { useState } from "react";
import type { TranscriptInfo } from "../api";
import { useTranscriptState } from "../hooks/useTranscriptState";
import { LINK } from "./ui/styles";
import TranscriptReview from "./TranscriptReview";
import TranscriptText from "./TranscriptText";

/** Lead-page version: the review, plus a button that loads the full transcript on demand. */
export default function TranscriptPanel({
  contactId,
  initial,
  canTranscribe,
  audioUrl,
}: {
  contactId: string;
  initial: TranscriptInfo | null;
  canTranscribe: boolean;
  audioUrl: string;
}) {
  const t = useTranscriptState(contactId, initial, canTranscribe, audioUrl);
  const [shown, setShown] = useState(false);

  return (
    <div className="mt-2 flex flex-col gap-2">
      <TranscriptReview t={t} empty="No transcript yet." />
      {t.info?.status === "completed" && (
        <button onClick={() => setShown(!shown)} className={`${LINK} self-start`}>
          {shown ? "Hide transcript" : "Show transcript"}
        </button>
      )}
      {shown && (
        <div className="max-w-[60ch]">
          <TranscriptText contactId={contactId} audioUrl={audioUrl} />
        </div>
      )}
    </div>
  );
}
