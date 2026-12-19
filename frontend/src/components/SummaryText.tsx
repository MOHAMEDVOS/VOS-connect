const LINE = /^([A-Z][A-Za-z &/-]{1,40}):\s*(.+)$/;

/** The AI summary: "Label: value" lines become a label column and a white value column; any other line stays plain. */
export default function SummaryText({ text }: { text: string }) {
  return (
    <div className="flex flex-col divide-y divide-b-subtle text-[13px] leading-snug">
      {text.split("\n").filter(Boolean).map((line, i) => {
        const m = LINE.exec(line);
        return m ? (
          <div key={i} className="grid grid-cols-[7.5rem_minmax(0,1fr)] gap-x-4 py-1.5 first:pt-0">
            <span className="pt-px text-[11px] font-semibold uppercase tracking-[0.06em] text-t-muted">{m[1]}</span>
            <span className="text-t-primary">{m[2]}</span>
          </div>
        ) : (
          <p key={i} className="py-1.5 text-t-primary first:pt-0">{line}</p>
        );
      })}
    </div>
  );
}
