interface Props {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
  label: string;
}

/** Small pill switch. A real control in place of a read-only status pill --
 *  used wherever a boolean setting should be flippable right where it's shown. */
export function Toggle({ checked, onChange, disabled, label }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className="relative inline-flex h-4.5 w-8 shrink-0 items-center rounded-full transition-colors duration-150 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      style={{
        background: checked ? "var(--accent)" : "var(--surface-soft)",
        outlineColor: "var(--b-focus)",
      }}
    >
      <span
        className="inline-block h-3 w-3 transform rounded-full bg-white shadow-sm transition-transform duration-150"
        style={{ transform: checked ? "translateX(16px)" : "translateX(3px)" }}
      />
    </button>
  );
}
