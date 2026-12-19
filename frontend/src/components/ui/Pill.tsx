import type { ReactNode } from "react";

export function Pill({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <span className={`rounded-full bg-[var(--surface-soft)] px-2 py-0.5 text-xs text-t-secondary ${className}`}>
      {children}
    </span>
  );
}
