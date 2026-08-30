import { useCallback, useMemo, useState } from "react";

/** Checkbox selection over a list of ids, with select-all against whatever
 *  the caller currently considers "all" (usually the filtered/visible rows,
 *  not literally every row that exists). Resets whenever the id list changes
 *  identity, so a filter change or refetch can't leave a stale selection
 *  pointing at rows no longer on screen. */
export function useSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const toggle = useCallback((id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const toggleAll = useCallback(() => {
    setSelected((prev) => (prev.size === ids.length ? new Set() : new Set(ids)));
  }, [ids]);

  const clear = useCallback(() => setSelected(new Set()), []);

  const allSelected = ids.length > 0 && selected.size === ids.length;
  const someSelected = selected.size > 0 && !allSelected;

  return useMemo(
    () => ({ selected, toggle, toggleAll, clear, allSelected, someSelected }),
    [selected, toggle, toggleAll, clear, allSelected, someSelected]
  );
}
