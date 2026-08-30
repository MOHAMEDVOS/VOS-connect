import { AnimatePresence, motion } from "framer-motion";
import { Trash2 } from "lucide-react";
import { Button } from "./Button";

interface Props {
  count: number;
  onClear: () => void;
  onDelete: () => void;
  deleting?: boolean;
  /** Shown for the noun being deleted, e.g. "lead" -> "3 leads selected". */
  noun: string;
}

/** Floating action bar for a checkbox selection. Only occasional/rare per the
 *  animate skill's frequency gate, so the entrance motion is warranted here
 *  in a way it wouldn't be on something clicked constantly. */
export function BulkActionBar({ count, onClear, onDelete, deleting, noun }: Props) {
  return (
    <AnimatePresence>
      {count > 0 && (
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 12 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="flex items-center justify-between gap-4 rounded-md px-4 py-2.5 bg-surface-card shadow-card"
        >
          <span className="text-[13px] font-medium text-t-primary">
            {count} {noun}
            {count === 1 ? "" : "s"} selected
          </span>
          <div className="flex items-center gap-2">
            <button
              onClick={onClear}
              className="text-[13px] font-medium text-t-muted hover:text-t-primary transition-colors"
            >
              Clear
            </button>
            <Button variant="danger" size="sm" onClick={onDelete} disabled={deleting}>
              <Trash2 size={13} />
              {deleting ? "Deleting…" : "Delete"}
            </Button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
