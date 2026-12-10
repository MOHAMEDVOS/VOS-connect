import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage, transcriptOf, type LeadStatus } from "../api";
import { useAuth } from "../auth";
import AudioPlayer from "../components/AudioPlayer";
import TranscriptPanel from "../components/TranscriptPanel";
import { useBulkDelete } from "../hooks/useBulkDelete";
import { useConfirm } from "../hooks/useConfirm";
import { useDebounced } from "../hooks/useDebounced";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
import { useSheetExport } from "../hooks/useSheetExport";
import { useStatuses } from "../hooks/useStatuses";
import { BulkActionBar } from "../components/ui/BulkActionBar";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import DateRangePicker, { ALL_TIME, rangeParams, type Range } from "../components/DateRangePicker";
import SearchInput from "../components/ui/SearchInput";
import Select from "../components/ui/Select";
import SheetsExportButton from "../components/ui/SheetsExportButton";
import StatusPicker from "../components/ui/StatusPicker";
import {
  Card, Empty, ErrorNote, Spinner, SuccessNote, Td, Th, fmtDuration, fmtPhone, fmtWhen,
} from "../components/ui";

export default function Recordings() {
  const { user } = useAuth();
  const { data: campaignStats } = useLoad(() => api.campaignStats(), []);
  const campaigns = campaignStats ?? [];
  const [campaignId, setCampaignId] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [range, setRange] = useState<Range>(ALL_TIME);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [mutationError, setMutationError] = useState<string | null>(null);

  const filters = { campaign_id: campaignId, status, kind, ...rangeParams(range), q };
  const { data: rows, error: loadError, reload: load, setData } = useLoad(
    () => api.recordings(filters),
    [campaignId, status, kind, range.from, range.to, q]
  );
  const statuses = useStatuses();

  const ids = useMemo(() => (rows ?? []).map((r) => r.id), [rows]);
  const { selected, toggle, toggleAll, clear, allSelected } = useSelection(ids);

  const { confirm, dialogProps } = useConfirm();
  const { deleting, execute: deleteSelected } = useBulkDelete(
    api.bulkDeleteRecordings,
    (n) => `Delete ${n} call${n === 1 ? "" : "s"}? The lead itself stays -- only these call events are removed. This cannot be undone.`,
    setMutationError,
    (result) => {
      if (result.skipped.length > 0) {
        setMutationError(
          `${result.skipped.length} selected row${result.skipped.length === 1 ? "" : "s"} ` +
            `${result.skipped.length === 1 ? "is a text message" : "are text messages"}, which can't be deleted from here.`
        );
      }
      clear();
      load();
    },
    confirm
  );

  const sheet = useSheetExport(() => api.exportRecordingsToSheet(filters), setMutationError);

  async function changeStatus(leadId: string, newStatus: LeadStatus) {
    try {
      await api.setLeadStatus(leadId, newStatus);
      // A lead has one row per call/text here; update every row that shares it.
      setData((prev) => prev?.map((r) => (r.lead_id === leadId ? { ...r, lead_status: newStatus } : r)) ?? prev);
    } catch (e) {
      setMutationError(errorMessage(e, "Could not update status"));
    }
  }

  if (loadError) return <div><ErrorNote message={loadError} /></div>;

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Call History</h1>
      <p className="text-[14px] text-t-muted font-medium tracking-tight">
        Every call and text, across every campaign. Playback is authenticated — links are not shareable.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={campaignId}
            onChange={setCampaignId}
            ariaLabel="Campaign"
            className="w-44"
            options={[{ value: "", label: "All campaigns" }, ...campaigns.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <StatusPicker value={status} statuses={statuses} allLabel="All statuses" onChange={setStatus} className="w-44" />
          <Select
            value={kind}
            onChange={setKind}
            ariaLabel="Calls or texts"
            className="w-40"
            options={[
              { value: "", label: "Calls & texts" },
              { value: "call", label: "Calls only" },
              { value: "sms", label: "Texts only" },
            ]}
          />
          <DateRangePicker value={range} onChange={setRange} note={false} />
          <SearchInput value={search} onChange={setSearch} />
        </div>

        <div className="flex items-center gap-3">
          <SheetsExportButton onClick={sheet.run} exporting={sheet.exporting} />
          {rows && rows.length > 0 && (
            <button
              onClick={toggleAll}
              className="text-[13px] font-medium text-t-secondary hover:text-t-primary transition-colors"
            >
              {allSelected ? "Clear all" : "Select all"}
            </button>
          )}
          <BulkActionBar
            count={selected.size}
            onClear={clear}
            onDelete={() => deleteSelected([...selected])}
            deleting={deleting}
            noun="recording"
          />
        </div>
      </div>

      {mutationError && <ErrorNote message={mutationError} />}
      {sheet.url && (
        <SuccessNote message={sheet.message} url={sheet.url} linkLabel="Open sheet" />
      )}

      <Card className="overflow-hidden">
        {!rows ? (
          <div className="flex justify-center py-20"><Spinner size="lg" /></div>
        ) : rows.length === 0 ? (
          <Empty
            title="No calls or texts match"
            hint="Try widening the filters above."
          />
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <Th>When</Th>
                  <Th>Homeowner</Th>
                  <Th>Campaign</Th>
                  <Th>Call</Th>
                  <Th>Status</Th>
                  <Th>Recording</Th>
                  <Th>Transcript</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => toggle(r.id)}
                    className={`cursor-pointer transition-colors hover:bg-[var(--hover-overlay)] ${
                      selected.has(r.id) ? "bg-[var(--accent-muted)]" : ""
                    }`}
                  >
                    <Td className="whitespace-nowrap text-t-muted">
                      {fmtWhen(r.occurred_at).split(", ").map((part) => <div key={part}>{part}</div>)}
                    </Td>
                    <Td className="whitespace-nowrap">
                      <Link
                        to={`/leads/${r.lead_id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="tabular font-medium text-t-primary hover:underline"
                      >
                        {fmtPhone(r.phone_e164)}
                      </Link>
                    </Td>
                    <Td className="max-w-[120px] truncate text-t-muted" title={r.campaign_name}>{r.campaign_name}</Td>
                    <Td className="whitespace-nowrap">
                      {r.kind === "call" ? (
                        <>
                          <div className="tabular">{fmtDuration(r.duration_seconds)}</div>
                          <div className="text-[12px] text-t-muted">
                            {r.was_answered === null ? "unknown" : r.was_answered ? "answered" : "missed"}
                          </div>
                        </>
                      ) : (
                        <span className="text-t-muted">Text</span>
                      )}
                    </Td>
                    <Td onClick={(e) => e.stopPropagation()} className="whitespace-nowrap">
                      <StatusPicker value={r.lead_status} statuses={statuses} onChange={(s) => changeStatus(r.lead_id, s)} />
                    </Td>
                    <Td onClick={(e) => e.stopPropagation()} className="whitespace-nowrap">
                      {r.audio_url ? <AudioPlayer url={r.audio_url} /> : <span className="text-t-muted">—</span>}
                    </Td>
                    <Td onClick={(e) => e.stopPropagation()} className="min-w-[220px]">
                      {r.audio_url ? (
                        <TranscriptPanel contactId={r.id} initial={transcriptOf(r)}
                          canTranscribe={user?.role !== "member"} audioUrl={r.audio_url} />
                      ) : <span className="text-t-muted">—</span>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      <ConfirmDialog {...dialogProps} />
    </div>
  );
}
