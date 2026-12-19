import type { Statuses } from "../hooks/useStatuses";
import { statusColor, statusLabel } from "../lib/statusStyle";
import { statusTint } from "../lib/tint";
import Select, { type SelectOption } from "./ui/Select";

/** Lead-status dropdown, each status in its own colour. `allLabel` adds a first "show everything" option with value "". */
export default function StatusPicker({
  value,
  statuses,
  allLabel,
  ariaLabel,
  onChange,
  className,
}: {
  value: string;
  statuses: Statuses;
  allLabel?: string;
  ariaLabel: string;
  onChange: (s: string) => void;
  className?: string;
}) {
  const color = statusColor(value, statuses.custom);
  const items: SelectOption[] = [
    ...(allLabel ? [{ value: "", label: allLabel }] : []),
    ...statuses.names.map((s) => ({
      value: s,
      label: statusLabel(s, statuses.custom),
      color: statusColor(s, statuses.custom),
    })),
  ];
  return (
    <Select
      value={value}
      options={items}
      onChange={onChange}
      className={className}
      ariaLabel={ariaLabel}
      style={{ ...statusTint(color), fontWeight: 600 }}
    />
  );
}
