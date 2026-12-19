import type { ReactNode } from "react";

/** An expanded row's two halves: the AI summary on the left, the call's transcript or the text conversation pinned to the right edge. */
export default function DetailColumns({ summary, aside }: { summary: ReactNode; aside: ReactNode }) {
  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_380px]">
      <div className="flex min-w-0 max-w-[72ch] flex-col gap-2">{summary}</div>
      <div className="flex min-w-0 flex-col gap-2">{aside}</div>
    </div>
  );
}
