export function Empty({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="p-10 text-center">
      <p className="text-[14px] font-medium text-t-primary">{title}</p>
      {hint && <p className="mt-1 text-[13px] text-t-muted">{hint}</p>}
    </div>
  );
}
