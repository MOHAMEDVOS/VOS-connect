import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { Check, ChevronDown } from "lucide-react";
import { FloatingPanel } from "./FloatingPanel";

export type SelectOption = {
  value: string;
  label: string;
  /** Small coloured dot before the label (lead statuses use it). */
  color?: string;
};

/** Dropdown that replaces the browser's <select>: same look in both themes,
 *  coloured options, search once the list gets long, and keyboard control
 *  (arrows, Enter, Escape). The list opens in a pop-up that tables and modals cannot crop. */
export default function Select({
  value, onChange, options, placeholder = "Select…", disabled, ariaLabel, className = "", style, searchable,
}: {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  disabled?: boolean;
  ariaLabel?: string;
  /** Sizing, e.g. "w-44". Default is the full width of the parent. */
  className?: string;
  /** Applied to the closed button only (the status colour). */
  style?: CSSProperties;
  /** Defaults to on when there are more than 8 options. */
  searchable?: boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);

  const showSearch = searchable ?? options.length > 8;
  const needle = q.trim().toLowerCase();
  const shown = needle ? options.filter((o) => o.label.toLowerCase().includes(needle)) : options;
  const selected = options.find((o) => o.value === value);

  useEffect(() => {
    listRef.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" });
  }, [active, open]);

  function openPanel() {
    setQ("");
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  }
  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }
  function pick(v: string) {
    onChange(v);
    close();
  }

  function onTriggerKey(e: KeyboardEvent) {
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      openPanel();
    }
  }
  function onPanelKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, shown.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      if (shown[active]) pick(shown[active].value);
    }
  }

  return (
    <div className={`relative ${className || "w-full"}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? setOpen(false) : openPanel())}
        onKeyDown={onTriggerKey}
        style={style}
        className="flex w-full items-center justify-between gap-2 rounded-lg border border-b-strong bg-surface-soft px-3 py-2 text-left text-sm text-t-primary outline-none transition-colors hover:bg-surface-strong focus-visible:shadow-[0_0_0_2px_var(--b-focus)] disabled:cursor-not-allowed disabled:opacity-50"
      >
        <span className={`flex min-w-0 items-center gap-2 ${selected ? "" : "text-t-muted"}`}>
          {selected?.color && <Dot color={selected.color} />}
          <span className="truncate">{selected ? selected.label : placeholder}</span>
        </span>
        <ChevronDown size={14} className={`shrink-0 text-t-muted transition-transform ${open ? "rotate-180" : ""}`} />
      </button>

      <FloatingPanel
        anchor={triggerRef}
        open={open}
        onClose={() => setOpen(false)}
        minWidth={208}
        onKeyDown={onPanelKey}
        className="p-1.5"
      >
        {showSearch && (
          <div className="mb-1.5 border-b border-b-divider pb-1.5">
            <input
              data-autofocus
              value={q}
              onChange={(e) => { setQ(e.target.value); setActive(0); }}
              placeholder="Type to search…"
              aria-label="Search options"
              className="w-full rounded-md border border-b-subtle bg-surface-input px-2.5 py-1.5 text-xs text-t-primary outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]"
            />
          </div>
        )}
        <div ref={listRef} role="listbox" className="custom-scrollbar max-h-60 overflow-y-auto">
          {shown.length === 0 ? (
            <div className="px-2.5 py-3 text-center text-xs text-t-muted">No matches</div>
          ) : (
            shown.map((o, i) => {
              const isSelected = o.value === value;
              return (
                <button
                  key={o.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  data-active={i === active}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => pick(o.value)}
                  className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors ${
                    isSelected
                      ? "bg-[var(--selected-bg)] font-semibold text-[var(--selected-text)]"
                      : i === active
                        ? "bg-[var(--hover-overlay)]"
                        : ""
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    {o.color && <Dot color={o.color} />}
                    <span className="truncate">{o.label}</span>
                  </span>
                  {isSelected && <Check size={14} className="shrink-0 text-[var(--selected-check)]" />}
                </button>
              );
            })
          )}
        </div>
      </FloatingPanel>
    </div>
  );
}

function Dot({ color }: { color: string }) {
  return <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />;
}
