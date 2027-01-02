/**
 * The local twin of the server suite's test/helpers.js — the four helpers the moved
 * session-runtime tests use, copied member-for-member (the server's own copy stays for
 * the tests it still runs; the server split's PR-5 consolidates the two).
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { AmspRecord, ApprovalAnswer, ApprovalDecision } from "@prismshadow/penguin-core";

/** A fresh empty directory under the OS temp root, for a test's own root. */
export async function makeTempRoot(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "penguin-platform-test-"));
}

/**
 * Removes a root. maxRetries: Windows can report ENOTEMPTY/EBUSY while handles from the
 * test's own just-closed files (SQLite, trace writers) are still being released — Node's
 * rm retries these codes with a delay.
 */
export async function removeTempRoot(root: string): Promise<void> {
  await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}

/** Simple wait: until the condition is true or it times out. */
export async function waitFor(cond: () => boolean, timeoutMs = 2000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 5));
  }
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

/** What the engine writes down for an approval answer: nobody watching is a deny on the record. */
export function onRecord(answer: ApprovalAnswer): ApprovalDecision {
  return answer === "unattended" ? "deny" : answer;
}
