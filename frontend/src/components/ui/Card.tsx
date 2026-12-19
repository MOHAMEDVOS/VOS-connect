import type { ReactNode } from "react";
import { motion } from "framer-motion";

interface Props {
  children: ReactNode;
  className?: string;
}

/* Shadow-as-border: no CSS border, so edges stay crisp in both themes. */
export const CARD_SURFACE =
  "rounded-xl bg-surface-card text-t-primary transition-shadow duration-200 shadow-border hover:shadow-[var(--shadow-soft)]";

export function Card({ children, className = "" }: Props) {
  return (
    <motion.div
      whileHover={{ y: -2, transition: { type: "spring", stiffness: 400, damping: 22 } }}
      className={[CARD_SURFACE, className].join(" ")}
    >
      {children}
    </motion.div>
  );
}
