import { useMemo, useState } from "react";
import { api, errorMessage } from "../api";
import { useAuth } from "../auth";
import CallRow, { CallTable } from "../components/CallRow";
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
import StatusPicker from "../components/StatusPicker";
import { Card } from "../components/ui/Card";
import { Empty } from "../components/ui/Empty";
import { ErrorNote, SuccessNote } from "../components/ui/Notes";
import { Spinner } from "../components/ui/Spinner";
import { PAGE_TITLE } from "../components/ui/styles";

export default function Recordings() {
  const { canEdit } = useAuth();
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

  // The leads sheet has no date or call/text filter.
  const sheet = useSheetExport(
    () => api.exportLeadsToSheet({ campaign_id: campaignId, status, q }),
    setMutationError
  );

  async function changeStatus(leadId: string, newStatus: string) {
    try {
      await api.setLeadStatus(leadId, newStatus);
      setData((prev) => prev?.map((r) => (r.lead_id === leadId ? { ...r, lead_status: newStatus } : r)) ?? prev);
    } catch (e) {
      setMutationError(errorMessage(e, "Could not update status"));
    }
  }

  if (loadError) return <div><ErrorNote message={loadError} /></div>;

  return (
    <div className="flex flex-col gap-5">
      <h1 className={PAGE_TITLE}>Leads</h1>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={campaignId}
            onChange={setCampaignId}
            ariaLabel="Campaign"
            className="w-44"
            options={[{ value: "", label: "All campaigns" }, ...campaigns.map((c) => ({ value: c.id, label: c.name }))]}
          />
          <StatusPicker value={status} statuses={statuses} allLabel="All statuses" ariaLabel="Filter by status" onChange={setStatus} className="w-44" />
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
          <SheetsExportButton onClick={sheet.run} exporting={sheet.exporting} label="Export to Google Sheets" />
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
          <div className="@container max-h-[68vh] overflow-auto">
            <CallTable allSelected={allSelected} onToggleAll={toggleAll}>
            {rows.map((r) => (
              <CallRow
                key={r.id}
                call={r}
                statuses={statuses}
                canTranscribe={canEdit}
                selected={selected.has(r.id)}
                onToggle={() => toggle(r.id)}
                onStatus={(s) => changeStatus(r.lead_id, s)}
              />
            ))}
            </CallTable>
          </div>
        )}
      </Card>
      <ConfirmDialog {...dialogProps} />
    </div>
  );
}
