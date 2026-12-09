import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { getToken } from "../api";
import { registerAudio } from "../lib/audioRegistry";
import { fmtDuration } from "./ui";
import { Spinner } from "./ui/Spinner";

const BAR_COUNT = 60;

/** Deterministic mountain-range shape (ported from vos-tool's CustomAudioPlayer)
 *  instead of random noise -- reads more like a real waveform. */
const BARS = Array.from({ length: BAR_COUNT }, (_, i) => Math.max(18, Math.sin(i * 0.4) * 35 + 65));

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

  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Callback ref: keeps audioRef and tells the transcript box which element to follow.
  const unregisterAudio = useRef<(() => void) | null>(null);
  const setAudio = useCallback(
    (el: HTMLAudioElement | null) => {
      audioRef.current = el;
      unregisterAudio.current?.();
      unregisterAudio.current = el ? registerAudio(url, el) : null;
    },
    [url]
  );
  const waveRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    []
  );

  // requestAnimationFrame instead of the audio element's own timeupdate event
  // -- timeupdate only fires a few times a second, which makes the waveform
  // progress mask visibly stutter instead of sweeping smoothly.
  useEffect(() => {
    function tick() {
      if (audioRef.current) setCurrent(audioRef.current.currentTime);
      rafRef.current = requestAnimationFrame(tick);
    }
    if (playing) rafRef.current = requestAnimationFrame(tick);
    else cancelAnimationFrame(rafRef.current);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing]);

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
    setCurrent(audio.currentTime);
  }

  if (error) return <span className="text-xs text-[var(--semantic-error)]">{error}</span>;

  if (!src)
    return (
      <button
        onClick={load}
        disabled={loading}
        className="flex items-center gap-2.5 rounded-full border border-b-subtle bg-c-base px-3 py-2 text-xs font-medium text-t-secondary shadow-2xl transition-colors hover:bg-[var(--hover-overlay)] disabled:opacity-50"
      >
        {loading ? (
          <Spinner size="sm" />
        ) : (
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-t-primary text-[var(--surface-card)]">
            <Play size={14} fill="currentColor" className="ml-0.5" />
          </span>
        )}
        {loading ? "Loading…" : "Play recording"}
      </button>
    );

  const progressPct = duration ? (current / duration) * 100 : 0;

  return (
    <div className="flex w-full min-w-[220px] items-center gap-4 rounded-full border border-b-subtle bg-c-base p-2 pr-5 shadow-2xl">
      <audio
        ref={setAudio}
        src={src}
        autoPlay
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
        className="hidden"
      />

      <motion.button
        whileTap={{ scale: 0.9 }}
        onClick={togglePlay}
        aria-label={playing ? "Pause" : "Play"}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-t-primary text-[var(--surface-card)] transition-transform hover:scale-105"
      >
        {playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" className="ml-0.5" />}
      </motion.button>

      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div
          ref={waveRef}
          onClick={(e) => seek(e.clientX)}
          className="relative h-6 cursor-pointer overflow-hidden"
        >
          <div className="pointer-events-none absolute inset-0 flex items-center gap-[2px]">
            {BARS.map((h, i) => (
              <div
                key={i}
                className="min-w-[2px] flex-1 rounded-full bg-[var(--surface-soft)]"
                style={{ height: `${h}%` }}
              />
            ))}
          </div>

          <div
            className="pointer-events-none absolute inset-0 flex items-center gap-[2px]"
            style={{
              maskImage: `linear-gradient(to right, white ${progressPct}%, transparent ${progressPct}%)`,
              WebkitMaskImage: `linear-gradient(to right, white ${progressPct}%, transparent ${progressPct}%)`,
            }}
          >
            {BARS.map((h, i) => (
              <div
                key={i}
                className={`min-w-[2px] flex-1 rounded-full bg-t-primary ${playing ? "animate-waveform-pulse" : ""}`}
                style={{ height: `${h}%`, animationDelay: `${i * 0.05}s` }}
              />
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between px-0.5">
          <span className="text-[11px] tabular-nums text-t-muted">
            {fmtTime(current)} / {fmtTime(duration)}
          </span>
          <button
            onClick={toggleMute}
            aria-label={muted ? "Unmute" : "Mute"}
            className="text-t-muted transition-colors hover:text-t-primary"
          >
            {muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>
        </div>
      </div>
    </div>
  );
}

function fmtTime(seconds: number): string {
  return Number.isFinite(seconds) ? fmtDuration(Math.floor(seconds)) : "0:00";
}
