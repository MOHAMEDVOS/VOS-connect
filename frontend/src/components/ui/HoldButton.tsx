import { useEffect, useRef, useState } from "react";

const HOLD_MS = 1200;

/** Fires onConfirm only after the button is held down (pointer, or Space/Enter) for HOLD_MS. */
export function HoldButton({ label, onConfirm }: { label: string; onConfirm: () => void }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number>();

  const start = () => {
    if (timer.current) return;
    setHolding(true);
    timer.current = window.setTimeout(onConfirm, HOLD_MS);
  };
  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  useEffect(() => cancel, []);

  return (
    <button
      type="button"
      onPointerDown={start}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => (e.key === " " || e.key === "Enter") && !e.repeat && start()}
      onKeyUp={cancel}
      onBlur={cancel}
      className="relative inline-flex cursor-pointer select-none touch-none items-center justify-center overflow-hidden rounded-md border border-[var(--semantic-error)] min-w-[10rem] px-4 py-2.5 text-[13px] font-medium leading-none text-[var(--semantic-error)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--b-focus)]"
    >
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-[var(--semantic-error)]"
        style={{ width: holding ? "100%" : "0%", transition: holding ? `width ${HOLD_MS}ms linear` : "width 150ms ease-out" }}
      />
      <span className={`relative ${holding ? "text-white" : ""}`}>{label}</span>
    </button>
  );
}
