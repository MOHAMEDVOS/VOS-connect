import { useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Download } from "lucide-react";
import { fetchBlob, type LeadStatus, type Recording, type TranscriptInfo } from "../api";
import type { Statuses } from "../hooks/useStatuses";
import { useTranscriptState, type TranscriptState } from "../hooks/useTranscriptState";
import { fmtDuration, fmtPhone, fmtWhen } from "../lib/format";
import { INTENT_LABEL, transcriptOf, transcriptStatusLine } from "../lib/transcript";
import { Pill } from "./ui/Pill";
import { SMALL_LABEL } from "./ui/styles";
import { Th } from "./ui/Table";
import StatusPicker from "./ui/StatusPicker";
import RingPlayer from "./RingPlayer";
import TranscribeButton from "./TranscribeButton";
import DetailColumns from "./DetailColumns";
import TextDetail from "./TextDetail";
import TranscriptReview from "./TranscriptReview";
import TranscriptText from "./TranscriptText";

const TD = "px-3 py-2 align-middle text-[13px]";

const COLUMNS: { width: string; head: string | null; srOnly?: boolean }[] = [
  { width: "w-10", head: null },
  { width: "w-[140px]", head: "Date & time" },
  { width: "w-[230px]", head: "Caller" },
  { width: "w-[150px]", head: "Outcome" },
  { width: "w-[200px]", head: "Lead status" },
  { width: "w-[110px]", head: "Recording" },
  { width: "", head: "AI summary" },
  { width: "w-[110px]", head: "Transcript" },
  { width: "w-[160px]", head: "Campaign" },
  { width: "w-10", head: "Details", srOnly: true },
];

export function CallTable({
  allSelected,
  onToggleAll,
  children,
}: {
  allSelected: boolean;
  onToggleAll: () => void;
  children: ReactNode;
}) {
  return (
    <table className="w-full min-w-[1480px] table-fixed border-collapse text-t-primary">
      <colgroup>
        {COLUMNS.map((c, i) => (
          <col key={i} className={c.width || undefined} />
        ))}
      </colgroup>
      <thead>
        <tr>
          {COLUMNS.map((c, i) => (
            <Th key={i} dense>
              {c.srOnly ? (
                <span className="sr-only">{c.head}</span>
              ) : c.head === null ? (
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleAll}
                  aria-label="Select all calls"
                  className="h-4 w-4 cursor-pointer"
                />
              ) : (
                c.head
              )}
            </Th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function outcome(c: Recording): string {
  if (c.kind === "sms") return "Text";
  const result = c.was_answered === null ? "Unknown" : c.was_answered ? "Answered" : "Missed";
  return `${result} · ${fmtDuration(c.duration_seconds)}`;
}

/** One line of the AI summary; the full text is in the detail row. */
function SummaryCell({ info }: { info: TranscriptInfo | null }): ReactNode {
  if (info?.status === "completed") {
    return (
      <div className="flex min-w-0 items-center gap-2">
        {info.intent && <Pill className="shrink-0">{INTENT_LABEL[info.intent]}</Pill>}
        <span className="min-w-0 truncate text-t-secondary" title={info.summary ?? undefined}>{info.summary}</span>
      </div>
    );
  }
  const line = transcriptStatusLine(info);
  if (info?.status === "failed") return <span className="block truncate text-[var(--semantic-error)]" title={line ?? undefined}>{line}</span>;
  if (line) return <span className="text-t-secondary">{line}</span>;
  return <span className="text-t-secondary">—</span>;
}

function recordingName(c: Recording): string {
  return `${c.campaign_name} - ${fmtPhone(c.phone_e164)}.mp3`.replace(/[\\/:*?"<>|]/g, "");
}

async function downloadRecording(url: string, filename: string): Promise<void> {
  const href = URL.createObjectURL(await fetchBlob(url));
  const a = Object.assign(document.createElement("a"), { href, download: filename });
  a.click();
  URL.revokeObjectURL(href);
}

function DownloadButton({ url, filename }: { url: string; filename: string }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const save = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await downloadRecording(url, filename);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <button
      type="button"
      onClick={save}
      disabled={busy}
      aria-label="Download recording"
      title={failed ? "Download failed. Try again." : "Download recording"}
      className={`flex h-7 w-7 items-center justify-center rounded-md hover:bg-[var(--hover-overlay)] disabled:opacity-50 ${
        failed ? "text-[var(--semantic-error)]" : "text-t-secondary hover:text-t-primary"
      }`}
    >
      <Download size={14} />
    </button>
  );
}

interface CallRowProps {
  call: Recording;
  statuses: Statuses;
  canTranscribe: boolean;
  selected: boolean;
  onToggle: () => void;
  onStatus: (status: LeadStatus) => void;
}

/** One call as a table row. Clicking anywhere on the row opens or closes the detail below; the checkbox selects it. */
export default function CallRow({ call, statuses, canTranscribe, selected, onToggle, onStatus }: CallRowProps) {
  const [open, setOpen] = useState(false);
  const t = useTranscriptState(call.id, transcriptOf(call), canTranscribe, call.audio_url);
  const { info, processing } = t;
  const stop = (e: MouseEvent) => e.stopPropagation();
  const toggleOpen = (e: MouseEvent) => {
    e.stopPropagation();
    setOpen(!open);
  };
  const caller = call.caller_name || fmtPhone(call.phone_e164);

  return (
    <>
      <tr
        onClick={() => setOpen(!open)}
        className={`cursor-pointer border-b border-b-subtle transition-colors hover:bg-[var(--hover-overlay)] ${
          selected ? "bg-[var(--accent-muted)]" : ""
        }`}
      >
        <td className={`${TD} w-10`} onClick={stop}>
          <input
            type="checkbox"
            checked={selected}
            onChange={onToggle}
            aria-label={`Select call from ${caller}`}
            className="h-4 w-4 cursor-pointer"
          />
        </td>
        <td className={`${TD} tabular whitespace-nowrap text-t-secondary`}>{fmtWhen(call.occurred_at)}</td>
        <td className={`${TD} min-w-0`}>
          <div className="flex min-w-0 items-baseline gap-2">
            <Link to={`/leads/${call.lead_id}`} onClick={stop} className="min-w-0 truncate font-semibold hover:underline">
              {caller}
            </Link>
            {call.caller_name && (
              <span className="tabular shrink-0 text-[12px] text-t-secondary">{fmtPhone(call.phone_e164)}</span>
            )}
          </div>
        </td>
        <td className={`${TD} whitespace-nowrap tabular text-t-secondary`}>{outcome(call)}</td>
        <td className={TD}>
          <div onClick={stop}>
            <StatusPicker value={call.lead_status} statuses={statuses} onChange={onStatus} className="w-full" />
          </div>
        </td>
        <td className={`${TD} whitespace-nowrap`}>
          {call.audio_url ? (
            <div className="flex w-max items-center gap-1.5" onClick={stop}>
              <RingPlayer url={call.audio_url} />
              <DownloadButton url={call.audio_url} filename={recordingName(call)} />
            </div>
          ) : (
            <span className="text-t-secondary">—</span>
          )}
        </td>
        <td className={`${TD} min-w-0`}>
          <SummaryCell info={info} />
        </td>
        <td className={`${TD} whitespace-nowrap`}>
          {info?.status === "completed" && <span className="text-t-secondary">Ready</span>}
          {processing && <span className="text-t-secondary">Working…</span>}
          <span onClick={stop}><TranscribeButton t={t} /></span>
          {!info && !t.canStart && <span className="text-t-secondary">—</span>}
        </td>
        <td className={`${TD} min-w-0 truncate text-t-secondary`} title={call.campaign_name}>
          {call.campaign_name}
        </td>
        <td className={`${TD} w-10`}>
          <button
            type="button"
            onClick={toggleOpen}
            aria-expanded={open}
            aria-label={open ? "Collapse call" : "Expand call"}
            className="flex h-7 w-7 items-center justify-center rounded-md text-t-secondary hover:bg-[var(--hover-overlay)] hover:text-t-primary"
          >
            <ChevronDown size={16} className={`transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
        </td>
      </tr>
      {open && (
        <tr className="border-b border-b-subtle bg-[var(--hover-overlay)]">
          <td colSpan={COLUMNS.length} className="py-4">
            {/* the table scrolls sideways; pin the detail to the visible width so its right edge is the screen's */}
            <div className="sticky left-0 box-border w-[100cqw] px-4">
              <CallDetail call={call} t={t} />
            </div>
          </td>
        </tr>
      )}
    </>
  );
}

/** The transcript here follows the row's player. */
function CallDetail({ call, t }: { call: Recording; t: TranscriptState }) {
  if (call.kind === "sms") return <TextDetail call={call} />;
  return (
    <DetailColumns
      summary={
        <>
          <span className={SMALL_LABEL}>Summary</span>
          <TranscriptReview t={t} empty="No transcript yet." />
        </>
      }
      aside={
        t.info?.status === "completed" && call.audio_url ? (
          <TranscriptText contactId={call.id} audioUrl={call.audio_url} maxHeight="max-h-[200px]" />
        ) : null
      }
    />
  );
}
