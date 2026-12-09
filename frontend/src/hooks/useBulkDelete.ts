import { useCallback, useState } from "react";

/** Confirm, then run and report the result; `onResult` handles its shape. */
export function useBulkDelete<T>(
  run: (ids: string[]) => Promise<T>,
  confirmMessage: (count: number) => string,
  setError: (message: string | null) => void,
  onResult: (result: T) => void
) {
  const [deleting, setDeleting] = useState(false);

  const execute = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      if (!confirm(confirmMessage(ids.length))) return;
      setDeleting(true);
      setError(null);
      try {
        onResult(await run(ids));
      } catch (e) {
        setError(e instanceof Error ? e.message : "Could not delete");
      } finally {
        setDeleting(false);
      }
    },
    [run, confirmMessage, setError, onResult]
  );

  return { deleting, execute };
}
