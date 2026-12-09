import { useEffect, useMemo, useRef, useState } from "react";
import type { TranscriptWord } from "../api";

interface Props {
  words: TranscriptWord[] | null | undefined;
  audioEl: HTMLAudioElement | null;
  fallbackText: string;
}

/** Index of the word active at `time`: the last word that has started by then, or -1.
 *  Words are in time order, so a binary search finds it. */
export function findActiveIndex(words: TranscriptWord[], time: number): number {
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
const SCROLL = "custom-scrollbar max-h-[220px] overflow-y-auto px-3 py-2.5 text-[12px] leading-relaxed text-t-secondary";
const AUTO_SCROLL_PAUSE_MS = 3000;

/** The call transcript. With words and a playing audio element, the word being spoken is
 *  highlighted and the box follows it; otherwise it shows the plain text. */
export default function TranscriptBox({ words, audioEl, fallbackText }: Props) {
  const karaoke = !!words?.length && !!audioEl;
  if (!karaoke) {
    return (
      <div className={BOX}>
        <div className={SCROLL}>
          <pre className="whitespace-pre-wrap font-sans">{fallbackText || "No speech was detected."}</pre>
        </div>
      </div>
    );
  }
  return <KaraokeBox words={words} audioEl={audioEl} />;
}

function KaraokeBox({ words, audioEl }: { words: TranscriptWord[]; audioEl: HTMLAudioElement }) {
  const [active, setActive] = useState(-1);
  const boxRef = useRef<HTMLDivElement>(null);
  const wordEls = useRef<(HTMLButtonElement | null)[]>([]);
  const pausedUntil = useRef(0); // auto-scroll is paused until this time after the user scrolls
  const autoScrollTop = useRef(-1); // scrollTop we set ourselves, so our own scrolls do not count as the user's
  const segments = useMemo(() => buildSegments(words), [words]);

  // Follow the audio: a frame loop only while it plays, plus a sync on seek.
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

  // Keep the active word inside the box.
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

  const jumpTo = (time: number) => {
    audioEl.currentTime = time;
    // play() rejects if the user pauses again before it starts; nothing to undo then.
    if (audioEl.paused) void audioEl.play().catch(() => {});
  };

  const onScroll = () => {
    const box = boxRef.current;
    if (box && Math.abs(box.scrollTop - autoScrollTop.current) > 1) {
      pausedUntil.current = Date.now() + AUTO_SCROLL_PAUSE_MS;
    }
  };

  return (
    <div className={BOX}>
      <div className="flex items-center gap-2 border-b border-b-subtle px-3 py-2">
        <span className="text-[11px] font-semibold text-t-primary">Transcript</span>
        <span className="ml-auto text-[11px] text-t-secondary">Click a word to jump there</span>
      </div>
      <div ref={boxRef} onScroll={onScroll} className={SCROLL}>
        {segments.map((seg) => (
          <p key={seg.from} className="mb-1.5 last:mb-0">
            {seg.speaker && (
              <span className="mr-1.5 text-[11px] font-semibold text-t-primary">Speaker {seg.speaker}:</span>
            )}
            {words.slice(seg.from, seg.to).map((w, k) => {
              const i = seg.from + k;
              const isActive = i === active;
              return (
                <span key={i}>
                  <button
                    type="button"
                    ref={(el) => {
                      wordEls.current[i] = el;
                    }}
                    onClick={() => jumpTo(w.start)}
                    aria-current={isActive ? "true" : undefined}
                    className={[
                      "inline-block cursor-pointer rounded px-0.5 text-left transition-colors duration-100",
                      "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--b-focus)]",
                      isActive
                        ? "bg-t-primary font-semibold text-t-on-primary underline underline-offset-2 motion-safe:scale-[1.04]"
                        : i < active
                          ? "text-t-muted hover:bg-[var(--surface-soft)]"
                          : "text-t-primary hover:bg-[var(--surface-soft)]",
                    ].join(" ")}
                  >
                    {w.word}
                  </button>{" "}
                </span>
              );
            })}
          </p>
        ))}
      </div>
    </div>
  );
}
