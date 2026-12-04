/**
 * Test helpers: a temp directory root, mirroring the server suite's own (packages/server/test/helpers.ts).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-terminal-test-"));
}
