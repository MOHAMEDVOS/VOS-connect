import { api, type PublicConfig } from "../api";
import { useLoad } from "./useLoad";

let cached: Promise<PublicConfig> | null = null;

/** One request per page load, shared by every component; a failed request is retried next time. */
export function loadPublicConfig(): Promise<PublicConfig> {
  cached ??= api.publicConfig().catch((err) => {
    cached = null;
    throw err;
  });
  return cached;
}

export function usePublicConfig(): PublicConfig | null {
  return useLoad(loadPublicConfig, []).data ?? null;
}
