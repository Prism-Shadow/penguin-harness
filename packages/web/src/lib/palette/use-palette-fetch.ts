/**
 * An async source's read: debounced, and aborted when a newer query supersedes it. While the
 * newer answer is on its way the source keeps showing the last one it had, so rows do not empty
 * and refill under the reader's eye between keystrokes.
 *
 * Whether an answer is on its way is derived, not stored: a key no answer (and no failure) has
 * come back for is pending. So asking renders nothing by itself — the panel draws once for a
 * keystroke, and once more when the answer lands.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "../../api/client";

/** How long typing has to pause before a source asks a server. */
export const PALETTE_DEBOUNCE_MS = 160;

/**
 * Whether a read had no answer: the server failed, or nobody was reached (status 0). A refusal (a
 * folder that is gone) is an answer.
 */
export function unanswered(read: PromiseSettledResult<unknown>): boolean {
  if (read.status === "fulfilled") return false;
  const status = read.reason instanceof ApiError ? read.reason.status : 0;
  return status < 400 || status >= 500;
}

export interface PaletteFetch<T> {
  /** The last answer that came, whichever key it was for. */
  data: T | null;
  /** An answer to this key is on its way. */
  pending: boolean;
  /** `data` answers this key; false while one is on its way, and when it failed to come. */
  current: boolean;
  /** Asking for this key failed. */
  failed: boolean;
  /** Asks for the same key again. */
  retry: () => void;
}

/** The key of an answer that is to be asked for again: no key is this one. */
const ASKED_AGAIN = "\0again";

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
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setFailed(null);
    setAnswer((last) => last && { ...last, key: ASKED_AGAIN });
    setAttempt((n) => n + 1);
  }, []);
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
          // A failed or aborted read leaves the last answer standing. The next keystroke asks
          // again; the panel offers to when it has nothing to show.
          if (!controller.signal.aborted) setFailed(key);
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, delay, attempt]);

  if (key === null) return { data: null, pending: false, current: true, failed: false, retry };
  const current = answer?.key === key;
  const broke = !current && failed === key;
  return { data: answer?.data ?? null, pending: !current && !broke, current, failed: broke, retry };
}
