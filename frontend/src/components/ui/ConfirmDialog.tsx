import { AnimatePresence, motion } from "framer-motion";
import { createPortal } from "react-dom";
import { Button } from "./Button";
import { HoldButton } from "./HoldButton";

interface Props {
  open: boolean;
  message: string;
  holdLabel?: string;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, message, holdLabel, onConfirm, onCancel }: Props) {
  // Portal: an overlay inside the animated page wrapper gets cropped.
  return createPortal(
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4"
          onClick={onCancel}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.15 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-md bg-surface-card p-6 shadow-card"
          >
            <p className="whitespace-pre-line text-[15px] leading-relaxed text-t-primary">{message}</p>
            <div className="mt-6 flex justify-end gap-3">
              <Button variant="ghost" onClick={onCancel}>Cancel</Button>
              {holdLabel ? (
                <HoldButton label={holdLabel} onConfirm={onConfirm} />
              ) : (
                <Button variant="danger" onClick={onConfirm}>Confirm</Button>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body,
  );
}
