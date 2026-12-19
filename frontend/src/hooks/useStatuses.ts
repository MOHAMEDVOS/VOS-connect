import { useMemo } from "react";
import { api, type CustomStatus } from "../api";
import { BUILTIN_STATUSES } from "../lib/statusStyle";
import { useLoad } from "./useLoad";

/** `custom` is for looking up color/label: the tenant's own statuses plus their edits to the built-in ones. `names` is what to list. */
export type Statuses = { custom: CustomStatus[]; names: string[] };

/** Built-in statuses, then this tenant's own (Settings → Statuses). */
export function useStatuses(): Statuses {
  const { data } = useLoad(() => api.leadStatuses(), []);
  const { data: builtin } = useLoad(() => api.builtinStatuses(), []);
  return useMemo(() => {
    const own = data ?? [];
    const edited = (builtin ?? []).map((b) => ({ id: b.key, name: b.key, color: b.color, description: b.description, label: b.label }));
    return { custom: [...own, ...edited], names: [...BUILTIN_STATUSES, ...own.map((s) => s.name)] };
  }, [data, builtin]);
}
