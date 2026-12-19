import { STATUS_COLORS } from "../../lib/statusStyle";

export default function ColorSwatches({ value, onChange }: { value: string; onChange: (color: string) => void }) {
  return (
    <span className="flex items-center gap-1.5">
      {STATUS_COLORS.map((c) => (
        <button
          key={c}
          type="button"
          aria-label={`Use color ${c}`}
          onClick={() => onChange(c)}
          className="h-6 w-6 rounded-full"
          style={{ background: c, outline: value === c ? "2px solid var(--b-focus)" : "none", outlineOffset: "2px" }}
        />
      ))}
    </span>
  );
}
