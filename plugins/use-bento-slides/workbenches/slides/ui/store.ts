import { useSyncExternalStore } from "react";

/** A value the page's parts read and its modules set: `use` redraws a part when its pick changes. */
export interface Store<T extends object> {
  get(): T;
  set(patch: Partial<T>): void;
  listen(hear: () => void): () => void;
  use<R>(pick: (state: T) => R): R;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  };
  return {
    get: () => state,
    set(patch) {
      state = { ...state, ...patch };
      for (const listener of listeners) listener();
    },
    listen: subscribe,
    use: (pick) => useSyncExternalStore(subscribe, () => pick(state)),
  };
}
