import type { CSSProperties } from "react";

/** A pale fill, border and text in the colour's own hue, so a coloured pill stays readable in both themes. */
export const statusTint = (color: string): CSSProperties => ({
  background: color + "38",
  borderColor: color,
  color: `color-mix(in srgb, ${color} 75%, var(--t-primary))`,
});
