import { useEffect, useRef } from "react";

interface Props {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  "aria-label"?: string;
}

/** Native checkbox, VOS-tinted. Indeterminate is a DOM property, not an HTML
 *  attribute, so it has to be set imperatively via a ref. */
export function Checkbox({ checked, indeterminate = false, onChange, ...rest }: Props) {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      className="h-3.5 w-3.5 cursor-pointer rounded-[3px] accent-accent"
      {...rest}
    />
  );
}
