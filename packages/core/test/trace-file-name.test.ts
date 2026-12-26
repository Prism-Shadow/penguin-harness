/**
 * Trace shard filenames across the 999 → 1000 boundary.
 *
 * - Given a Session with shards `_999.jsonl` and `_1000.jsonl`, `findLatestTraceFile` returns
 *   shard 1000.
 * - Given a Writer on shard 999, a rotation writes `_1000.jsonl`, and resume finds it.
 * - Given a date folder whose newest Session has only a four-digit shard, `latestSessionId`
 *   finds that Session.
 * - Given a spelling the Writer never produces (`_0001.jsonl`), no reader takes it for a shard;
 *   a Session id holding `_` and digits keeps them.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sessionMeta, userText } from "@prismshadow/amsp/records";
import {
  Writer,
  findLatestTraceFile,
  latestSessionId,
  parseTraceFileName,
} from "../src/trace/index.js";

const DATE_DIR = "2026-11-29";
const SID = "session-2026-11-29-12-00-00-abcd1000";

function metaOf(sessionId: string) {
  return sessionMeta({
    session_id: sessionId,
    workspace: "/tmp/ws",
    provider: "custom",
    model_id: "m1",
    model_context_window: 1000,
    agent_state: "/tmp/agent",
    source: "user",
    system_prompt: "sp",
  });
}

function shardContent(sessionId: string, prompt: string): string {
  return `${JSON.stringify(metaOf(sessionId))}\n${JSON.stringify(userText(prompt))}\n`;
}

describe("Trace shards past 999", () => {
  let tracesDir: string;

  beforeEach(async () => {
    tracesDir = await mkdtemp(join(tmpdir(), "penguin-trace-shards-"));
    await mkdir(join(tracesDir, DATE_DIR), { recursive: true });
  });

  afterEach(async () => {
    await rm(tracesDir, { recursive: true, force: true });
  });

  it("resumes from shard 1000, not shard 999", async () => {
    await writeFile(join(tracesDir, DATE_DIR, `${SID}_999.jsonl`), shardContent(SID, "turn 999"));
    await writeFile(join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`), shardContent(SID, "turn 1000"));

    expect(await findLatestTraceFile(tracesDir, SID)).toEqual({
      path: join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`),
      dateDir: DATE_DIR,
      index: 1000,
    });
  });

  it("rotates from shard 999 into a shard 1000 that resume finds", async () => {
    const writer = new Writer({ tracesDir, sessionId: SID, dateDir: DATE_DIR, startIndex: 999 });
    await writer.write(userText("closing 999"));
    await writer.rotate();
    await writer.write(metaOf(SID));
    await writer.write(userText("opening 1000"));

    expect(basename(writer.currentPath())).toBe(`${SID}_1000.jsonl`);
    expect((await findLatestTraceFile(tracesDir, SID))?.index).toBe(1000);
  });

  it("finds the latest Session when its only shard has four digits", async () => {
    const older = "session-2026-11-29-10-00-00-aaaa0001";
    await writeFile(join(tracesDir, DATE_DIR, `${older}_001.jsonl`), shardContent(older, "older"));
    await writeFile(join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`), shardContent(SID, "newer"));

    expect(await latestSessionId(tracesDir)).toBe(SID);
  });

  it("takes no spelling the Writer never produces for a shard", async () => {
    await writeFile(join(tracesDir, DATE_DIR, `${SID}_0001.jsonl`), shardContent(SID, "stray"));

    expect(await findLatestTraceFile(tracesDir, SID)).toBeNull();
    expect(await latestSessionId(tracesDir)).toBeNull();
    expect(parseTraceFileName("custom_sess_1000_001.jsonl")).toEqual({
      sessionId: "custom_sess_1000",
      index: 1,
    });
    expect(parseTraceFileName("custom_sess_1000.jsonl")).toEqual({
      sessionId: "custom_sess",
      index: 1000,
    });
  });
});
