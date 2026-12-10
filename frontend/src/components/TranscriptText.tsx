import { api } from "../api";
import { useLoad } from "../hooks/useLoad";
import { useAudioElement } from "../lib/audioRegistry";
import { ErrorNote, Spinner } from "./ui";
import TranscriptBox from "./TranscriptBox";

/** The full transcript text, with the word being spoken followed in the call's player. */
export default function TranscriptText({
  contactId,
  audioUrl,
  maxHeight,
}: {
  contactId: string;
  audioUrl: string;
  maxHeight?: string;
}) {
  const { data, error } = useLoad(() => api.transcript(contactId), [contactId]);
  const audioEl = useAudioElement(audioUrl);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Spinner />;
  return (
    <TranscriptBox words={data.words} audioEl={audioEl} fallbackText={data.transcript ?? ""} maxHeight={maxHeight} />
  );
}
