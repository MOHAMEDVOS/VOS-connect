import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, transcriptOf, type CampaignStat, type LeadStatus } from "../api";
import { useAuth } from "../auth";
import AudioPlayer from "../components/AudioPlayer";
import TranscriptPanel from "../components/TranscriptPanel";
import { useBulkDelete } from "../hooks/useBulkDelete";
import { useConfirm } from "../hooks/useConfirm";
import { useDebounced } from "../hooks/useDebounced";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
import { BulkActionBar } from "../components/ui/BulkActionBar";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import StatusPicker, { statusOptions } from "../components/ui/StatusPicker";
import {
  Card, Empty, ErrorNote, Spinner, SuccessNote, Td, Th, fmtDuration, fmtPhone, fmtWhen,
} from "../components/ui";

const SELECT = "rounded-lg border border-b-subtle bg-surface-card px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]";

export default function Recordings() {
  const { user } = useAuth();
  const [campaigns, setCampaigns] = useState<CampaignStat[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [status, setStatus] = useState("");
  const [kind, setKind] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());
  const [mutationError, setMutationError] = useState<string | null>(null);

  useEffect(() => {
    // Non-fatal: the dropdown just stays empty if this fails.
    api.campaignStats().then(setCampaigns).catch(() => {});
  }, []);

  const { data: rows, error: loadError, reload: load, setData } = useLoad(
    () => api.recordings({
      ...(campaignId ? { campaign_id: campaignId } : {}),
      ...(status ? { status } : {}),
      ...(kind ? { kind } : {}),
      ...(dateFrom ? { date_from: dateFrom } : {}),
      ...(dateTo ? { date_to: dateTo } : {}),
      ...(q ? { q } : {}),
    }),
    [campaignId, status, kind, dateFrom, dateTo, q]
  );
  const { data: customStatuses } = useLoad(() => api.leadStatuses(), []);
  const options = statusOptions(customStatuses ?? []);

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

  const [exporting, setExporting] = useState(false);
  const [exportedUrl, setExportedUrl] = useState<string | null>(null);

  async function exportToSheet() {
    setExporting(true);
    setExportedUrl(null);
    try {
      const { url } = await api.exportRecordingsToSheet({
        ...(campaignId ? { campaign_id: campaignId } : {}),
        ...(status ? { status } : {}),
        ...(kind ? { kind } : {}),
        ...(dateFrom ? { date_from: dateFrom } : {}),
        ...(dateTo ? { date_to: dateTo } : {}),
        ...(q ? { q } : {}),
      });
      setExportedUrl(url);
      window.open(url, "_blank", "noopener,noreferrer");
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : "Could not create the Google Sheet");
    } finally {
      setExporting(false);
    }
  }

  async function changeStatus(leadId: string, newStatus: LeadStatus) {
    try {
      await api.setLeadStatus(leadId, newStatus);
      // A lead can have several rows here (one per call/text) -- every row
      // sharing that lead_id must reflect the change, not just the one clicked.
      setData((prev) => prev?.map((r) => (r.lead_id === leadId ? { ...r, lead_status: newStatus } : r)) ?? prev);
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : "Could not update status");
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
          <select value={campaignId} onChange={(e) => setCampaignId(e.target.value)} className={SELECT}>
            <option value="">All campaigns</option>
            {campaigns.map((c) => (
              <option key={c.id} value={c.id}>{c.name}</option>
            ))}
          </select>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={SELECT}>
            <option value="">All statuses</option>
            {options.map((s) => (
              <option key={s} value={s}>{s[0].toUpperCase() + s.slice(1)}</option>
            ))}
          </select>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={SELECT}>
            <option value="">Calls & texts</option>
            <option value="call">Calls only</option>
            <option value="sms">Texts only</option>
          </select>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            aria-label="From date"
            className={SELECT}
          />
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            aria-label="To date"
            className={SELECT}
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search phone number"
            aria-label="Search by phone number"
            className={`${SELECT} w-48`}
          />
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={exportToSheet}
            disabled={exporting}
            className="rounded-full border border-b-subtle bg-surface-card px-3.5 py-1.5 text-sm font-medium text-t-secondary transition-colors hover:bg-[var(--hover-overlay)] disabled:opacity-60"
          >
            {exporting ? "Exporting…" : "Export to Google Sheets"}
          </button>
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
      {exportedUrl && (
        <SuccessNote message="Sheet has been exported." url={exportedUrl} linkLabel="Open sheet" />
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
                  <Th>Type</Th>
                  <Th>Length</Th>
                  <Th>Answered</Th>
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
                    <Td className="whitespace-nowrap text-t-muted">{fmtWhen(r.occurred_at)}</Td>
                    <Td>
                      <Link
                        to={`/leads/${r.lead_id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="tabular font-medium text-t-primary hover:underline"
                      >
                        {fmtPhone(r.phone_e164)}
                      </Link>
                    </Td>
                    <Td className="text-t-muted">{r.campaign_name}</Td>
                    <Td className="text-t-muted">{r.kind === "call" ? "Call" : "Text"}</Td>
                    <Td className="tabular">{fmtDuration(r.duration_seconds)}</Td>
                    <Td className="text-t-muted">
                      {r.was_answered === null ? "—" : r.was_answered ? "Yes" : "No"}
                    </Td>
                    <Td onClick={(e) => e.stopPropagation()}>
                      <StatusPicker value={r.lead_status} options={options} onChange={(s) => changeStatus(r.lead_id, s)} />
                    </Td>
                    <Td onClick={(e) => e.stopPropagation()}>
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
