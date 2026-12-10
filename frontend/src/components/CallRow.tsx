import { useState, type MouseEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { ChevronDown, Download } from "lucide-react";
import { transcriptOf, type LeadStatus, type Recording, type TranscriptInfo } from "../api";
import type { Statuses } from "../hooks/useStatuses";
import RingPlayer from "./RingPlayer";
import { INTENT_LABEL, useTranscriptState } from "./TranscriptPanel";
import TranscriptText from "./TranscriptText";
import { fmtDuration, fmtPhone, fmtWhen } from "./ui";
import StatusPicker from "./ui/StatusPicker";
import { downloadRecording } from "../hooks/useRecording";

/** Number of columns in the Leads table; the detail row spans all of them. */
export const CALL_COLUMNS = 10;

const TD = "px-3 py-2 align-middle text-[13px]";
const LINK = "text-[12px] font-medium text-t-secondary hover:text-t-primary hover:underline disabled:opacity-50";
const LABEL = "text-[11px] font-semibold uppercase tracking-[0.08em] text-t-muted";

function outcome(c: Recording): string {
  if (c.kind === "sms") return "Text";
  const result = c.was_answered === null ? "Unknown" : c.was_answered ? "Answered" : "Missed";
  return `${result} · ${fmtDuration(c.duration_seconds)}`;
}

/** One line of the AI summary: intent chip, then the summary cut to fit. The full text is in the detail row. */
function SummaryCell({ info, processing }: { info: TranscriptInfo | null; processing: boolean }): ReactNode {
  if (info?.status === "completed") {
    return (
      <div className="flex min-w-0 items-center gap-2">
        {info.intent && (
          <span className="shrink-0 rounded-full bg-[var(--surface-soft)] px-2 py-0.5 text-[11px] font-medium text-t-secondary">
            {INTENT_LABEL[info.intent]}
          </span>
        )}
        <span className="min-w-0 truncate text-t-secondary" title={info.summary ?? undefined}>{info.summary}</span>
      </div>
    );
  }
  if (processing) return <span className="text-t-secondary">Transcribing…</span>;
  if (info?.status === "failed") return <span className="block truncate text-[var(--semantic-error)]" title={info.error ?? undefined}>{info.error}</span>;
  return <span className="text-t-secondary">—</span>;
}

/** "Campaign - (555) 123-4567.mp3", with characters a file name can't hold removed. */
function recordingName(c: Recording): string {
  return `${c.campaign_name} - ${fmtPhone(c.phone_e164)}.mp3`.replace(/[\\/:*?"<>|]/g, "");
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

/** One call as a single thin table row. Clicking the row selects it, the ring button plays the call,
 *  and the arrow opens the detail below. */
export default function CallRow({ call, statuses, canTranscribe, selected, onToggle, onStatus }: CallRowProps) {
  const [open, setOpen] = useState(false);
  const { info, busy, error, processing, start } = useTranscriptState(call.id, transcriptOf(call));
  const stop = (e: MouseEvent) => e.stopPropagation();
  const toggleOpen = (e: MouseEvent) => {
    e.stopPropagation();
    setOpen(!open);
  };
  const canStart = !!call.audio_url && canTranscribe && (!info || info.status === "failed");
  const caller = call.caller_name || fmtPhone(call.phone_e164);

  return (
    <>
      <tr
        onClick={onToggle}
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
        <td className={`${TD} min-w-0`} onClick={stop}>
          <div className="flex min-w-0 items-baseline gap-2">
            <Link to={`/leads/${call.lead_id}`} className="min-w-0 truncate font-semibold hover:underline">
              {caller}
            </Link>
            {call.caller_name && (
              <span className="tabular shrink-0 text-[12px] text-t-secondary">{fmtPhone(call.phone_e164)}</span>
            )}
          </div>
        </td>
        <td className={`${TD} whitespace-nowrap tabular text-t-secondary`}>{outcome(call)}</td>
        <td className={TD} onClick={stop}>
          <StatusPicker value={call.lead_status} statuses={statuses} onChange={onStatus} className="w-full" />
        </td>
        <td className={`${TD} whitespace-nowrap`} onClick={stop}>
          {call.audio_url ? (
            <div className="flex items-center gap-1.5">
              <RingPlayer url={call.audio_url} />
              <DownloadButton url={call.audio_url} filename={recordingName(call)} />
            </div>
          ) : (
            <span className="text-t-secondary">—</span>
          )}
        </td>
        <td className={`${TD} min-w-0`}>
          <SummaryCell info={info} processing={processing} />
        </td>
        <td className={`${TD} whitespace-nowrap`} onClick={stop}>
          {info?.status === "completed" && <span className="text-t-secondary">Ready</span>}
          {processing && <span className="text-t-secondary">Working…</span>}
          {canStart && (
            <button type="button" onClick={start} disabled={busy} className={LINK}>
              {busy ? "Starting…" : info ? "Try again" : "Transcribe"}
            </button>
          )}
          {!info && !canStart && <span className="text-t-secondary">—</span>}
        </td>
        <td className={`${TD} min-w-0 truncate text-t-secondary`} title={call.campaign_name}>
          {call.campaign_name}
        </td>
        <td className={`${TD} w-10`} onClick={stop}>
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
          <td colSpan={CALL_COLUMNS} className="px-4 py-4">
            <CallDetail call={call} info={info} processing={processing} error={error} busy={busy} canStart={canStart} onStart={start} />
          </td>
        </tr>
      )}
    </>
  );
}

/** What does not fit on the row: the full summary beside the transcript, which follows the row's player. */
function CallDetail({
  call,
  info,
  processing,
  error,
  busy,
  canStart,
  onStart,
}: {
  call: Recording;
  info: TranscriptInfo | null;
  processing: boolean;
  error: string | null;
  busy: boolean;
  canStart: boolean;
  onStart: () => void;
}) {
  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <div className="flex flex-col gap-2">
          <span className={LABEL}>Summary</span>
          {info?.status === "completed" && info.summary && (
            <p className="text-[13px] leading-relaxed text-t-secondary">{info.summary}</p>
          )}
          {processing && <p className="text-[13px] text-t-secondary">Transcribing… 1–2 min</p>}
          {info?.status === "failed" && <p className="text-[13px] text-[var(--semantic-error)]">{info.error}</p>}
          {error && <p className="text-[13px] text-[var(--semantic-error)]">{error}</p>}
          {!info && !processing && <p className="text-[13px] text-t-secondary">No transcript yet.</p>}
          {canStart && (
            <button type="button" onClick={onStart} disabled={busy} className={`${LINK} self-start`}>
              {busy ? "Starting…" : info ? "Try again" : "Transcribe"}
            </button>
          )}
        </div>
        <div className="min-w-0">
          {info?.status === "completed" && call.audio_url && (
            <TranscriptText contactId={call.id} audioUrl={call.audio_url} maxHeight="max-h-[200px]" />
          )}
        </div>
    </div>
  );
}
