import type { Busiest } from "../api";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const hourLabel = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? "AM" : "PM"}`;

/** One plain sentence instead of a chart: when contacts come in most. */
export default function BusiestTimes({ data }: { data: Busiest }) {
  const top = <T extends { contacts: number }>(rows: T[]) =>
    rows.reduce((a, b) => (b.contacts > a.contacts ? b : a));
  const hour = top(data.hours);
  const day = top(data.weekdays);
  if (hour.contacts === 0) return <p className="text-[13px] text-t-muted">No calls or texts in this range.</p>;
  return (
    <p className="text-[13px] text-t-secondary">
      Most contacts come in around <strong className="text-t-primary">{hourLabel(hour.hour)}</strong>, on{" "}
      <strong className="text-t-primary">{DAYS[day.dow - 1]}s</strong>{" "}
      <span className="text-t-muted">({data.timezone.replace(/_/g, " ")} time)</span>
    </p>
  );
}
