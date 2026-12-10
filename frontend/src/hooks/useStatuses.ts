import { useMemo } from "react";
import { BUILTIN_STATUSES, api, type CustomStatus } from "../api";
import { useLoad } from "./useLoad";

export type Statuses = { custom: CustomStatus[]; names: string[] };

/** Every status a lead can have: the built-ins, then this tenant's own (Settings → Statuses). */
export function useStatuses(): Statuses {
  const { data } = useLoad(() => api.leadStatuses(), []);
  return useMemo(() => {
    const custom = data ?? [];
    return { custom, names: [...BUILTIN_STATUSES, ...custom.map((s) => s.name)] };
  }, [data]);
}
