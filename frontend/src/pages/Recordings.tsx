import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api, type CampaignStat } from "../api";
import AudioPlayer from "../components/AudioPlayer";
import { useBulkDelete } from "../hooks/useBulkDelete";
import { useLoad } from "../hooks/useLoad";
import { useSelection } from "../hooks/useSelection";
import { BulkActionBar } from "../components/ui/BulkActionBar";
import { Checkbox } from "../components/ui/Checkbox";
import {
  Card, Empty, ErrorNote, Spinner, StatusBadge, Td, Th, fmtDuration, fmtPhone, fmtWhen,
} from "../components/ui";

export default function Recordings() {
  const [campaigns, setCampaigns] = useState<CampaignStat[]>([]);
  const [campaignId, setCampaignId] = useState("");
  const [mutationError, setMutationError] = useState<string | null>(null);

  useEffect(() => {
    // Non-fatal: the dropdown just stays empty if this fails.
    api.campaignStats().then(setCampaigns).catch(() => {});
  }, []);

  const { data: rows, error: loadError, reload: load } = useLoad(
    () => api.recordings(campaignId ? { campaign_id: campaignId } : {}),
    [campaignId]
  );
  const { data: customStatuses } = useLoad(() => api.leadStatuses(), []);

  const ids = useMemo(() => (rows ?? []).map((r) => r.id), [rows]);
  const { selected, toggle, toggleAll, clear, allSelected, someSelected } = useSelection(ids);

  const { deleting, execute: deleteSelected } = useBulkDelete(
    api.bulkDeleteRecordings,
    (n) => `Delete ${n} recording${n === 1 ? "" : "s"}? The lead itself stays -- only these recorded calls are removed. This cannot be undone.`,
    setMutationError,
    () => {
      clear();
      load();
    }
  );

  if (loadError) return <div><ErrorNote message={loadError} /></div>;

  return (
    <div className="flex flex-col gap-8">
      <h1 className="text-[42px] font-light tracking-[0.05em] text-t-primary leading-none">Recordings</h1>
      <p className="text-[14px] text-t-muted font-medium tracking-tight">
        Every recorded call, both sides. Playback is authenticated — links are not shareable.
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          value={campaignId}
          onChange={(e) => setCampaignId(e.target.value)}
          className="rounded-lg border border-b-subtle bg-surface-card px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]"
        >
          <option value="">All campaigns</option>
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>

        <BulkActionBar
          count={selected.size}
          onClear={clear}
          onDelete={() => deleteSelected([...selected])}
          deleting={deleting}
          noun="recording"
        />
      </div>

      {mutationError && <ErrorNote message={mutationError} />}

      <Card className="overflow-hidden">
        {!rows ? (
          <div className="flex justify-center py-20"><Spinner size="lg" /></div>
        ) : rows.length === 0 ? (
          <Empty
            title="No recordings yet"
            hint="Recorded calls appear here once a homeowner reaches a tracking number."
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
                      aria-label="Select all recordings"
                    />
                  </Th>
                  <Th>When</Th>
                  <Th>Homeowner</Th>
                  <Th>Campaign</Th>
                  <Th>Length</Th>
                  <Th>Answered</Th>
                  <Th>Status</Th>
                  <Th>Recording</Th>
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
                    <Td>
                      <Checkbox
                        checked={selected.has(r.id)}
                        onChange={() => toggle(r.id)}
                        aria-label={`Select recording from ${fmtPhone(r.phone_e164)}`}
                      />
                    </Td>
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
                    <Td className="tabular">{fmtDuration(r.duration_seconds)}</Td>
                    <Td className="text-t-muted">
                      {r.was_answered === null ? "—" : r.was_answered ? "Yes" : "No"}
                    </Td>
                    <Td><StatusBadge status={r.lead_status} color={customStatuses?.find((s) => s.name === r.lead_status)?.color} /></Td>
                    <Td onClick={(e) => e.stopPropagation()}>
                      {r.audio_url ? <AudioPlayer url={r.audio_url} /> : <span className="text-t-muted">—</span>}
                    </Td>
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
