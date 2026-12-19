import { Link } from "react-router-dom";
import { api, type Recording } from "../api";
import { useLoad } from "../hooks/useLoad";
import { INTENT_LABEL } from "../lib/transcript";
import { ErrorNote } from "./ui/Notes";
import { Pill } from "./ui/Pill";
import { Spinner } from "./ui/Spinner";
import { SMALL_LABEL } from "./ui/styles";
import DetailColumns from "./DetailColumns";
import SummaryText from "./SummaryText";
import TextThread from "./TextThread";

/** An expanded text row: the lead's AI summary (from its latest summarised call) on the left, the conversation on the right. */
export default function TextDetail({ call }: { call: Recording }) {
  const { data, error } = useLoad(() => api.lead(call.lead_id), [call.lead_id]);
  if (error) return <ErrorNote message={error} />;
  if (!data) return <Spinner />;
  const texts = data.contacts.filter((c) => c.kind === "sms").reverse();
  const reviewed = data.contacts.find((c) => c.kind === "call" && c.transcript_status === "completed" && c.summary);
  return (
    <DetailColumns
      summary={
        <>
          <span className={SMALL_LABEL}>Summary</span>
          {reviewed?.summary ? (
            <>
              {reviewed.intent && <span className="self-start"><Pill>{INTENT_LABEL[reviewed.intent]}</Pill></span>}
              <SummaryText text={reviewed.summary} />
            </>
          ) : (
            <p className="text-[13px] text-t-secondary">No AI summary: texts are not summarised, and this lead has no summarised call.</p>
          )}
        </>
      }
      aside={
        <>
          <div className="flex items-baseline justify-between">
            <span className={SMALL_LABEL}>Conversation</span>
            <Link to={`/leads/${call.lead_id}`} className="text-[12px] font-medium text-t-secondary hover:text-t-primary hover:underline">
              Open lead
            </Link>
          </div>
          <TextThread texts={texts} currentId={call.id} />
        </>
      }
    />
  );
}
