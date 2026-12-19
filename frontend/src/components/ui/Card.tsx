import type { ReactNode } from "react";
import { motion } from "framer-motion";

interface Props {
  children: ReactNode;
  className?: string;
  lift?: boolean;
}

/* Shadow-as-border: no CSS border, so edges stay crisp in both themes. */
export function Card({ children, className = "", lift = true }: Props) {
  return (
    <motion.div
      whileHover={
        lift ? { y: -2, transition: { type: "spring", stiffness: 400, damping: 22 } } : undefined
      }
      className={[
        "rounded-xl bg-surface-card text-t-primary transition-shadow duration-200",
        "shadow-border hover:shadow-[var(--shadow-soft)]",
        className,
      ].join(" ")}
    >
      {children}
    </motion.div>
  );
}
