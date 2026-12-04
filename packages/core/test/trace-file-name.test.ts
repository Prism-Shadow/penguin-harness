/**
 * Trace shard filename discovery across the 3-digit -> 4-digit boundary.
 *
 * - Given a Session with shards `_999.jsonl` and `_1000.jsonl`, `findLatestTraceFile` returns
 *   shard `1000` instead of stopping at `999`.
 * - Given a Trace directory whose newest Session only has a 4-digit shard (`_1000.jsonl`),
 *   `latestSessionId` still finds that Session.
 * - Given `Writer` starting at index `999`, `rotate()` advances to `<sessionId>_1000.jsonl` and
 *   `findLatestTraceFile` locates the rotated shard.
 * - Given non-canonical shard filenames (`_000.jsonl`, `_0001.jsonl`, path-prefixed strings, or
 *   an index past `Number.MAX_SAFE_INTEGER`), `parseTraceFileName`, `findLatestTraceFile`, and
 *   `latestSessionId` ignore them while preserving `sessionId`s containing underscores.
 * - Given shard `_999.jsonl` with only `session_meta` alongside resumable `_1000.jsonl` (or
 *   custom `sessionId`s where one prefixes another), `latestSessionId` orders by parsed
 *   `(sessionId, index)` rather than raw lexical filename order.
 */
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sessionMeta, userText } from "@prismshadow/amsp/records";
import {
  Writer,
  findLatestTraceFile,
  formatTraceFileName,
  latestSessionId,
  parsePositiveTraceIndex,
  parseTraceFileName,
} from "../src/trace/index.js";

const DATE_DIR = "2026-11-29";
const SID = "session-2026-11-29-12-00-00-abcd1000";

function shardContent(sessionId: string, prompt: string): string {
  const meta = sessionMeta({
    session_id: sessionId,
    workspace: "/tmp/ws",
    provider: "custom",
    model_id: "m1",
    model_context_window: 1000,
    agent_state: "/tmp/agent",
    source: "user",
    system_prompt: "sp",
  });
  return `${JSON.stringify(meta)}\n${JSON.stringify(userText(prompt))}\n`;
}

describe("4-digit+ Trace shard filenames", () => {
  let tracesDir: string;

  beforeEach(async () => {
    tracesDir = await mkdtemp(join(tmpdir(), "penguin-trace-4digit-"));
    await mkdir(join(tracesDir, DATE_DIR), { recursive: true });
  });

  afterEach(async () => {
    await rm(tracesDir, { recursive: true, force: true });
  });

  it("findLatestTraceFile returns shard 1000 ahead of shard 999", async () => {
    await writeFile(join(tracesDir, DATE_DIR, `${SID}_999.jsonl`), shardContent(SID, "turn 999"));
    await writeFile(join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`), shardContent(SID, "turn 1000"));

    const latest = await findLatestTraceFile(tracesDir, SID);
    expect(latest).toEqual({
      path: join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`),
      dateDir: DATE_DIR,
      index: 1000,
    });
  });

  it("latestSessionId discovers a Session whose shard index has 4 digits", async () => {
    const older = "session-2026-11-29-10-00-00-aaaa0001";
    await writeFile(
      join(tracesDir, DATE_DIR, `${older}_001.jsonl`),
      shardContent(older, "older session"),
    );
    await writeFile(
      join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`),
      shardContent(SID, "four-digit shard session"),
    );

    expect(await latestSessionId(tracesDir)).toBe(SID);
  });

  it("Writer.rotate rolls cleanly across 999 -> 1000 and 9999 -> 10000 and rejects exhaustion past MAX_SAFE_INTEGER", async () => {
    const writer = new Writer({
      tracesDir,
      sessionId: SID,
      dateDir: DATE_DIR,
      startIndex: 999,
    });
    await writer.write(userText("closing 999"));
    await writer.rotate();
    expect(basename(writer.currentPath())).toBe(`${SID}_1000.jsonl`);
    await writer.write(userText("opening 1000"));

    const latest4 = await findLatestTraceFile(tracesDir, SID);
    expect(latest4).toEqual({
      path: join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`),
      dateDir: DATE_DIR,
      index: 1000,
    });

    const writer5 = new Writer({
      tracesDir,
      sessionId: SID,
      dateDir: DATE_DIR,
      startIndex: 9999,
    });
    await writer5.write(userText("closing 9999"));
    await writer5.rotate();
    await writer5.write(userText("opening 10000"));
    const latest5 = await findLatestTraceFile(tracesDir, SID);
    expect(latest5).toEqual({
      path: join(tracesDir, DATE_DIR, `${SID}_10000.jsonl`),
      dateDir: DATE_DIR,
      index: 10_000,
    });

    const maxWriter = new Writer({
      tracesDir,
      sessionId: SID,
      dateDir: DATE_DIR,
      startIndex: Number.MAX_SAFE_INTEGER,
    });
    await maxWriter.write(userText("at max safe integer"));
    await expect(maxWriter.rotate()).rejects.toThrow(RangeError);
    expect(() => maxWriter.currentPath()).toThrow(RangeError);
    await expect(maxWriter.write(userText("past max"))).rejects.toThrow(RangeError);
    expect(() => new Writer({ tracesDir, sessionId: SID, startIndex: 0 })).toThrow(RangeError);
    expect(() => formatTraceFileName("bad/name", 1)).toThrow(RangeError);
    expect(() => formatTraceFileName("bad\nname", 1)).toThrow(RangeError);
  });

  it("ignores non-canonical _000, _0001, newline-bearing, and unsafe-integer shard filenames", async () => {
    for (const bad of ["000", "0001", "9007199254740992"]) {
      await writeFile(
        join(tracesDir, DATE_DIR, `${SID}_${bad}.jsonl`),
        shardContent(SID, `bad ${bad}`),
      );
    }

    expect(await findLatestTraceFile(tracesDir, SID)).toBeNull();
    expect(await latestSessionId(tracesDir)).toBeNull();
    expect(parseTraceFileName("custom_sess_1000_001.jsonl")).toEqual({
      sessionId: "custom_sess_1000",
      index: 1,
    });
    expect(parseTraceFileName("custom_sess_1000_0001.jsonl")).toBeNull();
    expect(parseTraceFileName("2026-11-29/sess_001.jsonl")).toBeNull();
    expect(parseTraceFileName("bad\nsess_001.jsonl")).toBeNull();
    expect(parsePositiveTraceIndex("1")).toBe(1);
    expect(parsePositiveTraceIndex("1000000")).toBe(1_000_000);
    expect(parsePositiveTraceIndex("9007199254740991")).toBe(Number.MAX_SAFE_INTEGER);
    expect(parsePositiveTraceIndex("0")).toBeNull();
    expect(parsePositiveTraceIndex("01")).toBeNull();
    expect(parsePositiveTraceIndex("9007199254740992")).toBeNull();
  });

  it("latestSessionId sorts by parsed sessionId and numeric shard index rather than raw filenames", async () => {
    const metaOnly = sessionMeta({
      session_id: SID,
      workspace: "/tmp/ws",
      provider: "custom",
      model_id: "m1",
      model_context_window: 1000,
      agent_state: "/tmp/agent",
      source: "user",
      system_prompt: "sp",
    });
    await writeFile(join(tracesDir, DATE_DIR, `${SID}_999.jsonl`), `${JSON.stringify(metaOnly)}\n`);
    await writeFile(
      join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`),
      shardContent(SID, "turn in 1000"),
    );
    // Raw filename sort puts "foo_999.jsonl" ahead of "foo_1_001.jsonl" ('9' > '1'), whereas
    // parsed sessionId sort puts "foo_1" ahead of "foo".
    await writeFile(join(tracesDir, DATE_DIR, "foo_999.jsonl"), shardContent("foo", "shorter id"));
    await writeFile(
      join(tracesDir, DATE_DIR, "foo_1_001.jsonl"),
      shardContent("foo_1", "longer id"),
    );

    expect(await latestSessionId(tracesDir)).toBe(SID);
    await rm(join(tracesDir, DATE_DIR, `${SID}_999.jsonl`));
    await rm(join(tracesDir, DATE_DIR, `${SID}_1000.jsonl`));
    expect(await latestSessionId(tracesDir)).toBe("foo_1");
  });
});
