import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from "react";
import { errorMessage, fetchBlob } from "../api";
import { pauseOthers, registerAudio } from "../lib/audioRegistry";

/** Fetched with the login token as a blob URL on first play, so a long list downloads nothing up front. */
export function useRecording(url: string) {
  const [src, setSrc] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const objectUrl = useRef<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const unregisterAudio = useRef<(() => void) | null>(null);
  // Registered by url so a transcript can follow this element.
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
      const blob = await fetchBlob(url);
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

  /** Jump to a 0–1 fraction of the recording. */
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
      pauseOthers(e.currentTarget);
      setPlaying(true);
    },
    onPause: () => setPlaying(false),
    onEnded: () => setPlaying(false),
    onLoadedMetadata: (e: SyntheticEvent<HTMLAudioElement>) => setDuration(e.currentTarget.duration || 0),
  };

  return { src, loading, error, load, playing, current, duration, togglePlay, seek, audioRef, audioProps };
}
