import { useCallback, useEffect, useMemo, useState } from "react";

export function useSelection(ids: string[]) {
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    setSelected((prev) => {
      const next = new Set(ids.filter((id) => prev.has(id)));
      return next.size === prev.size ? prev : next;
    });
  }, [ids]);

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

  return useMemo(
    () => ({ selected, toggle, toggleAll, clear, allSelected }),
    [selected, toggle, toggleAll, clear, allSelected]
  );
}
