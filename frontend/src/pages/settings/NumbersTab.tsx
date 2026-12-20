import { useState, type FormEvent } from "react";
import { api, errorMessage, type TrackingNumber } from "../../api";
import { useConfirm } from "../../hooks/useConfirm";
import { useLoad } from "../../hooks/useLoad";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Toggle } from "../../components/ui/Toggle";
import { Card } from "../../components/ui/Card";
import { Empty } from "../../components/ui/Empty";
import { ErrorNote } from "../../components/ui/Notes";
import { Spinner } from "../../components/ui/Spinner";
import { Td, Th } from "../../components/ui/Table";
import { fmtPhone } from "../../lib/format";
import AddNumberWizard from "../../components/AddNumberWizard";
import { ADMIN_ONLY } from "./shared";
import { BTN, INPUT } from "../../components/ui/styles";
import { Pill } from "../../components/ui/Pill";

export default function NumbersTab({ canEdit }: { canEdit: boolean }) {
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [wizard, setWizard] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [toggling, setToggling] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [showReleased, setShowReleased] = useState(false);
  const { confirm, dialogProps } = useConfirm();

  const { data, error: loadError, reload: load } = useLoad(
    () => Promise.all([api.numbers(), api.campaignStats()]),
    []
  );
  const [allRows, campaigns] = data ?? [null, []];
  const rows = allRows && (showReleased ? allRows : allRows.filter((n) => n.is_active));
  const releasedCount = allRows ? allRows.length - allRows.filter((n) => n.is_active).length : 0;
  const error = loadError || mutationError;

  async function saveDestination(e: FormEvent, id: string) {
    e.preventDefault();
    setSaving(true);
    setMutationError(null);
    try {
      await api.updateNumber(id, { destination_e164: draft });
      setEditing(null);
      load();
    } catch (err) {
      setMutationError(errorMessage(err, "Could not update"));
    } finally {
      setSaving(false);
    }
  }

  async function toggleField(n: TrackingNumber, field: "record_calls" | "forward_sms") {
    const key = `${n.id}:${field}`;
    setToggling(key);
    try {
      await api.updateNumber(n.id, { [field]: !n[field] });
      load();
    } catch (e) {
      setMutationError(errorMessage(e, "Could not update"));
    } finally {
      setToggling(null);
    }
  }

  async function release(n: TrackingNumber) {
    if (
      !(await confirm(
        `Release ${fmtPhone(n.phone_e164)}?\n\nTwilio stops billing for it and it ` +
          `stops collecting leads. Past leads keep their history.`,
        "Hold to release"
      ))
    )
      return;
    try {
      await api.releaseNumber(n.id);
      load();
    } catch (e) {
      setMutationError(errorMessage(e, "Could not release number"));
    }
  }

  if (loadError) return <div><ErrorNote message={loadError} /></div>;
  if (!rows) return <div className="flex justify-center py-20"><Spinner size="lg" /></div>;

  return (
    <>
      {error && <div className="mb-4"><ErrorNote message={error} /></div>}

      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-t-muted">
          Numbers printed on your mail. Each one belongs to a campaign.
          {!canEdit && ` ${ADMIN_ONLY}`}
        </p>
        <div className="flex items-center gap-4">
          {releasedCount > 0 && (
            <button onClick={() => setShowReleased((v) => !v)} className="text-sm text-t-muted hover:text-t-primary">
              {showReleased ? "Hide" : "Show"} released ({releasedCount})
            </button>
          )}
          {canEdit && (
            <button onClick={() => setWizard(true)} className={BTN}>
              Add a number
            </button>
          )}
        </div>
      </div>

      <Card className="overflow-hidden">
        {rows.length === 0 ? (
          <Empty
            title="No tracking numbers yet"
            hint="Add one and attach it to a campaign — leads start collecting immediately."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <Th>Number</Th>
                  <Th>Forwards to</Th>
                  <Th>Campaign</Th>
                  <Th>Options</Th>
                  <Th>Calls / texts</Th>
                  <Th></Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((n) => (
                  <tr key={n.id} className={n.is_active ? "" : "opacity-50"}>
                    <Td>
                      <div className="tabular font-semibold">{fmtPhone(n.phone_e164)}</div>
                      <div className="text-xs text-t-muted">{n.name ?? "—"}</div>
                      {!n.is_active && (
                        <span className="text-xs text-[var(--semantic-error)]">released</span>
                      )}
                    </Td>
                    <Td>
                      {editing === n.id ? (
                        <form onSubmit={(e) => saveDestination(e, n.id)} className="flex items-center gap-2">
                          <input
                            value={draft}
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => e.key === "Escape" && setEditing(null)}
                            aria-label={`Forwarding number for ${fmtPhone(n.phone_e164)}`}
                            className={`${INPUT} w-40`}
                            autoFocus
                          />
                          <button
                            type="submit"
                            disabled={saving}
                            className="text-sm font-medium text-t-primary disabled:opacity-50"
                          >
                            {saving ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(null)}
                            className="text-sm text-t-muted hover:text-t-primary"
                          >
                            Cancel
                          </button>
                        </form>
                      ) : !canEdit || !n.is_active ? (
                        <span className="tabular">{fmtPhone(n.destination_e164)}</span>
                      ) : (
                        <button
                          onClick={() => {
                            setEditing(n.id);
                            setDraft(n.destination_e164);
                          }}
                          className="tabular text-left hover:underline"
                          title="Click to change"
                        >
                          {fmtPhone(n.destination_e164)}
                        </button>
                      )}
                    </Td>
                    <Td className="text-t-muted">{n.campaign_name ?? "— unassigned —"}</Td>
                    <Td>
                      <div className="flex flex-col gap-1.5">
                        <label className="flex items-center gap-2 text-xs text-t-secondary">
                          <Toggle
                            checked={n.record_calls}
                            onChange={() => toggleField(n, "record_calls")}
                            disabled={!canEdit || !n.is_active || toggling === `${n.id}:record_calls`}
                            label={`Recording for ${fmtPhone(n.phone_e164)}`}
                          />
                          Recording
                        </label>
                        <label className="flex items-center gap-2 text-xs text-t-secondary">
                          <Toggle
                            checked={n.forward_sms}
                            onChange={() => toggleField(n, "forward_sms")}
                            disabled={!canEdit || !n.is_active || toggling === `${n.id}:forward_sms`}
                            label={`SMS relay for ${fmtPhone(n.phone_e164)}`}
                          />
                          SMS relay
                        </label>
                        {n.whisper_message && <Pill>whisper</Pill>}
                      </div>
                    </Td>
                    <Td className="tabular text-t-muted">{n.contact_count ?? 0}</Td>
                    <Td>
                      {canEdit && n.is_active && (
                        <button
                          onClick={() => release(n)}
                          className="text-sm text-[var(--semantic-error)] hover:underline"
                        >
                          Release
                        </button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {wizard && (
        <AddNumberWizard
          campaigns={campaigns}
          onClose={() => setWizard(false)}
          onDone={() => {
            setWizard(false);
            load();
          }}
        />
      )}
      <ConfirmDialog {...dialogProps} />
    </>
  );
}
