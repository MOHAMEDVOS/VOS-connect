import type { DailyPoint } from "../api";
import { Card, Empty } from "./ui";

const CHART_H = 140;
const MAX_BARS = 60;

const parseDay = (day: string) => {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(y, m - 1, d);
};
const fmtDay = (day: string) =>
  parseDay(day).toLocaleDateString(undefined, { month: "short", day: "numeric" });

type Bar = { label: string; calls: number; texts: number };

/** Long ranges are summed into equal buckets so the chart never exceeds MAX_BARS. */
function toBars(points: DailyPoint[]): Bar[] {
  const size = Math.ceil(points.length / MAX_BARS);
  const bars: Bar[] = [];
  for (let i = 0; i < points.length; i += size) {
    const group = points.slice(i, i + size);
    const first = fmtDay(group[0].day);
    const last = fmtDay(group[group.length - 1].day);
    bars.push({
      label: group.length > 1 ? `${first} – ${last}` : first,
      calls: group.reduce((n, p) => n + p.calls, 0),
      texts: group.reduce((n, p) => n + p.texts, 0),
    });
  }
  return bars;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Calls (accent) stacked on texts (gray), one bar per day. Hand-built like the funnel chart. */
export default function DailyChart({ points, title }: { points: DailyPoint[]; title: string }) {
  const bars = toBars(points);
  const max = Math.max(...bars.map((b) => b.calls + b.texts), 0);

  return (
    <Card className="p-5" lift={false}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">{title}</h2>
        <div className="flex items-center gap-4 text-[12px] text-t-muted">
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--accent)" }} />Calls
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "var(--b-strong)" }} />Texts
          </span>
        </div>
      </div>

      {max === 0 ? (
        <Empty title="No calls or texts in this range" />
      ) : (
        <>
          <div className="mt-4 flex items-end gap-px border-b border-b-divider" style={{ height: CHART_H }}>
            {bars.map((b, i) => (
              <div
                key={i}
                title={`${b.label}: ${plural(b.calls, "call")}, ${plural(b.texts, "text")}`}
                className="flex flex-1 flex-col justify-end"
                style={{ height: "100%" }}
              >
                <div style={{ height: `${(b.texts / max) * 100}%`, background: "var(--b-strong)" }} />
                <div style={{ height: `${(b.calls / max) * 100}%`, background: "var(--accent)" }} />
              </div>
            ))}
          </div>
          <div className="tabular mt-2 flex justify-between text-[11px] text-t-muted">
            <span>{fmtDay(points[0].day)}</span>
            <span>peak {max.toLocaleString()} per {points.length > MAX_BARS ? "bar" : "day"}</span>
            <span>{fmtDay(points[points.length - 1].day)}</span>
          </div>
        </>
      )}
    </Card>
  );
}
