import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { Pause, Play, Volume2, VolumeX } from "lucide-react";
import { fmtTime, useRecording } from "../hooks/useRecording";
import { Spinner } from "./ui/Spinner";

const BAR_COUNT = 60;

/** Deterministic mountain-range shape (ported from vos-tool's CustomAudioPlayer)
 *  instead of random noise -- reads more like a real waveform. */
const BARS = Array.from({ length: BAR_COUNT }, (_, i) => Math.max(18, Math.sin(i * 0.4) * 35 + 65));

/** Full waveform player for a recording (lead page). The Call History rows use RingPlayer. */
export default function AudioPlayer({ url }: { url: string }) {
  const { src, loading, error, load, playing, current, duration, togglePlay, seek, audioRef, audioProps } =
    useRecording(url);
  const waveRef = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useState(false);

  function toggleMute() {
    const audio = audioRef.current;
    if (!audio) return;
    audio.muted = !audio.muted;
    setMuted(audio.muted);
  }

  function seekAt(clientX: number) {
    const wave = waveRef.current;
    if (!wave) return;
    const rect = wave.getBoundingClientRect();
    seek((clientX - rect.left) / rect.width);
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
      <audio {...audioProps} />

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
          onClick={(e) => seekAt(e.clientX)}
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
