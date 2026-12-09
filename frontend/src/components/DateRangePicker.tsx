import type { RangeParams } from "../api";

export type Range = { from: string; to: string };

export const ALL_TIME: Range = { from: "", to: "" };

export const rangeParams = (r: Range): RangeParams => ({ date_from: r.from, date_to: r.to });

// Local calendar date, not toISOString(): that is UTC and lands a day off in the evening.
const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function lastDays(n: number): Range {
  const start = new Date();
  start.setDate(start.getDate() - (n - 1));
  return { from: ymd(start), to: ymd(new Date()) };
}

const PICKS = [
  { label: "7d", days: 7 },
  { label: "30d", days: 30 },
  { label: "90d", days: 90 },
] as const;

const INPUT =
  "rounded-lg border border-b-subtle bg-surface-card px-3 py-1.5 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)]";
const PILL = "rounded-full px-3.5 py-1.5 text-sm font-medium transition-colors";
const PILL_ON = "bg-accent text-[var(--t-on-primary)]";
const PILL_OFF =
  "border border-b-subtle bg-surface-card text-t-secondary hover:bg-[var(--hover-overlay)]";

export default function DateRangePicker({
  value,
  onChange,
}: {
  value: Range;
  onChange: (r: Range) => void;
}) {
  const isAll = !value.from && !value.to;
  const isPick = (days: number) => {
    const r = lastDays(days);
    return r.from === value.from && r.to === value.to;
  };
  // Keep From <= To as the user edits, so the API never sees an inverted range.
  const setFrom = (from: string) => onChange({ from, to: value.to && from > value.to ? from : value.to });
  const setTo = (to: string) => onChange({ to, from: value.from && to < value.from ? to : value.from });

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        {PICKS.map((p) => (
          <button
            key={p.label}
            onClick={() => onChange(lastDays(p.days))}
            className={`${PILL} ${isPick(p.days) ? PILL_ON : PILL_OFF}`}
          >
            {p.label}
          </button>
        ))}
        <button
          onClick={() => onChange(ALL_TIME)}
          className={`${PILL} ${isAll ? PILL_ON : PILL_OFF}`}
        >
          All
        </button>
        <input type="date" value={value.from} onChange={(e) => setFrom(e.target.value)}
          aria-label="From date" className={`${INPUT} ml-2`} />
        <span className="text-[13px] text-t-muted">to</span>
        <input type="date" value={value.to} onChange={(e) => setTo(e.target.value)}
          aria-label="To date" className={INPUT} />
      </div>
      {!isAll && (
        <p className="max-w-[70ch] text-[12px] text-t-muted">
          Calls and texts are counted on the day they happened. Response rate counts homeowners
          who first got in touch in this range, out of everyone mailed, so it reads lower than
          the all-time rate.
        </p>
      )}
    </div>
  );
}
