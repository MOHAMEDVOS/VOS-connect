import { useMemo, useState } from "react";
import { api, errorMessage, type LeadStatus } from "../api";
import { useAuth } from "../auth";
import CallRow from "../components/CallRow";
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
import { Card, Empty, ErrorNote, Spinner, SuccessNote } from "../components/ui";

const HEAD =
  "sticky top-0 z-30 border-b border-b-subtle bg-surface-card px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-t-secondary whitespace-nowrap";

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
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Call History</h1>
        <p className="mt-3 text-[14px] text-t-muted font-medium tracking-tight">
          Every call and text, across every campaign. Playback is authenticated — links are not shareable.
        </p>
      </div>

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
          {rows && <span className="tabular text-[13px] text-t-secondary">{rows.length} {rows.length === 1 ? "item" : "items"}</span>}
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
          <div className="max-h-[68vh] overflow-auto">
            <table className="w-full table-fixed border-collapse text-t-primary">
              <colgroup>
                <col className="w-10" />
                <col className="w-[140px]" />
                <col className="w-[230px]" />
                <col className="w-[150px]" />
                <col className="w-[200px]" />
                <col className="w-[110px]" />
                <col />
                <col className="w-[110px]" />
                <col className="w-[160px]" />
                <col className="w-10" />
              </colgroup>
              <thead>
                <tr>
                  <th className={HEAD}>
                    <input
                      type="checkbox"
                      checked={allSelected}
                      onChange={toggleAll}
                      aria-label="Select all calls"
                      className="h-4 w-4 cursor-pointer"
                    />
                  </th>
                  <th className={HEAD}>Date &amp; time</th>
                  <th className={HEAD}>Caller</th>
                  <th className={HEAD}>Outcome</th>
                  <th className={HEAD}>Lead status</th>
                  <th className={HEAD}>Recording</th>
                  <th className={HEAD}>AI summary</th>
                  <th className={HEAD}>Transcript</th>
                  <th className={HEAD}>Campaign</th>
                  <th className={HEAD} aria-label="Details" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <CallRow
                    key={r.id}
                    call={r}
                    statuses={statuses}
                    canTranscribe={user?.role !== "member"}
                    selected={selected.has(r.id)}
                    onToggle={() => toggle(r.id)}
                    onStatus={(s) => changeStatus(r.lead_id, s)}
                  />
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
