import { useState, type ReactNode } from "react";
import { errorMessage, type Integrations } from "../../api";
import { BTN } from "../../components/ui/styles";

/** Runs one owner save or reset: tracks busy, error and the "Settings Updated" flash, and hands the fresh settings up. */
export function useOwnerSave(onDone: (fresh: Integrations) => void) {
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(action: () => Promise<Integrations>, afterwards?: () => void) {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      onDone(await action());
      afterwards?.();
      setSaved(true);
    } catch (e) {
      setError(errorMessage(e, "Could not save."));
    } finally {
      setBusy(false);
    }
  }
  return { busy, saved, error, run };
}

/** Bottom row of an owner editor: confirmation on the left, Clear (only while a saved value exists) and Save on the right. */
export function SaveRow({ saved, busy, canSave, canClear, onClear, children = "Save Configuration" }: {
  saved: boolean;
  busy: boolean;
  canSave: boolean;
  canClear: boolean;
  onClear: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-[12px] font-medium text-[var(--semantic-success)]">{saved ? "Settings Updated" : ""}</span>
      <div className="flex items-center gap-3">
        {canClear && (
          <button
            type="button"
            disabled={busy}
            onClick={onClear}
            className="rounded-md border border-[var(--semantic-error)]/20 px-3 py-2 text-[13px] text-[var(--semantic-error)] hover:bg-[var(--semantic-error)]/5 disabled:opacity-50"
          >
            Reset to server value
          </button>
        )}
        <button type="submit" disabled={busy || !canSave} className={`${BTN} min-w-[140px]`}>
          {busy ? "Saving..." : children}
        </button>
      </div>
    </div>
  );
}

export const FIELD = "rounded-lg border border-b-subtle bg-[var(--surface-soft)] px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]";
