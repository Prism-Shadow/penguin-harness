/**
 * A store as the screen follows it. The server says several things at once (a run starts, its
 * conversation is named, named better), and a screen that follows each of them draws itself once
 * for every one, more than one time in a frame. What is changed inside `gather` is in the store
 * at once, and the screen is told of all of it when the next frame comes. Every other change is a
 * person's, or an answer they wait for: the screen is told at once, of what was gathered too.
 *
 * Whoever must not miss a state in between follows the store itself.
 */
import type { StoreApi } from "zustand/vanilla";

/** A covered window is given no frame and does not say that it is hidden: a timer stands in. */
const NO_FRAME_MS = 50;

/** Runs `run` when the next frame comes, or without one after a while; returns its cancel. */
function nextFrame(run: () => void): () => void {
  const stop = () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
  const go = () => {
    stop();
    run();
  };
  const frame = requestAnimationFrame(go);
  const timer = setTimeout(go, NO_FRAME_MS);
  return stop;
}

export function onceAFrame<S extends StoreApi<unknown>>(
  store: S,
): {
  /** The store for the screen: what it holds is always the newest. */
  shown: S;
  /** Runs a change the server asks for. What it goes on to change later is told at once. */
  gather: (change: () => void) => void;
} {
  const listeners = new Set<Parameters<S["subscribe"]>[0]>();
  let gathering = false;
  /** The state the screen was last told of, while something newer waits for the frame. */
  let waiting: { cancel: () => void; before: unknown } | null = null;
  const tell = (state: unknown, before: unknown) => {
    for (const listener of [...listeners]) listener(state, before);
  };
  store.subscribe((state, before) => {
    const from = waiting === null ? before : waiting.before;
    if (gathering && document.visibilityState !== "hidden") {
      waiting ??= {
        before,
        cancel: nextFrame(() => {
          waiting = null;
          tell(store.getState(), before);
        }),
      };
      return;
    }
    waiting?.cancel();
    waiting = null;
    tell(state, from);
  });
  return {
    shown: {
      ...store,
      subscribe: (listener: Parameters<S["subscribe"]>[0]) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    gather: (change) => {
      gathering = true;
      try {
        change();
      } finally {
        gathering = false;
      }
    },
  };
}
