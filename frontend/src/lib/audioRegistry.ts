import { useSyncExternalStore } from "react";

// Lets a transcript on one part of the page follow the <audio> element that
// lives in another part (the player and the transcript are separate table cells).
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
