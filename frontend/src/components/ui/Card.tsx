import React from "react";
import { motion } from "framer-motion";

interface Props {
  children: React.ReactNode;
  className?: string;
  /** elevated = the full 4-layer card shadow */
  elevated?: boolean;
  /** hover lift, on by default */
  lift?: boolean;
}

/* Shadow-as-border: there is no `border` here. The 1px edge is the first layer
   of the box-shadow, which is what keeps edges crisp on both themes without a
   colour that has to be re-picked per mode. */
export function Card({ children, className = "", elevated = false, lift = true }: Props) {
  return (
    <motion.div
      whileHover={
        lift ? { y: -2, transition: { type: "spring", stiffness: 400, damping: 22 } } : undefined
      }
      className={[
        "rounded-xl bg-surface-card text-t-primary transition-shadow duration-200",
        elevated
          ? "shadow-card hover:shadow-[var(--shadow-card-hover)]"
          : "shadow-border hover:shadow-[var(--shadow-soft)]",
        className,
      ].join(" ")}
    >
      {children}
    </motion.div>
  );
}
