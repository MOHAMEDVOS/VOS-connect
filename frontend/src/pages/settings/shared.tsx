import type { ReactNode } from "react";

export const INPUT =
  "rounded-lg border border-b-subtle px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]";
export const ADMIN_ONLY = "Only admins can change this.";
export const BTN =
  "bg-accent text-[var(--t-on-primary)] shadow-[var(--shadow-accent)] hover:bg-[var(--accent-hover)] rounded-md px-4 py-2 text-[13px] font-medium disabled:opacity-50";

export function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full bg-[var(--surface-soft)] px-2 py-0.5 text-xs text-t-secondary">
      {children}
    </span>
  );
}
