import { useEffect, useState } from "react";
import { api, errorMessage, type TranscriptInfo } from "../api";
import { canStartTranscript, isProcessing } from "../lib/transcript";

export type TranscriptState = ReturnType<typeof useTranscriptState>;

/** Status, polling and the start action for one call's transcript. `canStart` is whether the Transcribe button belongs. */
export function useTranscriptState(contactId: string, initial: TranscriptInfo | null, canTranscribe: boolean, audioUrl?: string) {
  const [info, setInfo] = useState<TranscriptInfo | null>(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const processing = isProcessing(info);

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

  return { info, busy, error, processing, start, canStart: canStartTranscript(info, canTranscribe, audioUrl) };
}
