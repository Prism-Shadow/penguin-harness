/**
 * An async source's read: debounced, and cancelled when a newer query supersedes it. While the
 * newer answer is on its way the source keeps showing the last one it had, so rows do not empty
 * and refill under the reader's eye between keystrokes.
 */
import { useEffect, useRef, useState } from "react";

/** How long typing has to pause before a source asks a server. */
export const PALETTE_DEBOUNCE_MS = 160;

export interface PaletteFetch<T> {
  data: T | null;
  pending: boolean;
}

/**
 * Runs `fetcher` for `key` once typing pauses; `key` null asks nothing and clears the answer.
 * `fetcher` reads the newest render's values; only `key` decides when it runs again.
 */
export function usePaletteFetch<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  delay = PALETTE_DEBOUNCE_MS,
): PaletteFetch<T> {
  const [answer, setAnswer] = useState<{ key: string; data: T } | null>(null);
  const [pendingKey, setPendingKey] = useState<string | null>(null);
  const latest = useRef(fetcher);
  latest.current = fetcher;

  useEffect(() => {
    if (key === null) {
      setPendingKey(null);
      return;
    }
    setPendingKey(key);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      latest
        .current(controller.signal)
        .then((data) => {
          if (controller.signal.aborted) return;
          setAnswer({ key, data });
          setPendingKey((p) => (p === key ? null : p));
        })
        .catch(() => {
          // A failed or cancelled read leaves the last answer standing; a search is not a place
          // to report a server's trouble, and the next keystroke asks again.
          if (!controller.signal.aborted) setPendingKey((p) => (p === key ? null : p));
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, delay]);

  if (key === null) return { data: null, pending: false };
  return { data: answer?.data ?? null, pending: pendingKey === key };
}
