/**
 * The hook shim.
 *
 * - Given a Codex Stop event on stdin, it writes one JSON file into `spool/ready/` with the
 *   event's identifier, hook id, observation time, transcript path and the original payload, and
 *   leaves nothing in `spool/inbox/`.
 * - Given empty stdin, oversized stdin, non-JSON, or a JSON array, it writes nothing and reports
 *   which; it never throws and never prints.
 * - Given a spool at its file cap, it drops the event instead of growing without bound.
 * - Given concurrent shims, every event lands exactly once.
 */
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runHookShim, spoolPaths } from "../src/drivers/codex/shim.js";

/** The shim creates `ready/` only when it writes; an absent directory lists as empty. */
async function readyFiles(stateDir: string): Promise<string[]> {
  try {
    return await readdir(spoolPaths(stateDir).ready);
  } catch {
    return [];
  }
}

function stdinOf(...chunks: string[]): AsyncIterable<Buffer> {
  return (async function* () {
    for (const chunk of chunks) yield Buffer.from(chunk, "utf8");
  })();
}

describe("hook shim", () => {
  let stateDir: string;

  beforeEach(async () => {
    stateDir = await mkdtemp(path.join(os.tmpdir(), "rsi-shim-"));
  });

  afterEach(async () => {
    await rm(stateDir, { recursive: true, force: true });
  });

  it("writes one ready file and leaves the inbox empty", async () => {
    const payload = {
      session_id: "sess-1",
      turn_id: "turn-1",
      hook_event_name: "Stop",
      transcript_path: "/home/dev/.codex/sessions/2026/12/02/rollout-x.jsonl",
      cwd: "/work",
    };
    const result = await runHookShim({
      hookId: "stop",
      sourceId: "src-1",
      stateDir,
      stdin: stdinOf(JSON.stringify(payload)),
      newEventId: () => "evt-1",
      now: () => new Date("2026-12-02T10:00:00.000Z"),
    });

    expect(result).toEqual({ eventId: "evt-1", dropped: null });
    const paths = spoolPaths(stateDir);
    expect(await readdir(paths.inbox)).toEqual([]);
    expect(await readdir(paths.ready)).toEqual(["evt-1.json"]);
    const stored = JSON.parse(await readFile(path.join(paths.ready, "evt-1.json"), "utf8"));
    expect(stored).toEqual({
      event_id: "evt-1",
      hook_id: "stop",
      source_id: "src-1",
      session_id: "sess-1",
      observed_at: "2026-12-02T10:00:00.000Z",
      transcript_path: payload.transcript_path,
      payload,
    });
  });

  it("accepts a split UTF-8 event across stdin chunks", async () => {
    const text = JSON.stringify({ session_id: "sé-1", hook_event_name: "Stop" });
    const bytes = Buffer.from(text, "utf8");
    const split = bytes.indexOf(Buffer.from("é", "utf8")) + 1;
    const result = await runHookShim({
      hookId: "stop",
      sourceId: "src-1",
      stateDir,
      stdin: (async function* () {
        yield bytes.subarray(0, split);
        yield bytes.subarray(split);
      })(),
      newEventId: () => "evt-utf8",
    });
    expect(result.eventId).toBe("evt-utf8");
    const stored = JSON.parse(
      await readFile(path.join(spoolPaths(stateDir).ready, "evt-utf8.json"), "utf8"),
    );
    expect(stored.session_id).toBe("sé-1");
  });

  it("drops empty stdin", async () => {
    const result = await runHookShim({
      hookId: "stop",
      sourceId: "src-1",
      stateDir,
      stdin: stdinOf("  \n "),
    });
    expect(result).toEqual({ eventId: null, dropped: "empty" });
    expect(await readyFiles(stateDir)).toEqual([]);
  });

  it("drops stdin over the byte cap", async () => {
    const result = await runHookShim({
      hookId: "stop",
      sourceId: "src-1",
      stateDir,
      stdin: stdinOf("x".repeat(200)),
      maxStdinBytes: 100,
    });
    expect(result).toMatchObject({ eventId: null, dropped: "too_large" });
    expect(await readyFiles(stateDir)).toEqual([]);
  });

  it("drops non-JSON and non-object JSON", async () => {
    for (const body of ["not json", "[1,2]", '"text"', "null"]) {
      const result = await runHookShim({
        hookId: "stop",
        sourceId: "src-1",
        stateDir,
        stdin: stdinOf(body),
      });
      expect(result).toMatchObject({ eventId: null, dropped: "invalid" });
    }
    expect(await readyFiles(stateDir)).toEqual([]);
  });

  it("drops the event once the spool is at its file cap", async () => {
    const paths = spoolPaths(stateDir);
    await mkdir(paths.ready, { recursive: true });
    await writeFile(path.join(paths.ready, "old-1.json"), "{}");
    await writeFile(path.join(paths.ready, "old-2.json"), "{}");
    const result = await runHookShim({
      hookId: "stop",
      sourceId: "src-1",
      stateDir,
      stdin: stdinOf(JSON.stringify({ session_id: "s" })),
      maxFiles: 2,
    });
    expect(result).toMatchObject({ eventId: null, dropped: "capacity" });
    expect(await readdir(paths.ready)).toHaveLength(2);
  });

  it("lands concurrent shims exactly once each", async () => {
    let seq = 0;
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        runHookShim({
          hookId: "stop",
          sourceId: "src-1",
          stateDir,
          stdin: stdinOf(JSON.stringify({ session_id: "s" })),
          newEventId: () => `evt-${++seq}`,
        }),
      ),
    );
    expect(results.every((r) => r.eventId !== null)).toBe(true);
    expect(new Set(results.map((r) => r.eventId)).size).toBe(10);
    expect(await readdir(spoolPaths(stateDir).ready)).toHaveLength(10);
  });
});
