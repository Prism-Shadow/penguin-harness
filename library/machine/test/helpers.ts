import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/**
 * A fresh directory under the OS temp directory, for one test's data root. Nothing removes it
 * here — what a test wants gone, it removes itself.
 */
export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-machine-test-"));
}

/** Simple wait: until the condition is true or it times out. */
export async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
}
