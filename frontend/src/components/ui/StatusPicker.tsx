import type { LeadStatus } from "../../api";

const STATUSES: LeadStatus[] = ["new", "qualified", "lost"];

export default function StatusPicker({
  value,
  onChange,
  disabled,
}: {
  value: LeadStatus;
  onChange: (s: LeadStatus) => void;
  disabled?: boolean;
}) {
  return (
    <select
      value={value}
      disabled={disabled}
      onChange={(e) => onChange(e.target.value as LeadStatus)}
      className="rounded-lg border border-b-subtle bg-surface-card px-3 py-2 text-sm outline-none focus:shadow-[0_0_0_2px_var(--b-focus)] disabled:opacity-50"
    >
      {STATUSES.map((s) => (
        <option key={s} value={s}>
          {s[0].toUpperCase() + s.slice(1)}
        </option>
      ))}
    </select>
  );
}
