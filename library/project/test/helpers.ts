/**
 * Test helpers for the project package's tests: a temp directory root the test removes when
 * its work is done.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** A fresh directory under the OS temp directory. */
export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-server-test-"));
}
