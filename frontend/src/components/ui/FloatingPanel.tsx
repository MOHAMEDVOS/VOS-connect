import {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
  type CSSProperties, type KeyboardEventHandler, type ReactNode, type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";

const GAP = 6;
const MARGIN = 8;
const FLIP_BELOW_PX = 280;

/** Pop-up under a button, drawn on document.body so overflow clipping cannot crop it. Escape is left to the caller. */
export function FloatingPanel({
  anchor, open, onClose, width, minWidth = 0, onKeyDown, className = "", children,
}: {
  anchor: RefObject<HTMLElement | null>;
  open: boolean;
  onClose: () => void;
  width?: number;
  minWidth?: number;
  onKeyDown?: KeyboardEventHandler<HTMLDivElement>;
  className?: string;
  children: ReactNode;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>();

  const place = useCallback(() => {
    const a = anchor.current;
    if (!a) return;
    const r = a.getBoundingClientRect();
    const w = width ?? Math.max(r.width, minWidth);
    const left = Math.min(Math.max(r.left, MARGIN), Math.max(MARGIN, window.innerWidth - w - MARGIN));
    const below = window.innerHeight - r.bottom - GAP - MARGIN;
    const above = r.top - GAP - MARGIN;
    const up = below < FLIP_BELOW_PX && above > below;
    setStyle(
      up
        ? { left, width: w, bottom: window.innerHeight - r.top + GAP, maxHeight: above }
        : { left, width: w, top: r.bottom + GAP, maxHeight: below },
    );
  }, [anchor, width, minWidth]);

  useLayoutEffect(() => {
    if (open) place();
    else setStyle(undefined);
  }, [open, place]);

  useEffect(() => {
    if (!open) return;
    const onScroll = (e: Event) => {
      if (!panelRef.current?.contains(e.target as Node)) place();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", place);
    document.addEventListener("mousedown", onDown);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", place);
      document.removeEventListener("mousedown", onDown);
    };
  }, [open, place, onClose, anchor]);

  // Focus the search box, else the panel, so keys work at once.
  const placed = Boolean(style);
  useEffect(() => {
    if (!open || !placed) return;
    const el = panelRef.current;
    (el?.querySelector<HTMLElement>("[data-autofocus]") ?? el)?.focus({ preventScroll: true });
  }, [open, placed]);

  if (!open || !style) return null;
  return createPortal(
    <motion.div
      ref={panelRef}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      initial={{ opacity: 0, y: -4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.12, ease: "easeOut" }}
      style={style}
      className={`fixed z-[70] overflow-auto rounded-xl border border-b-medium bg-c-float text-t-primary shadow-2xl outline-none ${className}`}
    >
      {children}
    </motion.div>,
    document.body,
  );
}
