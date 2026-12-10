import { useCallback, useEffect, useRef, useState } from "react";
import { errorMessage } from "../api";

/** Fetch on mount/deps-change; reload() refetches without nulling data first. */
export function useLoad<T>(fetcher: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const callId = useRef(0);
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;

  const reload = useCallback(() => {
    const id = ++callId.current;
    fetcherRef.current()
      .then((d) => {
        if (id === callId.current) setData(d);
      })
      .catch((e) => {
        if (id === callId.current) setError(errorMessage(e, String(e)));
      });
  }, []);

  useEffect(() => {
    setData(null);
    setError(null);
    reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, reload, setData, setError };
}
