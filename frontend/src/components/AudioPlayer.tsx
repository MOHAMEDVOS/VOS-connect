import { useEffect, useRef, useState } from "react";
import { getToken } from "../api";
import { Spinner } from "./ui/Spinner";

/** Plays a recording served from our own authenticated endpoint.
 *
 *  A plain <audio src> cannot send an Authorization header, so the file is
 *  fetched with the token and handed to the element as a blob URL. Loading is
 *  deferred until the user actually asks to play -- recordings are large and a
 *  list of fifty would otherwise pull every one of them on render.
 */
export default function AudioPlayer({ url }: { url: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const objectUrl = useRef<string | null>(null);

  const audioRef = useRef<HTMLAudioElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    []
  );

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${getToken() ?? ""}` },
      });
      if (!res.ok) throw new Error(`Could not load recording (${res.status})`);
      const blob = await res.blob();
      objectUrl.current = URL.createObjectURL(blob);
      setSrc(objectUrl.current);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load recording");
    } finally {
      setLoading(false);
    }
  }

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) audio.pause();
    else audio.play();
  }

  function seek(clientX: number) {
    const audio = audioRef.current;
    const bar = barRef.current;
    if (!audio || !bar || !duration) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
  }

  if (error) return <span className="text-xs text-[var(--semantic-error)]">{error}</span>;

  if (!src)
    return (
      <button
        onClick={load}
        disabled={loading}
        className="flex items-center gap-2 rounded-full border border-b-subtle bg-surface-card px-3 py-1.5 text-xs font-medium text-t-secondary transition-colors hover:bg-[var(--hover-overlay)] disabled:opacity-50"
      >
        {loading ? (
          <Spinner size="sm" />
        ) : (
          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-accent text-[8px] text-[var(--t-on-primary)]">
            ▶
          </span>
        )}
        {loading ? "Loading…" : "Play recording"}
      </button>
    );

  const pct = duration ? (current / duration) * 100 : 0;

  return (
    <div className="flex w-full max-w-xs items-center gap-2.5 rounded-full border border-b-subtle bg-surface-card py-1.5 pl-1.5 pr-3">
      <audio
        ref={audioRef}
        src={src}
        autoPlay
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
        className="hidden"
      />

      <button
        onClick={togglePlay}
        aria-label={playing ? "Pause" : "Play"}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-[var(--t-on-primary)] shadow-[var(--shadow-accent)] transition-colors hover:bg-[var(--accent-hover)]"
      >
        {playing ? (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
            <rect x="0.5" width="3" height="10" rx="1" />
            <rect x="6.5" width="3" height="10" rx="1" />
          </svg>
        ) : (
          <svg width="10" height="10" viewBox="0 0 10 10" fill="currentColor">
            <path d="M0.5 0.6a0.6 0.6 0 0 1 0.92-0.51l8 4.4a0.6 0.6 0 0 1 0 1.02l-8 4.4A0.6 0.6 0 0 1 0.5 9.4z" />
          </svg>
        )}
      </button>

      <div
        ref={barRef}
        onClick={(e) => seek(e.clientX)}
        className="group relative h-1.5 flex-1 cursor-pointer rounded-full bg-[var(--surface-soft)]"
      >
        <div
          className="absolute inset-y-0 left-0 rounded-full bg-accent"
          style={{ width: `${pct}%` }}
        />
        <div
          className="absolute top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-accent opacity-0 shadow-sm transition-opacity group-hover:opacity-100"
          style={{ left: `calc(${pct}% - 5px)` }}
        />
      </div>

      <span className="shrink-0 text-[10px] tabular-nums text-t-muted">
        {fmtTime(current)} / {fmtTime(duration)}
      </span>
    </div>
  );
}

function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}
