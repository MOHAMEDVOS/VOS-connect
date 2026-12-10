import type { Busiest } from "../api";
import { Card } from "./ui/Card";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;
const CHART_H = 88;

type Bar = { key: string; title: string; value: number; axis: string };

/** Vertical bars on one shared scale. The tallest bar is the accent colour and carries
 *  its number; the rest are muted so the peak is the first thing the eye lands on. */
function BarChart({ bars, ariaLabel }: { bars: Bar[]; ariaLabel: string }) {
  const max = Math.max(...bars.map((b) => b.value), 1);
  const peak = bars.reduce((a, b) => (b.value > a.value ? b : a)).key;
  return (
    <div role="img" aria-label={ariaLabel}>
      <div className="flex items-end gap-[3px]" style={{ height: CHART_H }}>
        {bars.map((b) => (
          <div key={b.key} title={b.title} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
            {b.key === peak && (
              <span className="tabular text-[11px] font-semibold text-t-primary">{b.value}</span>
            )}
            <div
              className="w-full rounded-t-[3px] transition-[height] duration-300"
              style={{
                height: Math.max((b.value / max) * (CHART_H - 18), b.value > 0 ? 3 : 2),
                background: b.key === peak ? "var(--chart-primary)" : b.value > 0 ? "var(--surface-strong)" : "var(--surface-soft)",
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex h-3 gap-[3px]">
        {bars.map((b) => (
          <span key={b.key} className="relative min-w-0 flex-1">
            {/* Centred on its bar even when wider than the bar (hour labels span 3 bars). */}
            <span className="absolute left-1/2 -translate-x-1/2 whitespace-nowrap text-[10px] text-t-muted">{b.axis}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

function Peak({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="mono-label">{label}</div>
      <div className="mt-1 text-[24px] font-semibold leading-none text-t-primary">{value}</div>
    </div>
  );
}

/** When contacts come in: the busiest hour and weekday up top, then both distributions. */
export default function BusiestTimes({ data }: { data: Busiest }) {
  const top = <T extends { contacts: number }>(rows: T[]) =>
    rows.reduce((a, b) => (b.contacts > a.contacts ? b : a));
  const hour = top(data.hours);
  const day = top(data.weekdays);
  if (hour.contacts === 0) return <p className="text-[13px] text-t-muted">No calls or texts in this range.</p>;

  const dayBars: Bar[] = data.weekdays.map((d) => ({
    key: String(d.dow),
    title: `${DAYS[d.dow - 1]}: ${d.contacts} contacts`,
    value: d.contacts,
    axis: DAYS[d.dow - 1].slice(0, 3),
  }));
  const hourBars: Bar[] = data.hours.map((h) => ({
    key: String(h.hour),
    title: `${hourLabel(h.hour)}: ${h.contacts} contacts`,
    value: h.contacts,
    axis: h.hour % 3 === 0 ? hourLabel(h.hour) : "",
  }));

  return (
    <Card className="p-5" lift={false}>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex gap-10">
          <Peak label="Busiest hour" value={hourLabel(hour.hour)} />
          <Peak label="Busiest day" value={`${DAYS[day.dow - 1]}s`} />
        </div>
        <span className="text-[12px] text-t-muted">
          Calls and texts, {data.timezone.replace(/_/g, " ")} time
        </span>
      </div>
      <p className="mt-3 text-[12px] text-t-muted">
        The hour and weekday when the most calls and texts arrive, counted separately.
      </p>
      <div className="mt-6 grid grid-cols-1 gap-8 md:grid-cols-[1fr_2fr]">
        <div>
          <div className="mb-2 text-[12px] font-medium text-t-secondary">By day of week</div>
          <BarChart bars={dayBars} ariaLabel={`Contacts by weekday. Busiest: ${DAYS[day.dow - 1]}`} />
        </div>
        <div>
          <div className="mb-2 text-[12px] font-medium text-t-secondary">By hour of day</div>
          <BarChart bars={hourBars} ariaLabel={`Contacts by hour. Busiest: ${hourLabel(hour.hour)}`} />
        </div>
      </div>
    </Card>
  );
}
