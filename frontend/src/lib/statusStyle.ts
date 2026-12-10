import type { CSSProperties } from "react";

/** The one look for a status colour: a medium tint, a solid border, and bold text
 *  mixed toward the page's text colour so it stays readable in light and dark mode. */
export const statusTint = (color: string): CSSProperties => ({
  background: color + "38",
  borderColor: color,
  color: `color-mix(in srgb, ${color} 75%, var(--t-primary))`,
});
