import { Fragment } from "react";
import type { Contact } from "../api";
import { fmtClock, fmtDay } from "../lib/format";

/** Texts oldest first, drawn like a phone's Messages app: the homeowner's grey on the left, ours blue on the right. */
export default function TextThread({ texts, currentId }: { texts: Contact[]; currentId: string }) {
  return (
    <div
      // opens at the newest message, like Messages
      ref={(el) => { if (el) el.scrollTop = el.scrollHeight; }}
      className="custom-scrollbar flex max-h-64 flex-col gap-0.5 overflow-y-auto pr-1"
    >
      {texts.map((c, i) => {
        const mine = c.direction === "outbound";
        const prev = texts[i - 1];
        const newDay = !prev || fmtDay(c.occurred_at) !== fmtDay(prev.occurred_at);
        const turnChange = prev && prev.direction !== c.direction;
        return (
          <Fragment key={c.id}>
            {newDay && (
              <span className="my-1.5 self-center rounded-full bg-[var(--hover-overlay)] px-2.5 py-px text-[10px] font-semibold text-t-muted">
                {fmtDay(c.occurred_at)}
              </span>
            )}
            <div
              className={`flex max-w-[82%] items-end gap-2 rounded-2xl px-3 py-1.5 ${turnChange && !newDay ? "mt-1" : ""} ${
                mine
                  ? "self-end rounded-br-[4px] bg-accent text-[var(--t-on-primary)]"
                  : "self-start rounded-bl-[4px] bg-t-primary text-[var(--t-on-primary)]"
              } ${c.id === currentId ? "outline outline-1 outline-offset-1 outline-[var(--b-focus)]" : ""}`}
            >
              <p className="whitespace-pre-wrap text-[13px] leading-snug">{c.body}</p>
              <span className={`shrink-0 text-[10px] leading-snug ${"opacity-60"}`}>{fmtClock(c.occurred_at)}</span>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
}
