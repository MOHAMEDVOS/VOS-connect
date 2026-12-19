export function ErrorNote({ message }: { message: string }) {
  return (
    <div className="rounded-md px-4 py-3 text-[13px] font-medium text-[var(--semantic-error)] bg-[var(--semantic-error-bg)] shadow-[inset_0_0_0_1px_var(--semantic-error)]">
      {message}
    </div>
  );
}

export function SuccessNote({ message, url, linkLabel }: { message: string; url: string; linkLabel: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md px-4 py-3 text-[13px] font-medium text-[var(--semantic-success)] bg-[var(--semantic-success-bg)] shadow-[inset_0_0_0_1px_var(--semantic-success)]">
      <span>{message}</span>
      <a href={url} target="_blank" rel="noopener noreferrer" className="shrink-0 underline underline-offset-2 hover:opacity-80">
        {linkLabel}
      </a>
    </div>
  );
}
