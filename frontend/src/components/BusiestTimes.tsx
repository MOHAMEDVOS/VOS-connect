import type { Busiest } from "../api";
import { Card, Empty } from "./ui";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const hourLabel = (h: number) => (h === 0 ? "12a" : h < 12 ? `${h}a` : h === 12 ? "12p" : `${h - 12}p`);
const hourLong = (h: number) => hourLabel(h).replace(/([ap])$/, " $1m").toUpperCase();

type Bar = { label: string; title: string; value: number };

/** One colour, one series: a plain count per bar, the tallest bar is the answer. */
function Bars({ title, note, bars, labelEvery }: {
  title: string; note: string; bars: Bar[]; labelEvery: number;
}) {
  const max = Math.max(...bars.map((b) => b.value), 0);
  return (
    <Card className="p-5" lift={false}>
      <h2 className="text-sm font-semibold uppercase tracking-wider text-t-muted">{title}</h2>
      <p className="mt-1 text-[12px] text-t-muted">{note}</p>
      {max === 0 ? (
        <Empty title="No calls or texts in this range" />
      ) : (
        <>
          <div className="mt-4 flex h-[120px] items-end gap-1 border-b border-b-divider">
            {bars.map((b) => (
              <div key={b.title} title={`${b.title}: ${b.value}`} className="flex flex-1 items-end"
                style={{ height: "100%" }}>
                <div className="w-full rounded-t-[2px]"
                  style={{ height: `${(b.value / max) * 100}%`, background: "var(--accent)" }} />
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-1 text-[11px] text-t-muted">
            {bars.map((b, i) => (
              <span key={b.title} className="flex-1 text-center">{i % labelEvery === 0 ? b.label : ""}</span>
            ))}
          </div>
        </>
      )}
    </Card>
  );
}

export default function BusiestTimes({ data }: { data: Busiest }) {
  const topHour = data.hours.reduce((a, b) => (b.contacts > a.contacts ? b : a));
  const topDay = data.weekdays.reduce((a, b) => (b.contacts > a.contacts ? b : a));
  const note = `Times are in ${data.timezone.replace("_", " ")}.`;
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      <Bars title="Contacts by hour" labelEvery={3}
        note={topHour.contacts ? `Busiest hour: ${hourLong(topHour.hour)}. ${note}` : note}
        bars={data.hours.map((h) => ({ label: hourLabel(h.hour), title: hourLong(h.hour), value: h.contacts }))} />
      <Bars title="Contacts by day of week" labelEvery={1}
        note={topDay.contacts ? `Busiest day: ${DAYS[topDay.dow - 1]}. ${note}` : note}
        bars={data.weekdays.map((d) => ({ label: DAYS[d.dow - 1].slice(0, 3), title: DAYS[d.dow - 1], value: d.contacts }))} />
    </div>
  );
}
