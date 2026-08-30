import { useEffect, useRef, useState } from "react";
import { getToken } from "../api";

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

  if (error) return <span className="text-xs text-[var(--semantic-error)]">{error}</span>;

  if (!src)
    return (
      <button
        onClick={load}
        disabled={loading}
        className="rounded-full border border-b-subtle bg-surface-card px-3 py-1 text-xs font-medium text-t-secondary transition-colors hover:bg-[var(--hover-overlay)] disabled:opacity-50"
      >
        {loading ? "Loading…" : "▶ Play"}
      </button>
    );

  return <audio controls autoPlay src={src} className="h-8 w-full max-w-xs" />;
}
