export default function ColorSwatches({
  colors,
  value,
  onChange,
}: {
  colors: readonly string[];
  value: string;
  onChange: (color: string) => void;
}) {
  return (
    <span className="flex items-center gap-1.5">
      {colors.map((c) => (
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
