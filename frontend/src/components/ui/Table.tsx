import type { TdHTMLAttributes, ThHTMLAttributes } from "react";

export function Th({
  children,
  className = "",
  dense = false,
  ...rest
}: ThHTMLAttributes<HTMLTableCellElement> & { dense?: boolean }) {
  const size = dense ? "px-3 py-2 tracking-[0.08em]" : "px-4 py-3 tracking-[0.1em]";
  return (
    <th
      className={`sticky top-0 z-30 bg-surface-card text-left text-[11px] font-semibold uppercase text-t-secondary whitespace-nowrap border-b border-b-subtle ${size} ${className}`}
      {...rest}
    >
      {children}
    </th>
  );
}

export function Td({
  children,
  className = "",
  ...rest
}: TdHTMLAttributes<HTMLTableCellElement>) {
  return (
    <td className={`px-3 py-2.5 text-[13px] align-middle ${className}`} {...rest}>
      {children}
    </td>
  );
}
