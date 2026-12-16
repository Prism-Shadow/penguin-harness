/**
 * When an upload that lost its connection is tried again, without anyone asking.
 *
 * A phone on mobile data drops connections as a matter of course — a lift, a tunnel, the switch
 * from Wi-Fi to the cell network, the camera app in front long enough for the system to cut the
 * page's sockets. An attachment is at most one prepared image (~1.5 MB normalized, 3.75 MB at
 * original quality) or one file, so it is simply sent again from its first byte: there is nothing
 * worth resuming mid-body. The tile keeps
 * saying it is uploading while it waits, and only after UPLOAD_ATTEMPTS tries does it stop on the
 * error, where a tap retries it.
 *
 * A refusal the server named (too large, refused) is never retried here — asking again gets the
 * same answer.
 */

/** Tries per upload before the tile stops on the error: the first, and four more. */
export const UPLOAD_ATTEMPTS = 5;

/** Pause after the `attempt`-th failed try (1-based): 1 s, doubling, at most 16 s. */
export function retryDelayMs(attempt: number): number {
  return Math.min(16_000, 1_000 * 2 ** Math.max(0, attempt - 1));
}

/**
 * Waits out the pause after the `attempt`-th failed try, cut short when the browser says the
 * network is back (`online`) or the page is shown again (back from the camera app). Rejects with
 * an `AbortError` when `signal` aborts (the tile was removed).
 */
export function waitToRetry(attempt: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException("aborted", "AbortError"));
      return;
    }
    const done = () => {
      clearTimeout(timer);
      window.removeEventListener("online", finish);
      document.removeEventListener("visibilitychange", onVisible);
      signal.removeEventListener("abort", onAbort);
    };
    const finish = () => {
      done();
      resolve();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") finish();
    };
    const onAbort = () => {
      done();
      reject(new DOMException("aborted", "AbortError"));
    };
    const timer = setTimeout(finish, retryDelayMs(attempt));
    window.addEventListener("online", finish);
    document.addEventListener("visibilitychange", onVisible);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}
