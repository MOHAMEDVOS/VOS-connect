import { useState, type FormEvent } from "react";
import { api, errorMessage, STATUS_COLORS } from "../../api";
import { useConfirm } from "../../hooks/useConfirm";
import { useLoad } from "../../hooks/useLoad";
import { ConfirmDialog } from "../../components/ui/ConfirmDialog";
import { Card, Empty, ErrorNote, Spinner, Td, Th } from "../../components/ui";
import { INPUT, ADMIN_ONLY, BTN } from "./shared";

export default function StatusesTab({ canEdit }: { canEdit: boolean }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [color, setColor] = useState<string>(STATUS_COLORS[0]);
  const { confirm, dialogProps } = useConfirm();

  const { data: rows, error: loadError, reload: load } = useLoad(() => api.leadStatuses(), []);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.createLeadStatus(name.trim(), color, description.trim());
      setName("");
      setDescription("");
      load();
    } catch (err) {
      setError(errorMessage(err, "Could not add status"));
    } finally {
      setBusy(false);
    }
  }

  async function saveDescription(id: string, text: string) {
    try {
      await api.updateLeadStatus(id, text.trim());
      setEditing(null);
      load();
    } catch (e) {
      setError(errorMessage(e, "Could not save the description"));
    }
  }

  async function remove(id: string, label: string) {
    if (!(await confirm(`Delete the "${label}" status? Leads using it must be moved first.`))) return;
    try {
      await api.deleteLeadStatus(id);
      load();
    } catch (e) {
      setError(errorMessage(e, "Could not delete status"));
    }
  }

  return (
    <>
      {(loadError || error) && <div className="mb-4"><ErrorNote message={loadError || error!} /></div>}

      {!canEdit && <p className="mb-4 text-sm text-t-muted">{ADMIN_ONLY}</p>}
      {canEdit && <Card className="p-5">
        <h2 className="text-[15px] font-semibold text-t-primary">
          Add a status
        </h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          New / Interested / Not interested always exist and drive your interested rate.
          Anything you add here is just an extra outcome to choose from, like
          "Not interested" or "Maybe later" -- it never affects that rate.
        </p>
        <form onSubmit={add} className="mt-4 flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Appointment Set"
              className={INPUT}
            />
          </label>
          <label className="flex min-w-[280px] flex-1 flex-col gap-1.5">
            <span className="text-sm font-medium">When should the AI pick it?</span>
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={200}
              placeholder="The homeowner agreed to a meeting or visit time"
              className={INPUT}
            />
          </label>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-medium">Color</span>
            <div className="flex items-center gap-1.5 py-2">
              {STATUS_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Use color ${c}`}
                  onClick={() => setColor(c)}
                  className="h-6 w-6 rounded-full"
                  style={{
                    background: c,
                    outline: color === c ? "2px solid var(--b-focus)" : "none",
                    outlineOffset: "2px",
                  }}
                />
              ))}
            </div>
          </div>
          <button type="submit" disabled={busy} className={BTN}>
            {busy ? "Adding…" : "Add status"}
          </button>
        </form>
      </Card>}

      <Card className="mt-4 overflow-hidden">
        {!rows ? (
          <div className="flex justify-center py-10"><Spinner /></div>
        ) : rows.length === 0 ? (
          <Empty title="No custom statuses yet" hint={canEdit ? "Add one above." : undefined} />
        ) : (
          <table className="w-full border-collapse">
            <thead>
              <tr>
                <Th>Name</Th>
                <Th>When the AI picks it</Th>
                <Th></Th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <Td className="font-medium">
                    <span
                      className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                      style={{ background: s.color }}
                    />
                    {s.name}
                  </Td>
                  <Td className="text-t-secondary">
                    {editing?.id === s.id ? (
                      <form
                        onSubmit={(e) => { e.preventDefault(); saveDescription(s.id, editing.text); }}
                        className="flex gap-2"
                      >
                        <input
                          autoFocus
                          value={editing.text}
                          maxLength={200}
                          onChange={(e) => setEditing({ id: s.id, text: e.target.value })}
                          className={INPUT}
                        />
                        <button type="submit" className={BTN}>Save</button>
                        <button type="button" onClick={() => setEditing(null)} className="text-sm text-t-muted hover:underline">
                          Cancel
                        </button>
                      </form>
                    ) : (
                      <span className="flex items-center gap-3">
                        <span>{s.description ?? "No description. The AI only sees the name."}</span>
                        {canEdit && (
                          <button
                            onClick={() => setEditing({ id: s.id, text: s.description ?? "" })}
                            className="text-sm text-t-muted hover:underline"
                          >
                            Edit
                          </button>
                        )}
                      </span>
                    )}
                  </Td>
                  <Td>
                    {canEdit && (
                      <button
                        onClick={() => remove(s.id, s.name)}
                        className="text-sm text-[var(--semantic-error)] hover:underline"
                      >
                        Delete
                      </button>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <ConfirmDialog {...dialogProps} />
    </>
  );
}
