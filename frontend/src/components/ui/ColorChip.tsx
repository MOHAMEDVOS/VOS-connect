import type { ButtonHTMLAttributes } from "react";
import { statusTint } from "../../lib/statusStyle";

/** Status-coloured pill. The label carries the meaning, never colour alone. */
export default function ColorChip({
  color,
  active,
  className = "",
  ...rest
}: { color: string; active: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const solid = active ? { background: color, borderColor: color, color: "#fff" } : statusTint(color);
  return (
    <button
      {...rest}
      style={solid}
      className={`rounded-full border px-3.5 py-1.5 text-sm font-medium transition-colors hover:brightness-95 disabled:opacity-50 ${className}`}
    />
  );
}
