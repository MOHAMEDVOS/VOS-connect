import { motion } from "framer-motion";
import type { ButtonHTMLAttributes } from "react";

export function Button({
  variant,
  className = "",
  disabled,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant: "ghost" | "danger" }) {
  const look =
    variant === "danger"
      ? "bg-[var(--semantic-error)] text-white hover:opacity-90 shadow-lg"
      : "bg-transparent text-t-muted hover:bg-[var(--hover-overlay)] hover:text-t-primary";
  return (
    <motion.button
      whileHover={disabled ? undefined : { scale: 1.02 }}
      whileTap={disabled ? undefined : { scale: 0.96 }}
      transition={{ type: "spring", stiffness: 500, damping: 22 }}
      disabled={disabled}
      className={[
        "inline-flex items-center justify-center gap-1.5 font-medium rounded-md px-3 py-1.5 leading-none",
        "text-[10px] transition-all duration-150 cursor-pointer select-none",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--b-focus)] focus-visible:ring-offset-2",
        "focus-visible:ring-offset-[var(--surface-page)]",
        "disabled:opacity-40 disabled:pointer-events-none",
        look,
        className,
      ].join(" ")}
      {...(rest as object)}
    >
      {children}
    </motion.button>
  );
}
