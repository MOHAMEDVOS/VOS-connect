import { useSyncExternalStore } from "react";

// Lets a transcript follow the <audio> element in another table cell.
const elements = new Map<string, HTMLAudioElement>();
const players = new Set<HTMLAudioElement>();
const listeners = new Set<() => void>();

/** Registers `el` under `key`. The returned remover does nothing if the key was re-registered since. */
export function registerAudio(key: string, el: HTMLAudioElement): () => void {
  elements.set(key, el);
  players.add(el);
  listeners.forEach((notify) => notify());
  return () => {
    players.delete(el);
    if (elements.get(key) !== el) return;
    elements.delete(key);
    listeners.forEach((notify) => notify());
  };
}

export function pauseOthers(current: HTMLAudioElement): void {
  players.forEach((el) => {
    if (el !== current) el.pause();
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The registered element for `key`; null until its player has mounted. */
export function useAudioElement(key: string | undefined): HTMLAudioElement | null {
  return useSyncExternalStore(
    subscribe,
    () => (key ? elements.get(key) ?? null : null),
    () => null,
  );
}
