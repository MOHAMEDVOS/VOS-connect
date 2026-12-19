import { INPUT } from "./styles";

export default function SearchInput({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder="Search phone number"
      aria-label="Search by phone number"
      className={`${INPUT} w-48 bg-surface-card`}
    />
  );
}
