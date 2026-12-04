/**
 * Test helpers for the machine package's tests: a temp directory root the test removes when
 * its work is done (the server suite's setup removes whatever a test leaves; here each test
 * removes the roots it made).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** A fresh directory under the OS temp directory. Remove it with {@link removeTempRoot} when the test is done. */
export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-server-test-"));
}

/**
 * Removes a root. maxRetries: Windows can report ENOTEMPTY/EBUSY while handles from the test's
 * own just-closed files (SQLite, trace writers) are still being released — Node's rm retries
 * these codes with a delay.
 */
export async function removeTempRoot(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
