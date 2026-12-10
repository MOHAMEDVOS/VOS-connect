import { useSyncExternalStore } from "react";

// Lets a transcript follow the <audio> element in another table cell.
const elements = new Map<string, HTMLAudioElement>();
const listeners = new Set<() => void>();

/** Registers `el` under `key`. Returns a function that removes the entry, but only
 *  while it still points at `el`, so a later registration under the same key survives. */
export function registerAudio(key: string, el: HTMLAudioElement): () => void {
  elements.set(key, el);
  listeners.forEach((notify) => notify());
  return () => {
    if (elements.get(key) !== el) return;
    elements.delete(key);
    listeners.forEach((notify) => notify());
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The registered element for `key`, or null until its player has mounted. */
export function useAudioElement(key: string | undefined): HTMLAudioElement | null {
  return useSyncExternalStore(
    subscribe,
    () => (key ? elements.get(key) ?? null : null),
    () => null,
  );
}
