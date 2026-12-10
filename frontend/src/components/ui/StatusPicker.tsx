import { BUILTIN_STATUSES, statusColor, type CustomStatus, type LeadStatus } from "../../api";
import { statusTint } from "../../lib/statusStyle";
import Select, { type SelectOption } from "./Select";

/** The dropdown always offers New/Interested/Not interested first, then whatever
 *  custom statuses this tenant has defined in Settings. */
export function statusOptions(customStatuses: CustomStatus[]): string[] {
  return [...BUILTIN_STATUSES, ...customStatuses.map((s) => s.name)];
}

export default function StatusPicker({
  value,
  options,
  customStatuses,
  allLabel,
  onChange,
  disabled,
  className,
}: {
  value: LeadStatus;
  options: string[];
  customStatuses?: CustomStatus[] | null;
  /** Turns this into a filter: adds a first "show everything" choice with this label, value "". */
  allLabel?: string;
  onChange: (s: LeadStatus) => void;
  disabled?: boolean;
  /** Sizing, e.g. "w-44". */
  className?: string;
}) {
  const color = statusColor(value, customStatuses);
  const items: SelectOption[] = [
    ...(allLabel ? [{ value: "", label: allLabel }] : []),
    ...options.map((s) => ({
      value: s,
      label: s[0].toUpperCase() + s.slice(1),
      color: statusColor(s, customStatuses) ?? undefined,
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
