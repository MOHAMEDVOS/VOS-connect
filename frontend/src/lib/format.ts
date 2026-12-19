export const fmtPct = (value: number | null): string =>
  value == null ? "—" : `${(value * 100).toFixed(1)}%`;

export function fmtPhone(e164: string): string {
  const m = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(e164);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : e164;
}

export function fmtWhen(iso: string): string {
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export const fmtDay = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

export const fmtClock = (iso: string): string =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

export function fmtDuration(seconds: number | null): string {
  if (seconds == null) return "—";
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Playback position; an audio element reports NaN until its metadata loads. */
export const fmtTime = (seconds: number): string =>
  Number.isFinite(seconds) ? fmtDuration(Math.floor(seconds)) : "0:00";

/** Sub-line for an answer-rate tile; calls with an unknown outcome are not counted. */
export const answeredSub = (s: { answered: number; missed: number }): string =>
  s.answered + s.missed === 0 ? "no calls with a known outcome" : `${s.answered} of ${s.answered + s.missed} calls answered`;
