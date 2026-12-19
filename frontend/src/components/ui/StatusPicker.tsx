import type { LeadStatus } from "../../api";
import type { Statuses } from "../../hooks/useStatuses";
import { statusColor, statusLabel, statusTint } from "../../lib/statusStyle";
import Select, { type SelectOption } from "./Select";

export default function StatusPicker({
  value,
  statuses,
  allLabel,
  onChange,
  className,
}: {
  value: LeadStatus;
  statuses: Statuses;
  /** Adds a first "show everything" option with value "". */
  allLabel?: string;
  onChange: (s: LeadStatus) => void;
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
      ariaLabel={allLabel ? "Filter by status" : "Lead status"}
      style={{ ...statusTint(color), fontWeight: 600 }}
    />
  );
}
