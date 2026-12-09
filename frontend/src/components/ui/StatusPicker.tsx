import { BUILTIN_STATUSES, type CustomStatus, type LeadStatus } from "../../api";

/** The dropdown always offers New/Interested/Not interested first, then whatever
 *  custom statuses this tenant has defined in Settings. */
export function statusOptions(customStatuses: CustomStatus[]): string[] {
  return [...BUILTIN_STATUSES, ...customStatuses.map((s) => s.name)];
}

export default function StatusPicker({
  value,
  options,
  onChange,
  disabled,
}: {
  value: LeadStatus;
  options: string[];
  onChange: (s: LeadStatus) => void;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value)}
      className="rounded-lg border border-b-subtle bg-surface-card px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)] disabled:opacity-50"
    >
      {options.map((s) => (
        <option key={s} value={s}>
          {s[0].toUpperCase() + s.slice(1)}
        </option>
      ))}
    </select>
  );
}
