import { useCallback, useSyncExternalStore } from "react";

/** Same `vos-ui` key and shape as index.html's pre-paint script; keep both in sync. */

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

function setTheme(theme: Theme) {
  state = { ...state, theme };
  applyTheme(theme);
  write(state);
  emit();
}

function setSidebarCollapsed(collapsed: boolean) {
  state = { ...state, sidebarCollapsed: collapsed };
  write(state);
  emit();
}

function getSnapshot() {
  return state;
}

export function useUi() {
  const snap = useSyncExternalStore(subscribe, getSnapshot);
  const toggleTheme = useCallback(() => {
    setTheme(getSnapshot().theme === "dark" ? "light" : "dark");
  }, []);
  return {
    theme: snap.theme,
    sidebarCollapsed: snap.sidebarCollapsed,
    toggleTheme,
    setSidebarCollapsed,
  };
}
