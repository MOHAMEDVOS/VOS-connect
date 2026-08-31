import { useEffect, useRef, useState } from "react";
import { getToken } from "../api";
import { Spinner } from "./ui/Spinner";

const BAR_COUNT = 32;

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
  const waveRef = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);

  // A real waveform needs decoding the audio into samples; this fakes the
  // shape instead so playback can start immediately. Generated once so it
  // doesn't reshuffle on every re-render.
  const [bars] = useState(() =>
    Array.from({ length: BAR_COUNT }, () => 18 + Math.random() * 82)
  );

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

  function toggleMute() {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setMuted(audio.muted);
  }

  function seek(clientX: number) {
    const audio = audioRef.current;
    const wave = waveRef.current;
    if (!audio || !wave || !duration) return;
    const rect = wave.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
  }

  if (error) return <span className="text-xs text-[var(--semantic-error)]">{error}</span>;

  if (!src)
    return (
      <button
        onClick={load}
        disabled={loading}
        className="flex items-center gap-2.5 rounded-2xl border border-b-subtle bg-surface-card px-3 py-2 text-xs font-medium text-t-secondary transition-colors hover:bg-[var(--hover-overlay)] disabled:opacity-50"
      >
        {loading ? (
          <Spinner size="sm" />
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-t-primary">
            <PlayIcon />
          </span>
        )}
        {loading ? "Loading…" : "Play recording"}
      </button>
    );

  const progress = duration ? current / duration : 0;
  const playedBars = Math.round(progress * BAR_COUNT);

  return (
    <div className="flex w-full min-w-[220px] items-center gap-3 rounded-2xl border border-b-subtle bg-surface-card px-3 py-2.5">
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
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-t-primary transition-transform hover:scale-105"
      >
        {playing ? <PauseIcon /> : <PlayIcon />}
      </button>

      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div
          ref={waveRef}
          onClick={(e) => seek(e.clientX)}
          className="grid h-8 cursor-pointer grid-flow-col items-end gap-[2px]"
          style={{ gridAutoColumns: "1fr" }}
        >
          {bars.map((h, i) => (
            <div
              key={i}
              style={{ height: `${h}%` }}
              className={`rounded-full transition-colors ${
                i < playedBars ? "bg-t-primary" : "bg-[var(--surface-soft)]"
              }`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between">
          <span className="text-[11px] tabular-nums text-t-muted">
            {fmtTime(current)} / {fmtTime(duration)}
          </span>
          <button
            onClick={toggleMute}
            aria-label={muted ? "Unmute" : "Mute"}
            className="text-t-muted transition-colors hover:text-t-primary"
          >
            {muted ? <SpeakerMutedIcon /> : <SpeakerIcon />}
          </button>
        </div>
      </div>
    </div>
  );
}

function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds)) return "0:00";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function PlayIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 10 10" fill="var(--surface-page)">
      <path d="M0.5 0.6a0.6 0.6 0 0 1 0.92-0.51l8 4.4a0.6 0.6 0 0 1 0 1.02l-8 4.4A0.6 0.6 0 0 1 0.5 9.4z" />
    </svg>
  );
}

function PauseIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 10 10" fill="var(--surface-page)">
      <rect x="0.5" width="3" height="10" rx="1" />
      <rect x="6.5" width="3" height="10" rx="1" />
    </svg>
  );
}

function SpeakerIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M2 6h2.5L8 3v10L4.5 10H2z" strokeLinejoin="round" />
      <path d="M11 5.5a4 4 0 0 1 0 5M13 3.5a7 7 0 0 1 0 9" strokeLinecap="round" />
    </svg>
  );
}

function SpeakerMutedIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4">
      <path d="M2 6h2.5L8 3v10L4.5 10H2z" strokeLinejoin="round" />
      <path d="M11.5 6.5l3 3M14.5 6.5l-3 3" strokeLinecap="round" />
    </svg>
  );
}
