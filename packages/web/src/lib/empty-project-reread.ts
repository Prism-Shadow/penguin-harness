/**
 * Reading the Project list again while it is empty.
 *
 * An empty list is a real answer: the user owns no Project and was granted none. It need not
 * stay true. The built-in admin's `default_project` is made by the server on its first start,
 * another window can create one, an owner can grant one — and the page has no word from the
 * server when any of that happens. So while the list is empty it is read again: on a short,
 * growing schedule for the first few minutes (the window in which a first start finishes), and
 * then whenever the window comes back to the user (visible again, or focused). Nothing is read
 * once a Project is listed; the caller stops this then.
 */

/**
 * The waits between the reads, in order: doubling from one second to thirty, then every thirty
 * seconds, about five minutes in all. After the last one only the window's return reads again.
 */
export const EMPTY_REREAD_DELAYS_MS: readonly number[] = [
  1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000,
  30_000, 30_000,
];

/**
 * Starts reading the list again with `reload`; returns the stop. A failed read is passed over —
 * the next one is already scheduled, and the boot retries own the failures of the first read.
 */
export function rereadWhileEmpty(reload: () => Promise<void>): () => void {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let step = 0;
  const read = () => {
    if (!stopped) void reload().catch(() => undefined);
  };
  const schedule = () => {
    const delay = EMPTY_REREAD_DELAYS_MS[step++];
    if (delay === undefined) return;
    timer = setTimeout(() => {
      read();
      schedule();
    }, delay);
  };
  const onReturn = () => {
    if (document.visibilityState === "visible") read();
  };
  schedule();
  document.addEventListener("visibilitychange", onReturn);
  window.addEventListener("focus", onReturn);
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener("visibilitychange", onReturn);
    window.removeEventListener("focus", onReturn);
  };
}
