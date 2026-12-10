import { useRef, useState, type KeyboardEvent } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import type { RangeParams } from "../api";
import { FloatingPanel } from "./ui/FloatingPanel";
import { CalendarMonth, MonthArrow, addMonths, firstOfMonth, fmtDate, fromIso, monthTitle, toIso } from "./ui/Calendar";

export type Range = { from: string; to: string };

export const ALL_TIME: Range = { from: "", to: "" };

export const rangeParams = (r: Range): RangeParams => ({ date_from: r.from, date_to: r.to });

const startOfToday = () => {
  const n = new Date();
  return new Date(n.getFullYear(), n.getMonth(), n.getDate());
};
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const span = (from: Date, to: Date): Range => ({ from: toIso(from), to: toIso(to) });

const PRESETS: { label: string; range: () => Range }[] = [
  { label: "Today", range: () => span(startOfToday(), startOfToday()) },
  { label: "Yesterday", range: () => span(addDays(startOfToday(), -1), addDays(startOfToday(), -1)) },
  { label: "Last 7 days", range: () => span(addDays(startOfToday(), -6), startOfToday()) },
  { label: "Last 30 days", range: () => span(addDays(startOfToday(), -29), startOfToday()) },
  { label: "Last 90 days", range: () => span(addDays(startOfToday(), -89), startOfToday()) },
  {
    label: "This month",
    range: () => span(new Date(startOfToday().getFullYear(), startOfToday().getMonth(), 1), startOfToday()),
  },
  {
    label: "Last month",
    range: () => {
      const t = startOfToday();
      return span(new Date(t.getFullYear(), t.getMonth() - 1, 1), new Date(t.getFullYear(), t.getMonth(), 0));
    },
  },
  { label: "All time", range: () => ALL_TIME },
];

const same = (a: Range, b: Range) => a.from === b.from && a.to === b.to;

export default function DateRangePicker({
  value,
  onChange,
  note = true,
}: {
  value: Range;
  onChange: (r: Range) => void;
  /** The line under the picker that explains how campaign numbers are counted. Off on pages that are not about campaigns. */
  note?: boolean;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(() => firstOfMonth(new Date()));
  // First click of a custom range. Nothing is sent to the page until the second click,
  // so the numbers never flash an open-ended range.
  const [draftStart, setDraftStart] = useState<string | null>(null);

  const isAll = !value.from && !value.to;
  const matched = PRESETS.find((p) => same(p.range(), value));
  const label = matched ? matched.label : `${fmtDate(value.from)} – ${fmtDate(value.to)}`;

  function openPanel() {
    setDraftStart(null);
    setView(firstOfMonth(value.from ? fromIso(value.from) : new Date()));
    setOpen(true);
  }
  function close() {
    setOpen(false);
    triggerRef.current?.focus();
  }
  function applyPreset(r: Range) {
    onChange(r);
    close();
  }
  function selectDay(iso: string) {
    if (draftStart === null) {
      setDraftStart(iso);
      return;
    }
    // Either order works: the earlier day is always From, so the API never sees an inverted range.
    onChange(iso < draftStart ? { from: iso, to: draftStart } : { from: draftStart, to: iso });
    close();
  }
  function onPanelKey(e: KeyboardEvent) {
    if (e.key === "Escape") {
      e.stopPropagation();
      close();
    }
  }

  const from = draftStart ?? value.from;
  const to = draftStart !== null ? "" : value.to;

  return (
    <div className="flex flex-col gap-2">
      <div className="relative w-fit">
        <button
          ref={triggerRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={open}
          aria-label="Date range"
          onClick={() => (open ? setOpen(false) : openPanel())}
          className="flex items-center gap-2.5 rounded-lg border border-b-strong bg-surface-soft px-3 py-2 text-sm text-t-primary outline-none transition-colors hover:bg-surface-strong focus-visible:shadow-[0_0_0_2px_var(--b-focus)]"
        >
          <CalendarDays size={15} className="shrink-0 text-t-secondary" />
          <span className={isAll ? "text-t-secondary" : "font-medium"}>{isAll ? "All time" : label}</span>
          <ChevronDown size={14} className={`shrink-0 text-t-muted transition-transform ${open ? "rotate-180" : ""}`} />
        </button>

        <FloatingPanel
          anchor={triggerRef}
          open={open}
          onClose={() => setOpen(false)}
          width={Math.min(580, window.innerWidth - 16)}
          onKeyDown={onPanelKey}
          className="flex flex-col sm:flex-row"
        >
          <aside className="flex shrink-0 flex-row gap-1 overflow-x-auto border-b border-b-divider bg-surface-soft p-2 sm:w-36 sm:flex-col sm:gap-0.5 sm:overflow-visible sm:border-b-0 sm:border-r sm:p-3">
            {PRESETS.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => applyPreset(p.range())}
                className={`shrink-0 rounded-lg px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-[var(--hover-overlay)] ${
                  matched?.label === p.label
                    ? "bg-[var(--selected-bg)] font-semibold text-[var(--selected-text)]"
                    : "text-t-secondary"
                }`}
              >
                {p.label}
              </button>
            ))}
          </aside>
          <div className="min-w-0 flex-1 p-3 sm:p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <MonthArrow dir="prev" onClick={() => setView(addMonths(view, -1))} />
              <div className="flex flex-1 justify-around text-xs font-semibold">
                <span>{monthTitle(view)}</span>
                <span className="hidden sm:inline">{monthTitle(addMonths(view, 1))}</span>
              </div>
              <MonthArrow dir="next" onClick={() => setView(addMonths(view, 1))} />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {[view, addMonths(view, 1)].map((m, i) => (
                <div key={m.getTime()} className={i === 1 ? "hidden sm:block" : ""}>
                  <CalendarMonth
                    month={m}
                    onSelect={selectDay}
                    edge={(iso) => iso === from || iso === to}
                    inRange={(iso) => Boolean(from && to && iso > from && iso < to)}
                  />
                </div>
              ))}
            </div>
            <p className="mt-2 text-center text-[11px] text-t-muted">
              {draftStart !== null ? "Now choose the last day" : "Pick a preset, or click a first and last day"}
            </p>
          </div>
        </FloatingPanel>
      </div>

      {note && !isAll && (
        <p className="max-w-[70ch] text-[12px] text-t-muted">
          Calls and texts are counted on the day they happened. Response rate counts homeowners
          who first got in touch in this range, out of everyone mailed, so it reads lower than
          the all-time rate.
        </p>
      )}
    </div>
  );
}
