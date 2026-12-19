import { Card } from "./Card";

export function StatTile({
  label,
  value,
  sub,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  accent?: string;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-center gap-2">
        {accent && (
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{ background: accent }}
            aria-hidden="true"
          />
        )}
        <span className="mono-label">{label}</span>
      </div>
      <div className="tabular mt-2 text-[32px] font-semibold leading-none tracking-[-1.28px] text-t-primary">
        {value}
      </div>
      {sub && <div className="tabular mt-2 text-[12px] text-t-muted">{sub}</div>}
    </Card>
  );
}
