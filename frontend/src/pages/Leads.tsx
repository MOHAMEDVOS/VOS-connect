import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type LeadStatus } from "../api";
import { useBulkDelete } from "../hooks/useBulkDelete";
import { useConfirm } from "../hooks/useConfirm";
import { useDebounced } from "../hooks/useDebounced";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
import { BulkActionBar } from "../components/ui/BulkActionBar";
import { ConfirmDialog } from "../components/ui/ConfirmDialog";
import SheetsExportButton from "../components/ui/SheetsExportButton";
import StatusPicker, { statusOptions } from "../components/ui/StatusPicker";
import {
  Card, Empty, ErrorNote, Spinner, SuccessNote, Td, Th, fmtPhone, fmtWhen,
} from "../components/ui";

export default function Leads() {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const campaignId = params.get("campaign_id") ?? undefined;

  const [mutationError, setMutationError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const q = useDebounced(search.trim());

  const { data: rows, error: loadError, reload: load, setData } = useLoad(
    () => api.leads({
      ...(status ? { status } : {}),
      ...(campaignId ? { campaign_id: campaignId } : {}),
      ...(q ? { q } : {}),
    }),
    [status, campaignId, q]
  );
  const { data: customStatuses } = useLoad(() => api.leadStatuses(), []);
  const options = statusOptions(customStatuses ?? []);

  const ids = useMemo(() => (rows ?? []).map((l) => l.id), [rows]);
  const { selected, toggle, toggleAll, clear, allSelected } = useSelection(ids);

  const { confirm, dialogProps } = useConfirm();
  const { deleting, execute: deleteSelected } = useBulkDelete(
    api.bulkDeleteLeads,
    (n) => `Delete ${n} lead${n === 1 ? "" : "s"}? This permanently removes their call and text history. This cannot be undone.`,
    setMutationError,
    () => {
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
      const { url } = await api.exportLeadsToSheet({
        ...(status ? { status } : {}),
        ...(campaignId ? { campaign_id: campaignId } : {}),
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
      setData((prev) => prev?.map((r) => (r.id === leadId ? { ...r, status: newStatus } : r)) ?? prev);
    } catch (e) {
      setMutationError(e instanceof Error ? e.message : "Could not update status");
    }
  }

  if (loadError) return <div><ErrorNote message={loadError} /></div>;

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Leads</h1>
      <p className="text-[14px] text-t-muted font-medium tracking-tight">
        Every homeowner who contacted a tracking number.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusPicker
            value={status}
            options={options}
            customStatuses={customStatuses}
            allLabel="All statuses"
            onChange={(s) => {
              const next = new URLSearchParams(params);
              s ? next.set("status", s) : next.delete("status");
              setParams(next, { replace: true });
            }}
          />
        </div>

        <div className="flex items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search phone number"
            aria-label="Search by phone number"
            className="w-48 rounded-lg border border-b-subtle bg-surface-card px-3 py-1.5 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]"
          />
          <SheetsExportButton onClick={exportToSheet} exporting={exporting} />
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
            noun="lead"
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
            title="No leads here yet"
            hint="Leads appear the moment a homeowner calls or texts a tracking number."
          />
        ) : (
          <div className="max-h-[65vh] overflow-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <Th>Homeowner</Th>
                  <Th>Campaign</Th>
                  <Th>Contacts</Th>
                  <Th>First contact</Th>
                  <Th>Last contact</Th>
                  <Th>Status</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr
                    key={l.id}
                    onClick={() => toggle(l.id)}
                    className={`cursor-pointer transition-colors hover:bg-[var(--hover-overlay)] ${
                      selected.has(l.id) ? "bg-[var(--accent-muted)]" : ""
                    }`}
                  >
                    <Td>
                      <Link
                        to={`/leads/${l.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="tabular font-medium text-t-primary hover:underline"
                      >
                        {fmtPhone(l.phone_e164)}
                      </Link>
                      {l.needs_attention && (
                        <span
                          className="ml-2 inline-block h-2 w-2 rounded-full align-middle"
                          style={{ background: "var(--semantic-error)" }}
                          aria-label="Needs attention"
                          title="Needs attention"
                        />
                      )}
                    </Td>
                    <Td className="text-t-muted">{l.campaign_name}</Td>
                    <Td className="tabular text-t-muted">
                      {l.call_count} call{l.call_count === 1 ? "" : "s"} ·{" "}
                      {l.sms_count} text{l.sms_count === 1 ? "" : "s"}
                    </Td>
                    <Td className="text-t-muted">{fmtWhen(l.first_contact_at)}</Td>
                    <Td className="text-t-muted">{fmtWhen(l.last_contact_at)}</Td>
                    <Td onClick={(e) => e.stopPropagation()}>
                      <StatusPicker value={l.status} options={options} customStatuses={customStatuses} onChange={(s) => changeStatus(l.id, s)} />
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
