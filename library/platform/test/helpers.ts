/**
 * Local test helpers for `library/platform`: `makeTempRoot`, `removeTempRoot`, and `waitFor`
 * delegate to `@prismshadow/penguin-testing` while preserving the existing exported signatures.
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { makeTempRoot as createTempRoot } from "@prismshadow/penguin-testing/edges";

export { removeTempRoot, waitFor } from "@prismshadow/penguin-testing/edges";

/** A fresh empty directory under the OS temp root, for a test's own root. */
export async function makeTempRoot(): Promise<string> {
  return createTempRoot("penguin-platform-test-");
}

/** Writes `messages` as one Trace file shard and returns its path. */
export async function writeTraceFile(
  root: string,
  projectId: string,
  agentId: string,
  dateDir: string,
  sessionId: string,
  index: number,
  messages: AmspRecord[],
): Promise<string> {
  const dir = path.join(root, "projects", projectId, "agents", agentId, "traces", dateDir);
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, `${sessionId}_${String(index).padStart(3, "0")}.jsonl`);
  await fs.writeFile(file, messages.map((m) => JSON.stringify(m)).join("\n") + "\n", "utf8");
  return file;
}
