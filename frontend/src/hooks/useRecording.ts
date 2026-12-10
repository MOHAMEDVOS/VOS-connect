import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { errorMessage, expireSession, getToken } from "../api";
import { registerAudio } from "../lib/audioRegistry";
import { fmtDuration } from "../components/ui";

export function fmtTime(seconds: number): string {
  return Number.isFinite(seconds) ? fmtDuration(Math.floor(seconds)) : "0:00";
}

/** The recording file, fetched with the login token (a plain link cannot send it). */
async function fetchRecording(url: string): Promise<Blob> {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${getToken() ?? ""}` } });
  if (res.status === 401) expireSession();
  if (!res.ok) throw new Error(`Could not load recording (${res.status})`);
  return res.blob();
}

/** Save the recording to the user's computer under `filename`. */
export async function downloadRecording(url: string, filename: string): Promise<void> {
  const href = URL.createObjectURL(await fetchRecording(url));
  const a = Object.assign(document.createElement("a"), { href, download: filename });
  a.click();
  URL.revokeObjectURL(href);
}

/** Playback state for a recording served from our own authenticated endpoint.
 *
 *  A plain <audio src> cannot send an Authorization header, so the file is
 *  fetched with the token and handed to the element as a blob URL. Loading is
 *  deferred until the user asks to play -- recordings are large and a list of
 *  fifty would otherwise pull every one of them on render. Render
 *  `<audio {...audioProps} />` once `src` is set.
 */
export function useRecording(url: string) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const objectUrl = useRef<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const unregisterAudio = useRef<(() => void) | null>(null);
  // Registered under the url so the call's transcript can follow this element.
  const setAudio = useCallback(
    (el: HTMLAudioElement | null) => {
      audioRef.current = el;
      unregisterAudio.current?.();
      unregisterAudio.current = el ? registerAudio(url, el) : null;
    },
    [url]
  );
  const rafRef = useRef<number>(0);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [current, setCurrent] = useState(0);

  useEffect(
    () => () => {
      if (objectUrl.current) URL.revokeObjectURL(objectUrl.current);
    },
    []
  );

  // requestAnimationFrame, not timeupdate: timeupdate fires too rarely for a smooth sweep.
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
      const blob = await fetchRecording(url);
      objectUrl.current = URL.createObjectURL(blob);
      setSrc(objectUrl.current);
    } catch (e) {
      setError(errorMessage(e, "Could not load recording"));
    } finally {
      setLoading(false);
    }
  }

  function togglePlay() {
    const audio = audioRef.current;
    if (!audio) return;
    if (playing) audio.pause();
    else void audio.play().catch(() => {});
  }

  /** Jump to a point, as a fraction (0–1) of the recording. */
  function seek(ratio: number) {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    audio.currentTime = Math.min(1, Math.max(0, ratio)) * duration;
    setCurrent(audio.currentTime);
  }

  const audioProps = {
    ref: setAudio,
    src: src ?? undefined,
    autoPlay: true,
    className: "hidden",
    onPlay: (e: SyntheticEvent<HTMLAudioElement>) => {
      // One call at a time: starting this one pauses any other player on the page.
      document.querySelectorAll("audio").forEach((a) => a !== e.currentTarget && a.pause());
      setPlaying(true);
    },
    onPause: () => setPlaying(false),
    onEnded: () => setPlaying(false),
    onLoadedMetadata: (e: SyntheticEvent<HTMLAudioElement>) => setDuration(e.currentTarget.duration || 0),
  };

  return { src, loading, error, load, playing, current, duration, togglePlay, seek, audioRef, audioProps };
}
