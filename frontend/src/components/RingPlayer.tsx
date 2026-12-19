import { Pause, Play } from "lucide-react";
import { useRecording } from "../hooks/useRecording";
import { fmtTime } from "../lib/format";
import { Spinner } from "./ui/Spinner";

const R = 13;
const CIRCUMFERENCE = 2 * Math.PI * R;

/** Table-row play button; progress runs around it. The open row's transcript follows it. */
export default function RingPlayer({ url }: { url: string }) {
  const { src, loading, error, load, playing, current, duration, togglePlay, audioProps } = useRecording(url);
  const progress = duration ? Math.min(1, current / duration) : 0;

  if (error) {
    return (
      <span className="text-[12px] text-[var(--semantic-error)]" title={error}>
        Failed
      </span>
    );
  }

  return (
    <div className="flex items-center gap-2">
      {src && <audio {...audioProps} />}
      <button
        type="button"
        onClick={src ? togglePlay : load}
        disabled={loading}
        aria-label={playing ? "Pause recording" : "Play recording"}
        className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-t-primary transition-colors hover:bg-[var(--hover-overlay)] disabled:opacity-60"
      >
        <svg viewBox="0 0 32 32" className="absolute inset-0 h-8 w-8 -rotate-90" aria-hidden="true">
          <circle cx="16" cy="16" r={R} fill="none" stroke="var(--surface-soft)" strokeWidth="2.5" />
          {progress > 0 && (
            <circle
              cx="16"
              cy="16"
              r={R}
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={CIRCUMFERENCE}
              strokeDashoffset={CIRCUMFERENCE * (1 - progress)}
            />
          )}
        </svg>
        {loading ? (
          <Spinner size="sm" />
        ) : playing ? (
          <Pause size={12} fill="currentColor" />
        ) : (
          <Play size={12} fill="currentColor" className="ml-0.5" />
        )}
      </button>
      {src && <span className="tabular text-[12px] text-t-secondary">{fmtTime(current)}</span>}
    </div>
  );
}
