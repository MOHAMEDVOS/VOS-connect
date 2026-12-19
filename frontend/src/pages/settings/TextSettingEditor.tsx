import { useState, type ReactNode } from "react";
import { api, type IntegrationSetting, type SettingSource } from "../../api";
import type { Integrations } from "../../api";
import { ErrorNote } from "../../components/ui/Notes";
import { FIELD, SaveRow, useOwnerSave } from "./OwnerEditor";

/** One owner-editable text value: the field, a warning note, and Save / Reset to server value. */
export default function TextSettingEditor({ setting, field, data, valueOf, sourceOf, label, multiline = false, note, onChange }: {
  setting: IntegrationSetting;
  field: string;
  data: Integrations;
  valueOf: (d: Integrations) => string;
  sourceOf: (d: Integrations) => SettingSource;
  label: string;
  multiline?: boolean;
  note?: ReactNode;
  onChange: (d: Integrations) => void;
}) {
  const current = valueOf(data);
  const [draft, setDraft] = useState(current);
  const { busy, saved, error, run } = useOwnerSave((fresh) => {
    onChange(fresh);
    setDraft(valueOf(fresh));
  });
  const Input = multiline ? "textarea" : "input";

  return (
    <form
      className="mt-4 flex flex-col gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => api.saveIntegration(setting, { [field]: draft }));
      }}
    >
      <label htmlFor={setting} className="sr-only">{label}</label>
      <Input
        id={setting}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        {...(multiline ? { rows: 3 } : {})}
        className={`${FIELD} w-full max-w-2xl`}
      />
      {note && <p className="max-w-2xl text-xs text-t-muted">{note}</p>}
      {error && <ErrorNote message={error} />}
      <SaveRow
        saved={saved}
        busy={busy}
        canSave={draft.trim() !== current}
        canClear={sourceOf(data) === "owner"}
        onClear={() => run(() => api.resetIntegration(setting))}
      >
        Save
      </SaveRow>
    </form>
  );
}
