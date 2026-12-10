import { errorMessage } from "../api";
import { useCallback, useState } from "react";

/** Confirm, then run and report the result; `onResult` handles its shape. */
export function useBulkDelete<T>(
  run: (ids: string[]) => Promise<T>,
  confirmMessage: (count: number) => string,
  setError: (message: string | null) => void,
  onResult: (result: T) => void,
  confirm: (message: string) => Promise<boolean>
) {
  const [deleting, setDeleting] = useState(false);

  const execute = useCallback(
    async (ids: string[]) => {
      if (ids.length === 0) return;
      if (!(await confirm(confirmMessage(ids.length)))) return;
      setDeleting(true);
      setError(null);
      try {
        onResult(await run(ids));
      } catch (e) {
        setError(errorMessage(e, "Could not delete"));
      } finally {
        setDeleting(false);
      }
    },
    [run, confirmMessage, setError, onResult, confirm]
  );

  return { deleting, execute };
}
