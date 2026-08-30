import type { ThHTMLAttributes, TdHTMLAttributes } from "react";
import { motion } from "framer-motion";
import type { LeadStatus } from "../api";

/* Re-exported so pages keep a single import path while the real
   implementations live in components/ui/* alongside the rest of the kit. */
export { Card } from "./ui/Card";
export { Spinner } from "./ui/Spinner";
export { Badge } from "./ui/Badge";
export { Button } from "./ui/Button";
export { Input } from "./ui/Input";
export { Tabs } from "./ui/Tabs";
export { Metric, CountUp } from "./ui/Metric";

import { Card } from "./ui/Card";

/* Funnel stages are ordinal, so they step one hue from light to dark. These
   are solid, per-theme steps (--funnel-1/2 in tokens.css), not an opacity
   blend -- an opacity-mixed bar loses contrast against a tinted track, which
   is what made these nearly invisible in dark mode before. Each ramp is
   validated with the dataviz skill's contrast checker, not eyeballed.
   Only two stages: there is no "converted" outcome tracked in this system --
   that lives in the client's own CRM, outside this app. */
export const STAGE = {
  leads: "var(--funnel-1)",
  qualified: "var(--funnel-3)",
} as const;

/** A headline number. A single magnitude is a stat tile, not a chart. */
export function StatTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center gap-2">
        {accent && (
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: accent }}
            aria-hidden="true"
          />
        )}
        <span className="mono-label">{label}</span>
      </div>
      <div className="tabular mt-2 text-[32px] font-semibold leading-none tracking-[-1.28px] text-t-primary">
        {value}
      </div>
      {sub && <div className="tabular mt-2 text-[12px] text-t-muted">{sub}</div>}
    </Card>
  );
}

const STATUS_STYLE: Record<LeadStatus, { bg: string; fg: string; label: string }> = {
  // Status colours are reserved and always ship with their label, never colour alone.
  new: { bg: "var(--surface-soft)", fg: "var(--t-muted)", label: "New" },
  qualified: { bg: "var(--badge-bg)", fg: "var(--badge-text)", label: "Qualified" },
  lost: { bg: "var(--semantic-error-bg)", fg: "var(--semantic-error)", label: "Lost" },
};

export function StatusBadge({ status }: { status: LeadStatus }) {
  const s = STATUS_STYLE[status] ?? STATUS_STYLE.new;
  return (
    <motion.span
      initial={{ scale: 0.7, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 500, damping: 22 }}
      className="inline-flex items-center rounded-full px-[10px] py-0.5 text-[12px] font-medium"
      style={{ background: s.bg, color: s.fg }}
    >
      {s.label}
    </motion.span>
  );
}

export function Rate({ value }: { value: number | null }) {
  if (value === null || value === undefined)
    return (
      <span className="text-t-muted" title="No mail volume recorded for this campaign">
        —
      </span>
    );
  return <span className="tabular font-semibold">{(value * 100).toFixed(1)}%</span>;
}

export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="rounded-md px-4 py-3 text-[13px] font-medium text-[var(--semantic-error)] bg-[var(--semantic-error-bg)] shadow-[inset_0_0_0_1px_var(--semantic-error)]">
      {message}
    </div>
  );
}

export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="p-10 text-center">
      <p className="text-[14px] font-medium text-t-primary">{title}</p>
      {hint && <p className="mt-1 text-[13px] text-t-muted">{hint}</p>}
    </div>
  );
}

export function Th({
  children,
  className = "",
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement>) {
  return (
    <th
      className={`sticky top-0 z-30 bg-surface-card px-3 py-2.5 text-left text-[9px] font-black uppercase tracking-[0.15em] text-t-primary whitespace-nowrap border-b border-b-subtle ${className}`}
      {...rest}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className = "",
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={`px-3 py-2.5 text-[13px] align-middle ${className}`} {...rest}>
      {children}
    </td>
  );
}

export function fmtPhone(e164: string) {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

export function fmtWhen(iso: string) {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function fmtDuration(seconds: number | null) {
  if (seconds === null || seconds === undefined) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
