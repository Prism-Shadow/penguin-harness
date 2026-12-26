/**
 * One yes or no kept outside React state, for a flag that turns on a scroll: only the component
 * that reads it (`useFlag`) renders, not the whole transcript or composer whose handlers set it.
 */
import { useSyncExternalStore } from "react";

export interface Flag {
  get(): boolean;
  set(next: boolean): void;
  subscribe(listener: () => void): () => void;
}

export function createFlag(initial = false): Flag {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set(next) {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function useFlag(flag: Flag): boolean {
  return useSyncExternalStore(flag.subscribe, flag.get, flag.get);
}
