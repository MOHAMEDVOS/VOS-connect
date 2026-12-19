import { useState, type FormEvent } from "react";
import { api, errorMessage, type BuiltinStatus } from "../../api";
import { useLoad } from "../../hooks/useLoad";
import { Card } from "../../components/ui/Card";
import { ErrorNote } from "../../components/ui/Notes";
import { Spinner } from "../../components/ui/Spinner";
import { Td, Th } from "../../components/ui/Table";
import { BTN, INPUT } from "../../components/ui/styles";
import ColorSwatches from "../../components/ui/ColorSwatches";
import { usePublicConfig } from "../../hooks/usePublicConfig";

/** The five built-in statuses. The key is fixed (rates and leads depend on it); label, color and AI hint are editable. */
export default function BuiltinStatuses({ canEdit }: { canEdit: boolean }) {
  const { data: rows, error: loadError, reload } = useLoad(() => api.builtinStatuses(), []);
  const palette = usePublicConfig()?.status_colors ?? [];
  const [draft, setDraft] = useState<BuiltinStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const message = loadError || error;

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!draft) return;
    try {
      await api.updateBuiltinStatus(draft.key, {
        label: draft.label.trim(), color: draft.color, description: draft.description?.trim() || null,
      });
      setDraft(null);
      setError(null);
      reload();
    } catch (err) {
      setError(errorMessage(err, "Could not save the status"));
    }
  }

  return (
    <Card className="mt-4 overflow-hidden">
      <div className="px-5 pt-5">
        <h2 className="text-[15px] font-semibold text-t-primary">Built-in statuses</h2>
        <p className="mt-1 text-[13px] text-t-secondary">
          These always exist and can't be deleted. You can change the name shown, the color, and when the AI picks each one.
        </p>
        {message && <div className="mt-3"><ErrorNote message={message} /></div>}
      </div>
      {!rows ? (
        <div className="flex justify-center py-10"><Spinner /></div>
      ) : (
        <table className="mt-4 w-full border-collapse">
          <thead><tr><Th>Name</Th><Th>When the AI picks it</Th><Th></Th></tr></thead>
          <tbody>
            {rows.map((s) => (
              <tr key={s.key}>
                <Td className="font-medium">
                  <span className="mr-2 inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                  {s.label}
                </Td>
                <Td className="text-t-secondary">
                  {draft?.key === s.key ? (
                    <form onSubmit={save} className="flex flex-wrap items-center gap-2">
                      <input required maxLength={40} value={draft.label} aria-label="Name"
                        onChange={(e) => setDraft({ ...draft, label: e.target.value })} className={INPUT} />
                      {s.key !== "new" && (
                        <input maxLength={200} value={draft.description ?? ""} aria-label="When the AI picks it"
                          onChange={(e) => setDraft({ ...draft, description: e.target.value })} className={`${INPUT} min-w-[260px] flex-1`} />
                      )}
                      <ColorSwatches colors={palette} value={draft.color} onChange={(color) => setDraft({ ...draft, color })} />
                      <button type="submit" className={BTN}>Save</button>
                      <button type="button" onClick={() => setDraft(null)} className="text-sm text-t-muted hover:underline">Cancel</button>
                    </form>
                  ) : (
                    <span className="flex items-center gap-3">
                      <span>{s.description}</span>
                      {canEdit && <button onClick={() => setDraft(s)} className="text-sm text-t-muted hover:underline">Edit</button>}
                    </span>
                  )}
                </Td>
                <Td></Td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </Card>
  );
}
