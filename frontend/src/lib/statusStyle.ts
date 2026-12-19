import type { CustomStatus } from "../api";

// Shown for a status the server has not listed yet. The palette itself comes from /api/public/config.
const NEUTRAL_STATUS_COLOR = "#64748b";

/** Built-in keys the charts pin. Only INTERESTED counts in the server's KPI rates. */
export const INTERESTED = "interested";
export const NOT_INTERESTED = "not interested";

/** `custom` carries every status's color and label from the server, built-in ones included. */
export const statusColor = (name: string, custom?: CustomStatus[] | null): string =>
  custom?.find((c) => c.name === name)?.color ?? NEUTRAL_STATUS_COLOR;

export const statusLabel = (name: string, custom?: CustomStatus[] | null): string =>
  custom?.find((c) => c.name === name)?.label ?? name[0].toUpperCase() + name.slice(1);
