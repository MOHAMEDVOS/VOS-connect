import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { TranscriptWord } from "../api";

interface Props {
  words: TranscriptWord[] | null | undefined;
  audioEl: HTMLAudioElement | null;
  fallbackText: string;
  /** Tailwind max-height class for the scrolling text; the cell uses it to show part of a call. */
  maxHeight?: string;
}

/** Index of the word active at `time`: the last word that has started by then, or -1.
 *  Words are in time order, so a binary search finds it. */
function findActiveIndex(words: TranscriptWord[], time: number): number {
  let lo = 0;
  let hi = words.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start <= time) {
      found = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return found;
}

interface Segment {
  speaker: string | null;
  from: number; // first word index
  to: number; // one past the last word index
}

function buildSegments(words: TranscriptWord[]): Segment[] {
  const segments: Segment[] = [];
  words.forEach((w, i) => {
    const speaker = w.speaker ?? null;
    const last = segments[segments.length - 1];
    if (last && last.speaker === speaker) last.to = i + 1;
    else segments.push({ speaker, from: i, to: i + 1 });
  });
  return segments;
}

const BOX = "overflow-hidden rounded-xl border border-b-medium bg-surface-card";
const SCROLL = "custom-scrollbar overflow-y-auto px-3 py-2.5 text-[12px] leading-relaxed text-t-secondary";
const AUTO_SCROLL_PAUSE_MS = 3000;

/** The call transcript. With words and a playing audio element, the word being spoken is
 *  highlighted and the box follows it; otherwise it shows the plain text. */
export default function TranscriptBox({ words, audioEl, fallbackText, maxHeight = "max-h-[220px]" }: Props) {
  if (!words?.length) {
    return (
      <div className={BOX}>
        <div className={`${SCROLL} ${maxHeight}`}>
          <pre className="whitespace-pre-wrap font-sans">{fallbackText || "No speech was detected."}</pre>
        </div>
      </div>
    );
  }
  if (!audioEl) {
    return (
      <Frame hint="Press Play, then click a word to jump there">
        <div className={`${SCROLL} ${maxHeight}`}>
          <pre className="whitespace-pre-wrap font-sans">{fallbackText || "No speech was detected."}</pre>
        </div>
      </Frame>
    );
  }
  return <KaraokeBox words={words} audioEl={audioEl} maxHeight={maxHeight} />;
}

function Frame({ hint, children }: { hint: string; children: ReactNode }) {
  return (
    <div className={BOX}>
      <div className="flex items-center gap-2 border-b border-b-subtle px-3 py-2">
        <span className="text-[11px] font-semibold text-t-primary">Transcript</span>
        <span className="ml-auto text-[11px] text-t-secondary">{hint}</span>
      </div>
      {children}
    </div>
  );
}

type WordState = "past" | "active" | "future";

interface WordButtonProps {
  index: number;
  word: string;
  start: number;
  state: WordState;
  onPick: (time: number) => void;
  register: (index: number, el: HTMLButtonElement | null) => void;
}

const WORD_BASE =
  "inline-block cursor-pointer rounded px-0.5 transition-colors duration-100 " +
  "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[color:var(--b-focus)]";

const WORD_STATE: Record<WordState, string> = {
  active: "bg-t-primary font-semibold text-t-on-primary underline underline-offset-2 motion-safe:scale-[1.04]",
  past: "text-t-muted hover:bg-[var(--surface-soft)]",
  future: "text-t-primary hover:bg-[var(--surface-soft)]",
};

// memo + primitive props: a new active word re-renders only the two words that changed.
const WordButton = memo(function WordButton({ index, word, start, state, onPick, register }: WordButtonProps) {
  return (
    <>
      <button
        type="button"
        ref={(el) => register(index, el)}
        onClick={() => onPick(start)}
        aria-current={state === "active" ? "true" : undefined}
        className={`${WORD_BASE} ${WORD_STATE[state]}`}
      >
        {word}
      </button>{" "}
    </>
  );
});

function KaraokeBox({ words, audioEl, maxHeight }: { words: TranscriptWord[]; audioEl: HTMLAudioElement; maxHeight: string }) {
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const wordEls = useRef<(HTMLButtonElement | null)[]>([]);
  const pausedUntil = useRef(0); // auto-scroll is paused until this time after the user scrolls
  const autoScrollTop = useRef(-1); // scrollTop we set ourselves, so our own scrolls do not count as the user's
  const segments = useMemo(() => buildSegments(words), [words]);

  const register = useCallback((i: number, el: HTMLButtonElement | null) => {
    wordEls.current[i] = el;
  }, []);

  const jumpTo = useCallback(
    (time: number) => {
      audioEl.currentTime = time;
      // play() rejects if the user pauses again before it starts; nothing to undo then.
      if (audioEl.paused) void audioEl.play().catch(() => {});
    },
    [audioEl]
  );

  useEffect(() => {
    let frame = 0;
    const update = () => setActive(findActiveIndex(words, audioEl.currentTime));
    const tick = () => {
      update();
      frame = requestAnimationFrame(tick);
    };
    const start = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(tick);
    };
    const stop = () => cancelAnimationFrame(frame);
    const onEnded = () => {
      stop();
      setActive(-1);
    };

    audioEl.addEventListener("play", start);
    audioEl.addEventListener("pause", stop);
    audioEl.addEventListener("ended", onEnded);
    audioEl.addEventListener("seeked", update);
    if (audioEl.paused) update();
    else start();

    return () => {
      stop();
      audioEl.removeEventListener("play", start);
      audioEl.removeEventListener("pause", stop);
      audioEl.removeEventListener("ended", onEnded);
      audioEl.removeEventListener("seeked", update);
    };
  }, [audioEl, words]);

  useEffect(() => {
    const box = boxRef.current;
    const el = wordEls.current[active];
    if (!box || !el || Date.now() < pausedUntil.current) return;
    const boxRect = box.getBoundingClientRect();
    const wordRect = el.getBoundingClientRect();
    const margin = 8;
    if (wordRect.top < boxRect.top) box.scrollTop -= boxRect.top - wordRect.top + margin;
    else if (wordRect.bottom > boxRect.bottom) box.scrollTop += wordRect.bottom - boxRect.bottom + margin;
    autoScrollTop.current = box.scrollTop;
  }, [active]);

  const onScroll = () => {
    const box = boxRef.current;
    if (box && Math.abs(box.scrollTop - autoScrollTop.current) > 1) {
      pausedUntil.current = Date.now() + AUTO_SCROLL_PAUSE_MS;
    }
  };

  return (
    <Frame hint="Click a word to jump there">
      <div ref={boxRef} onScroll={onScroll} className={`${SCROLL} ${maxHeight}`}>
        {segments.map((seg) => (
          <p key={seg.from} className="mb-1.5 last:mb-0">
            {seg.speaker && (
              <span className="mr-1.5 text-[11px] font-semibold text-t-primary">Speaker {seg.speaker}:</span>
            )}
            {words.slice(seg.from, seg.to).map((w, k) => {
              const i = seg.from + k;
              const state: WordState = i === active ? "active" : i < active ? "past" : "future";
              return (
                <WordButton
                  key={i}
                  index={i}
                  word={w.word}
                  start={w.start}
                  state={state}
                  onPick={jumpTo}
                  register={register}
                />
              );
            })}
          </p>
        ))}
      </div>
    </Frame>
  );
}
