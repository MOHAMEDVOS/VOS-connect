import { motion } from "framer-motion";
import type { CustomStatus } from "../../api";
import { statusTint } from "../../lib/tint";
import { statusColor, statusLabel } from "../../lib/statusStyle";

export function StatusBadge({ status, custom }: { status: string; custom?: CustomStatus[] }) {
  const c = statusColor(status, custom);
  return (
    <motion.span
      initial={{ scale: 0.7, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: "spring", stiffness: 500, damping: 22 }}
      className="inline-flex items-center rounded-full px-[10px] py-0.5 text-[12px] font-semibold"
      style={{ ...statusTint(c), borderWidth: 1, borderStyle: "solid" }}
    >
      {statusLabel(status, custom)}
    </motion.span>
  );
}
