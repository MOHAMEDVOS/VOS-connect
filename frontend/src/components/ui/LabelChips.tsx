import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Label } from "../../api";
import { Checkbox } from "./Checkbox";

export default function LabelChips({
  leadLabels,
  allLabels,
  onChange,
}: {
  leadLabels: Label[];
  allLabels: Label[];
  onChange: (labelIds: string[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const ref = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    function onClickOutside(e: MouseEvent) {
      const target = e.target as Node;
      if (ref.current?.contains(target)) return;
      if (popoverRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onClickOutside);
    return () => document.removeEventListener("mousedown", onClickOutside);
  }, [open]);

  function toggle(labelId: string) {
    const ids = leadLabels.some((l) => l.id === labelId)
      ? leadLabels.filter((l) => l.id !== labelId).map((l) => l.id)
      : [...leadLabels.map((l) => l.id), labelId];
    onChange(ids);
  }

  return (
    <div ref={ref} className="relative inline-flex flex-wrap items-center gap-1">
      {leadLabels.map((l) => (
        <span
          key={l.id}
          className="inline-flex items-center rounded-full border px-2 py-0.5 text-[12px] font-medium"
          style={{ background: `${l.color}1a`, color: l.color, borderColor: `${l.color}1a` }}
        >
          {l.name}
        </span>
      ))}
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (!open && buttonRef.current) {
            const r = buttonRef.current.getBoundingClientRect();
            setPos({ top: r.bottom + 4, left: r.left });
          }
          setOpen((o) => !o);
        }}
        className="inline-flex h-5 w-5 items-center justify-center rounded-full border border-b-subtle text-t-muted hover:bg-[var(--hover-overlay)]"
        aria-label="Edit labels"
      >
        +
      </button>
      {open &&
        createPortal(
          <div
            ref={popoverRef}
            onClick={(e) => e.stopPropagation()}
            style={{ position: "fixed", top: pos.top, left: pos.left }}
            className="z-50 w-48 rounded-lg border border-b-subtle bg-surface-card p-2 shadow-lg"
          >
            {allLabels.length === 0 && (
              <p className="px-1 py-1 text-[12px] text-t-muted">No labels yet.</p>
            )}
            {allLabels.map((l) => (
              <label
                key={l.id}
                className="flex items-center gap-2 rounded px-1 py-1 text-[13px] hover:bg-[var(--hover-overlay)]"
              >
                <Checkbox
                  checked={leadLabels.some((x) => x.id === l.id)}
                  onChange={() => toggle(l.id)}
                />
                <span
                  className="inline-block h-2 w-2 rounded-full"
                  style={{ background: l.color }}
                />
                {l.name}
              </label>
            ))}
          </div>,
          document.body
        )}
    </div>
  );
}
