import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, type Lead, type LeadStatus } from "../api";
import { useSelection } from "../hooks/useSelection";
import { BulkActionBar } from "../components/ui/BulkActionBar";
import { Checkbox } from "../components/ui/Checkbox";
import {
  Card, Empty, ErrorNote, Spinner, StatusBadge, Td, Th, fmtPhone, fmtWhen,
} from "../components/ui";

const FILTERS: Array<{ key: string; label: string }> = [
  { key: "", label: "All" },
  { key: "new", label: "New" },
  { key: "qualified", label: "Qualified" },
  { key: "lost", label: "Lost" },
];

export default function Leads() {
  const [params, setParams] = useSearchParams();
  const status = params.get("status") ?? "";
  const campaignId = params.get("campaign_id") ?? undefined;

  const [rows, setRows] = useState<Lead[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(() => {
    setRows(null);
    api
      .leads({ ...(status ? { status } : {}), ...(campaignId ? { campaign_id: campaignId } : {}) })
      .then(setRows)
      .catch((e) => setError(e.message));
  }, [status, campaignId]);

  useEffect(load, [load]);

  const ids = (rows ?? []).map((l) => l.id);
  const { selected, toggle, toggleAll, clear, allSelected, someSelected } = useSelection(ids);

  async function deleteSelected() {
    const targets = [...selected];
    if (
      !confirm(
        `Delete ${targets.length} lead${targets.length === 1 ? "" : "s"}? ` +
          `This permanently removes their call and text history. This cannot be undone.`
      )
    )
      return;
    setDeleting(true);
    setError(null);
    try {
      await api.bulkDeleteLeads(targets);
      clear();
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not delete leads");
    } finally {
      setDeleting(false);
    }
  }

  if (error) return <div><ErrorNote message={error} /></div>;

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Leads</h1>
      <p className="text-[14px] text-t-muted font-medium tracking-tight">
        Every homeowner who contacted a tracking number.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => {
                const next = new URLSearchParams(params);
                f.key ? next.set("status", f.key) : next.delete("status");
                setParams(next, { replace: true });
              }}
              className={`rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors ${
                status === f.key
                  ? "bg-accent text-[var(--t-on-primary)]"
                  : "border border-b-subtle bg-surface-card text-t-secondary transition-colors hover:bg-[var(--hover-overlay)]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        <BulkActionBar
          count={selected.size}
          onClear={clear}
          onDelete={deleteSelected}
          deleting={deleting}
          noun="lead"
        />
      </div>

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
                  <Th className="w-10">
                    <Checkbox
                      checked={allSelected}
                      indeterminate={someSelected}
                      onChange={toggleAll}
                      aria-label="Select all leads"
                    />
                  </Th>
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
                      <Checkbox
                        checked={selected.has(l.id)}
                        onChange={() => toggle(l.id)}
                        aria-label={`Select ${fmtPhone(l.phone_e164)}`}
                      />
                    </Td>
                    <Td>
                      <Link
                        to={`/leads/${l.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="tabular font-medium text-t-primary hover:underline"
                      >
                        {fmtPhone(l.phone_e164)}
                      </Link>
                    </Td>
                    <Td className="text-t-muted">{l.campaign_name}</Td>
                    <Td className="tabular text-t-muted">
                      {l.call_count} call{l.call_count === 1 ? "" : "s"} ·{" "}
                      {l.sms_count} text{l.sms_count === 1 ? "" : "s"}
                    </Td>
                    <Td className="text-t-muted">{fmtWhen(l.first_contact_at)}</Td>
                    <Td className="text-t-muted">{fmtWhen(l.last_contact_at)}</Td>
                    <Td><StatusBadge status={l.status as LeadStatus} /></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
