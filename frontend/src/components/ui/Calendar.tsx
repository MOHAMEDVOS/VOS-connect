import { ChevronLeft, ChevronRight } from "lucide-react";

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

/** Local calendar date as YYYY-MM-DD. Never toISOString(): that is UTC and lands a day off in the evening. */
export const toIso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function fromIso(value: string): Date {
  const [y, m, d] = value.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export const fmtDate = (value: string) => {
  const [y, m, d] = value.split("-");
  return `${m}/${d}/${y}`;
};

export const monthTitle = (d: Date) => d.toLocaleDateString("en-US", { month: "long", year: "numeric" });

export const firstOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);

export const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

export function MonthArrow({ dir, onClick }: { dir: "prev" | "next"; onClick: () => void }) {
  const Icon = dir === "prev" ? ChevronLeft : ChevronRight;
  return (
    <button
      type="button"
      aria-label={dir === "prev" ? "Previous month" : "Next month"}
      onClick={onClick}
      className="rounded-md p-1.5 text-t-secondary transition-colors hover:bg-[var(--hover-overlay)] hover:text-t-primary"
    >
      <Icon size={16} />
    </button>
  );
}

/** One month grid. `edge` days are solid (the picked day, or the ends of a range);
 *  `inRange` days between the ends get a soft band. */
export function CalendarMonth({
  month, onSelect, edge, inRange,
}: {
  month: Date;
  onSelect: (iso: string) => void;
  edge: (iso: string) => boolean;
  inRange?: (iso: string) => boolean;
}) {
  const year = month.getFullYear();
  const m = month.getMonth();
  const lead = new Date(year, m, 1).getDay();
  const days = new Date(year, m + 1, 0).getDate();
  const cells = Math.ceil((lead + days) / 7) * 7;
  const today = toIso(new Date());

  return (
    <div className="min-w-0 flex-1">
      <div className="mb-1 grid grid-cols-7">
        {WEEKDAYS.map((d) => (
          <span key={d} className="py-0.5 text-center text-[10px] font-semibold uppercase text-t-muted">{d}</span>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-y-0.5">
        {Array.from({ length: cells }, (_, i) => {
          const day = i - lead + 1;
          if (day < 1 || day > days) return <span key={i} className="h-8" />;
          const iso = toIso(new Date(year, m, day));
          const isEdge = edge(iso);
          const band = !isEdge && inRange?.(iso);
          return (
            <button
              key={i}
              type="button"
              aria-label={new Date(year, m, day).toLocaleDateString("en-US", { dateStyle: "full" })}
              aria-pressed={isEdge}
              onClick={() => onSelect(iso)}
              style={
                isEdge
                  ? { background: "var(--accent)", color: "var(--t-on-primary)" }
                  : band
                    ? { background: "var(--selected-bg)" }
                    : undefined
              }
              className={`mx-auto flex h-8 w-8 items-center justify-center rounded-full text-xs transition-colors ${
                isEdge
                  ? "font-semibold"
                  : `hover:bg-[var(--hover-overlay)] ${iso === today ? "font-semibold ring-1 ring-b-focus" : ""}`
              }`}
            >
              {day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
