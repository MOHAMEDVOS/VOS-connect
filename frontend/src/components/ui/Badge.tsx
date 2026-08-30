import React from "react";
import { motion } from "framer-motion";

interface Props {
  variant?: "success" | "danger" | "warning" | "muted" | "info";
  children: React.ReactNode;
  animate?: boolean;
}

/* Pill badges: tinted background + matching text, fully rounded. `muted` is the
   only one with an edge, and it is an inset ring rather than a border. */
const classes: Record<NonNullable<Props["variant"]>, string> = {
  info: "bg-[var(--badge-bg)] text-[var(--badge-text)]",
  muted: "bg-[var(--surface-soft)] text-t-muted shadow-[inset_0_0_0_1px_var(--b-strong)]",
  success: "bg-[var(--semantic-success-bg)] text-[var(--semantic-success)]",
  danger: "bg-[var(--semantic-error-bg)] text-[var(--semantic-error)]",
  warning: "bg-[var(--semantic-warning-bg)] text-[var(--semantic-warning)]",
};

export function Badge({ variant = "muted", children, animate = true }: Props) {
  return (
    <motion.span
      initial={animate ? { scale: 0.7, opacity: 0 } : undefined}
      animate={animate ? { scale: 1, opacity: 1 } : undefined}
      transition={{ type: "spring", stiffness: 500, damping: 22 }}
      className={[
        "inline-flex items-center rounded-full px-[10px] py-0.5 text-[12px] font-medium",
        classes[variant],
      ].join(" ")}
    >
      {children}
    </motion.span>
  );
}
