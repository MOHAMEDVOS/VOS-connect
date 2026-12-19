import { useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays } from "lucide-react";
import { FloatingPanel } from "./FloatingPanel";
import { FIELD_TRIGGER } from "./styles";
import { CalendarMonth, MonthArrow, addMonths, firstOfMonth, fmtDate, fromIso, monthTitle, toIso } from "./Calendar";

/** `value` is YYYY-MM-DD, or "" for no date. */
export default function DatePicker({
  value, onChange, placeholder = "Select date", className = "",
}: {
  value: string;
  onChange: (iso: string) => void;
  placeholder?: string;
  className?: string;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => firstOfMonth(new Date()));

  function openPanel() {
    setView(firstOfMonth(value ? fromIso(value) : new Date()));
    setOpen(true);
  }
  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }
  function pick(iso: string) {
    onChange(iso);
    close();
  }
  function onPanelKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  }

  return (
    <div className={`relative ${className || "w-full"}`}>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPanel())}
        className={FIELD_TRIGGER}
      >
        <span className={value ? "" : "text-t-muted"}>{value ? fmtDate(value) : placeholder}</span>
        <CalendarDays size={14} className="shrink-0 text-t-muted" />
      </button>

      <FloatingPanel
        anchor={triggerRef}
        open={open}
        onClose={() => setOpen(false)}
        width={280}
        onKeyDown={onPanelKey}
        className="p-3"
      >
        <div className="mb-2 flex items-center justify-between">
          <MonthArrow dir="prev" onClick={() => setView(addMonths(view, -1))} />
          <span className="text-xs font-semibold">{monthTitle(view)}</span>
          <MonthArrow dir="next" onClick={() => setView(addMonths(view, 1))} />
        </div>
        <CalendarMonth month={view} edge={(iso) => iso === value} onSelect={pick} />
        <div className="mt-2 flex justify-center border-t border-b-divider pt-2">
          <button
            type="button"
            onClick={() => pick(toIso(new Date()))}
            className="rounded-md px-2.5 py-1 text-xs font-medium text-accent-text transition-colors hover:bg-[var(--hover-overlay)]"
          >
            Today
          </button>
        </div>
      </FloatingPanel>
    </div>
  );
}
