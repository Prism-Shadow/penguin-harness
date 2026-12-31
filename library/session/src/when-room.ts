/** A database write that waits out a full disk. */
import { isDiskFull } from "@prismshadow/penguin-library-http/errors";

const RETRY_MS = 3000;

/**
 * Makes `write`, or, where the disk is full, makes it as soon as there is room: the promise, null
 * for a write made at once, says when. Any other error is thrown, or ends the later tries (the
 * database is closed: the server is ending).
 */
export function whenRoom(write: () => void): Promise<void> | null {
  try {
    write();
    return null;
  } catch (err) {
    if (!isDiskFull(err)) throw err;
  }
  return new Promise((resolve) => {
    const retry = setInterval(() => {
      try {
        write();
      } catch (err) {
        if (isDiskFull(err)) return;
      }
      clearInterval(retry);
      resolve();
    }, RETRY_MS);
    retry.unref();
  });
}
