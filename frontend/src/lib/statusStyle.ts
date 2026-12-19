import type { CSSProperties } from "react";
import type { CustomStatus } from "../api";

export const statusTint = (color: string): CSSProperties => ({
  background: color + "38",
  borderColor: color,
  color: `color-mix(in srgb, ${color} 75%, var(--t-primary))`,
});

// Mirrored in backend/app/models/statuses.py (STATUS_COLORS).
const BLUE = "#2563eb";
const GREEN = "#0f9d58";
const AMBER = "#d97706";
const RED = "#dc2626";
const VIOLET = "#7c3aed";
const CYAN = "#0891b2";
const PINK = "#db2777";
const SLATE = "#64748b";

export const STATUS_COLORS = [BLUE, GREEN, AMBER, RED, VIOLET, CYAN, PINK, SLATE] as const;

const NEUTRAL_STATUS_COLOR = SLATE;

/** Defaults; a tenant can recolor them in Settings. None may match the red "Needs attention" alert. Key order is display order. */
export const INTERESTED = "interested";
export const NOT_INTERESTED = "not interested";

const BUILTIN_STATUS_COLORS: Record<string, string> = {
  new: BLUE,
  [INTERESTED]: GREEN,
  [NOT_INTERESTED]: SLATE,
  "needs follow-up": AMBER,
  "needs manual review": VIOLET,
};

/** Only "interested" counts in the server's KPI rates. Mirrors backend/app/models/statuses.py. */
export const BUILTIN_STATUSES = Object.keys(BUILTIN_STATUS_COLORS);

/** `custom` also carries the tenant's edits to built-ins (name = fixed key, plus `label`), which win over the defaults. */
export const statusColor = (name: string, custom?: CustomStatus[] | null): string =>
  custom?.find((c) => c.name === name)?.color ?? BUILTIN_STATUS_COLORS[name] ?? NEUTRAL_STATUS_COLOR;

export const statusLabel = (name: string, custom?: CustomStatus[] | null): string =>
  custom?.find((c) => c.name === name)?.label ?? name[0].toUpperCase() + name.slice(1);
