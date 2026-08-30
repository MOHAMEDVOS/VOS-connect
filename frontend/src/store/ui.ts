import { useCallback, useSyncExternalStore } from "react";

/**
 * UI state persisted under the same `vos-ui` key and `{ state: {...} }` shape
 * the pre-paint script in index.html reads.
 *
 * That script runs before React mounts and stamps [data-theme] on <html>, so
 * the page never flashes the wrong palette on load. Keeping this shape in sync
 * with the script is the whole contract; changing one without the other brings
 * the flash back.
 */

export type Theme = "light" | "dark";

const STORAGE_KEY = "vos-ui";

interface Persisted {
  theme: Theme;
  sidebarCollapsed: boolean;
}

function read(): Persisted {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    const s = parsed?.state ?? {};
    return {
      theme: s.theme === "dark" ? "dark" : "light",
      sidebarCollapsed: !!s.sidebarCollapsed,
    };
  } catch {
    return { theme: "light", sidebarCollapsed: false };
  }
}

function write(next: Persisted) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ state: next }));
  } catch {
    /* private browsing: state still applies for this session */
  }
}

let state: Persisted = read();
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((cb) => cb());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function applyTheme(theme: Theme) {
  document.documentElement.setAttribute("data-theme", theme);
}

export function setTheme(theme: Theme) {
  state = { ...state, theme };
  applyTheme(theme);
  write(state);
  emit();
}

export function setSidebarCollapsed(collapsed: boolean) {
  state = { ...state, sidebarCollapsed: collapsed };
  write(state);
  emit();
}

function getSnapshot() {
  return state;
}

/** Server/initial snapshot must be referentially stable or React loops. */
const SERVER_SNAPSHOT: Persisted = { theme: "light", sidebarCollapsed: false };

export function useUi() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, () => SERVER_SNAPSHOT);
  const toggleTheme = useCallback(() => {
    setTheme(getSnapshot().theme === "dark" ? "light" : "dark");
  }, []);
  return {
    theme: snap.theme,
    sidebarCollapsed: snap.sidebarCollapsed,
    setTheme,
    toggleTheme,
    setSidebarCollapsed,
  };
}

/** Re-assert the persisted theme once at boot, in case the DOM and storage
 *  ever diverge (e.g. storage written by another tab). */
export function syncThemeOnBoot() {
  state = read();
  applyTheme(state.theme);
  emit();
}
