import type { ButtonHTMLAttributes } from "react";
import { statusTint } from "../../lib/statusStyle";

/** Pill button in its own colour (medium tint, solid border); the selected one fills
 *  solid. With no colour it is the plain accent pill ("All"). The label always
 *  carries the meaning, never colour alone. */
export default function ColorChip({
  color,
  active,
  className = "",
  style,
  ...rest
}: { color?: string; active: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const solid = color
    ? active
      ? { background: color, borderColor: color, color: "#fff" }
      : statusTint(color)
    : undefined;
  const look = color
    ? "hover:brightness-95"
    : active
      ? "border-transparent bg-accent text-[var(--t-on-primary)]"
      : "border-b-subtle bg-surface-card text-t-secondary hover:bg-[var(--hover-overlay)]";
  return (
    <button
      {...rest}
      style={{ ...solid, ...style }}
      className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${look} ${className}`}
    />
  );
}
