/**
 * An async source's read: debounced, and aborted when a newer query supersedes it. While the
 * newer answer is on its way the source keeps showing the last one it had, so rows do not empty
 * and refill under the reader's eye between keystrokes.
 *
 * Whether an answer is on its way is derived, not stored: a key no answer (and no failure) has
 * come back for is pending. So asking renders nothing by itself — the panel draws once for a
 * keystroke, and once more when the answer lands.
 */
import { useEffect, useRef, useState } from "react";

/** How long typing has to pause before a source asks a server. */
export const PALETTE_DEBOUNCE_MS = 160;

export interface PaletteFetch<T> {
  /** The last answer that came, whichever key it was for. */
  data: T | null;
  /** An answer to this key is on its way. */
  pending: boolean;
  /** `data` answers this key; false while one is on its way, and when it failed to come. */
  current: boolean;
}

/**
 * Runs `fetcher` for `key` once typing pauses; `key` null asks nothing and clears the answer.
 * `fetcher` reads the newest render's values; only `key` decides when it runs again. Its signal
 * aborts when a newer key (or unmounting) supersedes the read.
 */
export function usePaletteFetch<T>(
  key: string | null,
  fetcher: (signal: AbortSignal) => Promise<T>,
  delay = PALETTE_DEBOUNCE_MS,
): PaletteFetch<T> {
  const [answer, setAnswer] = useState<{ key: string; data: T } | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const latest = useRef(fetcher);
  latest.current = fetcher;

  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      latest
        .current(controller.signal)
        .then((data) => {
          if (!controller.signal.aborted) setAnswer({ key, data });
        })
        .catch(() => {
          // A failed or aborted read leaves the last answer standing; a search is not a place to
          // report a server's trouble, and the next keystroke asks again.
          if (!controller.signal.aborted) setFailed(key);
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, delay]);

  if (key === null) return { data: null, pending: false, current: true };
  const current = answer?.key === key;
  return { data: answer?.data ?? null, pending: !current && failed !== key, current };
}
