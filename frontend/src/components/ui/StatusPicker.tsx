import { statusColor, statusLabel, type LeadStatus } from "../../api";
import type { Statuses } from "../../hooks/useStatuses";
import { statusTint } from "../../lib/statusStyle";
import Select, { type SelectOption } from "./Select";

export default function StatusPicker({
  value,
  statuses,
  allLabel,
  onChange,
  disabled,
  className,
}: {
  value: LeadStatus;
  statuses: Statuses;
  /** Turns this into a filter: adds a first "show everything" choice with this label, value "". */
  allLabel?: string;
  onChange: (s: LeadStatus) => void;
  disabled?: boolean;
  /** Sizing, e.g. "w-44". */
  className?: string;
}) {
  const color = statusColor(value, statuses.custom);
  const items: SelectOption[] = [
    ...(allLabel ? [{ value: "", label: allLabel }] : []),
    ...statuses.names.map((s) => ({
      value: s,
      label: statusLabel(s),
      color: statusColor(s, statuses.custom),
    })),
  ];
  return (
    <Select
      value={value}
      options={items}
      onChange={onChange}
      disabled={disabled}
      className={className}
      ariaLabel={allLabel ? "Filter by status" : "Lead status"}
      style={color ? { ...statusTint(color), fontWeight: 600 } : undefined}
    />
  );
}
