import { mkdir, mkdtemp, open, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  assistantText,
  imageUrlMessage,
  partialText,
  sessionMeta,
  subagentEvent,
  tokenUsage,
  emptyTokenCounts,
  withOrigin,
} from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { Writer, parseTraceLines, readTrace } from "../src/trace/index.js";
import { UnsavedTraces } from "../src/trace/unsaved.js";

const SESSION_ID = "sess_abc";

/** FileHandle's prototype, grabbed from a throwaway handle (the class is not exported). */
async function fileHandleProto(
  dir: string,
): Promise<Record<"write" | "truncate", (...args: unknown[]) => unknown>> {
  const probe = await open(join(dir, "probe.tmp"), "w");
  const proto = Object.getPrototypeOf(probe) as Awaited<ReturnType<typeof fileHandleProto>>;
  await probe.close();
  return proto;
}

function meta() {
  return sessionMeta({
    session_id: SESSION_ID,
    provider: "custom",
    model_id: "test-model",
    model_context_window: 200000,
    system_prompt: "test system prompt",
    agent_state: "/tmp/agent_state",
    workspace: "/tmp/workspace",
    source: "user",
  });
}

describe("Writer", () => {
  let tracesDir: string;

  beforeEach(async () => {
    tracesDir = await mkdtemp(join(tmpdir(), "penguin-trace-"));
  });

  afterEach(async () => {
    await rm(tracesDir, { recursive: true, force: true });
  });

  it("writes only recordable messages and skips partial_*, in order", async () => {
    // Injects a fixed date, and asserts the directory name.
    const writer = new Writer({
      tracesDir,
      sessionId: SESSION_ID,
      date: new Date(2026, 0, 9), // Local 2026-01-09 (note the zero padding)
    });

    await writer.writeAll([
      meta(),
      assistantText("hi"),
      partialText("delta", "x"), // Should be skipped
      tokenUsage(emptyTokenCounts(), emptyTokenCounts()),
    ]);

    const rows = await readTrace(writer.currentPath());

    // Exactly 3 rows (partial_text is skipped).
    expect(rows).toHaveLength(3);

    // Every row can be JSON.parse'd (readTrace already parses it) and is in the correct order.
    expect(rows[0]!.type).toBe("session_meta");
    expect(rows[1]!.type).toBe("model_msg");
    expect((rows[1]!.payload as { type: string }).type).toBe("text");
    expect(rows[2]!.type).toBe("event_msg");
    expect((rows[2]!.payload as { type: string }).type).toBe("token_usage");

    // Contains no partial_* at all.
    const innerTypes = rows.map((m) => (m.payload as { type?: string }).type);
    expect(innerTypes.some((t) => t?.startsWith("partial_"))).toBe(false);
  });

  it("skips all nested-session messages; the subagent pointer event is recordable", async () => {
    const writer = new Writer({
      tracesDir,
      sessionId: SESSION_ID,
      date: new Date(2026, 0, 9),
    });
    const childMeta = sessionMeta({
      session_id: "sess_child",
      provider: "custom",
      model_id: "test-model",
      model_context_window: 200000,
      system_prompt: "child prompt",
      agent_state: "/tmp/child_agent/agent_state",
      workspace: "/tmp/workspace",
      source: "user",
    });
    await writer.writeAll([
      meta(),
      // The derived pointer is written by context_engine when the child session_meta arrives
      // (recording only the child Session id).
      subagentEvent("sess_child"),
      withOrigin(childMeta, "sess_child"),
      withOrigin(assistantText("from child"), "sess_child"),
      withOrigin(withOrigin(childMeta, "sess_grandchild"), "sess_child"),
      assistantText("from parent"),
    ]);
    const rows = await readTrace(writer.currentPath());
    // meta + the subagent pointer event + the parent's text; origin-tagged child session
    // messages (including session_meta) are never written.
    expect(rows).toHaveLength(3);
    expect(rows.some((m) => (m.payload as { text?: string }).text === "from child")).toBe(false);
    expect(rows.some((m) => m.origin !== undefined)).toBe(false);
    const pointer = rows[1]!;
    expect(pointer.type).toBe("event_msg");
    expect(pointer.payload).toMatchObject({ type: "subagent", session_id: "sess_child" });
  });

  it("uses padded date subdir and <sessionId>_001.jsonl path", async () => {
    const writer = new Writer({
      tracesDir,
      sessionId: SESSION_ID,
      date: new Date(2026, 0, 9),
    });
    await writer.write(meta());

    const path = writer.currentPath();
    // The path matches <sessionId>_001.jsonl and sits under a <yyyy-mm-dd>/ subdirectory.
    const parts = path.split(sep);
    const fileName = parts[parts.length - 1]!;
    const dateSubdir = parts[parts.length - 2]!;
    expect(fileName).toBe(`${SESSION_ID}_001.jsonl`);
    expect(dateSubdir).toBe("2026-01-09");

    // The file actually exists.
    const info = await stat(path);
    expect(info.isFile()).toBe(true);
  });

  it("rotate() switches to _002.jsonl and leaves the old file append-only", async () => {
    const writer = new Writer({
      tracesDir,
      sessionId: SESSION_ID,
      date: new Date(2026, 0, 9),
    });

    await writer.write(meta());
    await writer.write(assistantText("first context"));
    const firstPath = writer.currentPath();
    expect((await readTrace(firstPath)).length).toBe(2);

    await writer.rotate();
    const secondPath = writer.currentPath();
    expect(secondPath).not.toBe(firstPath);
    expect(secondPath.endsWith(`${SESSION_ID}_002.jsonl`)).toBe(true);

    // The write goes into the new file.
    await writer.write(assistantText("second context"));
    expect((await readTrace(secondPath)).length).toBe(1);

    // append-only verification: the old file's row count does not increase.
    expect((await readTrace(firstPath)).length).toBe(2);
  });

  // #215 regression: appends come from multiple async producers in one process (the LLM stream
  // driver plus each parallel tool), and fs.appendFile splits multi-MB payloads into multiple
  // underlying writes — without serialization a concurrent append can land mid-record.
  describe("concurrency (#215)", () => {
    it("keeps a multi-MB record intact under concurrent small appends", async () => {
      const writer = new Writer({
        tracesDir,
        sessionId: SESSION_ID,
        date: new Date(2026, 0, 9),
      });
      // Several MB, like a base64 image Data URL — large enough that fs.appendFile splits it
      // into multiple underlying writes (Node chunks the data at 512 KiB), small enough to
      // keep the test fast.
      const big = imageUrlMessage(`data:image/png;base64,${"A".repeat(3 * 1024 * 1024)}`);
      const submitted: AmspRecord[] = [
        meta(),
        big,
        ...[1, 2, 3, 4, 5].map((i) => assistantText(`small ${i}`)),
      ];
      // Submit every write before awaiting any: concurrent producers, submission order known.
      await Promise.all(submitted.map((msg) => writer.write(msg)));

      // Every non-empty line parses independently, and count and order match submission.
      const raw = await readFile(writer.currentPath(), "utf8");
      const lines = raw.split("\n").filter((line) => line.trim().length > 0);
      expect(lines).toEqual(submitted.map((msg) => JSON.stringify(msg)));
      for (const line of lines) expect(() => JSON.parse(line)).not.toThrow();
    });

    it("serializes rotate() against in-flight writes: shard boundaries follow submission order", async () => {
      const writer = new Writer({
        tracesDir,
        sessionId: SESSION_ID,
        date: new Date(2026, 0, 9),
      });
      const firstPath = writer.currentPath();
      // A large record right before the rotation: the rotation must wait for the whole
      // append, and writes submitted after it must land in the next shard.
      const big = imageUrlMessage(`data:image/png;base64,${"B".repeat(2 * 1024 * 1024)}`);
      const shardOne: AmspRecord[] = [meta(), big];
      const shardTwo: AmspRecord[] = [meta(), assistantText("new context")];
      await Promise.all([
        writer.write(shardOne[0]!),
        writer.write(shardOne[1]!),
        writer.rotate(),
        writer.write(shardTwo[0]!),
        writer.write(shardTwo[1]!),
      ]);

      const secondPath = writer.currentPath();
      expect(secondPath.endsWith(`${SESSION_ID}_002.jsonl`)).toBe(true);
      const firstLines = (await readFile(firstPath, "utf8"))
        .split("\n")
        .filter((line) => line.trim().length > 0);
      const secondLines = (await readFile(secondPath, "utf8"))
        .split("\n")
        .filter((line) => line.trim().length > 0);
      expect(firstLines).toEqual(shardOne.map((msg) => JSON.stringify(msg)));
      expect(secondLines).toEqual(shardTwo.map((msg) => JSON.stringify(msg)));
    });

    it("appends a multi-MB record with a single underlying write (no 512 KiB chunk tear window)", async () => {
      // fs.appendFile would split this into three writes (Node chunks at 512 KiB = 524288
      // bytes); a crash between chunks used to leave exactly the first 524288 bytes of the
      // record, and the next session's appends then glued onto that torn line. The Writer
      // issues one write(2) per record instead, so no crash can split a record mid-file.
      const writer = new Writer({
        tracesDir,
        sessionId: SESSION_ID,
        date: new Date(2026, 0, 9),
      });
      const head = meta();
      const big = imageUrlMessage(`data:image/png;base64,${"C".repeat(1200 * 1024)}`);
      const bigRecordBytes = Buffer.byteLength(`${JSON.stringify(big)}\n`);

      const writeSpy = vi.spyOn(await fileHandleProto(tracesDir), "write");
      try {
        await writer.writeAll([head, big]);
        // One write() per record — the big one lands whole, never in 524288-byte chunks
        // (>= so a chunk of exactly 524288 bytes would be caught too).
        const lengths = writeSpy.mock.calls.map((call) => call[2]);
        expect(lengths).toContain(bigRecordBytes);
        expect(lengths.filter((len) => (len as number) >= 512 * 1024)).toEqual([bigRecordBytes]);
      } finally {
        writeSpy.mockRestore();
      }
      expect(await readTrace(writer.currentPath())).toEqual([head, big]);
    });
  });

  // The failure branches of the single-write append: a partial write is cut off again, or leaves
  // a torn tail that the next append must heal; a zero-progress write must bail out instead of
  // looping. The record itself is held, and written with the next one.
  describe("append failure semantics", () => {
    it.each([true, false])("a partial append is cut off (%s) or healed", async (canTruncate) => {
      const writer = new Writer({ tracesDir, sessionId: SESSION_ID, date: new Date(2026, 0, 9) });
      const [first, torn, next] = ["first", "torn", "next"].map((text) => assistantText(text));
      await writer.write(first!);
      const full = () => Promise.reject(Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }));
      const proto = await fileHandleProto(tracesDir);
      const originalWrite = proto.write;
      // First syscall lands 30 bytes of the record, the second fails.
      const spies = [
        vi
          .spyOn(proto, "write")
          .mockImplementationOnce(function (this: unknown, ...args: unknown[]) {
            return originalWrite.call(this, args[0], args[1], 30);
          })
          .mockImplementationOnce(full),
        ...(canTruncate ? [] : [vi.spyOn(proto, "truncate").mockImplementation(full)]),
      ];
      try {
        await writer.write(torn!);
      } finally {
        for (const spy of spies) spy.mockRestore();
      }
      await writer.write(next!);
      const [a, b, c] = [first, torn, next].map((record) => `${JSON.stringify(record)}\n`);
      const left = canTruncate ? "" : `${b!.slice(0, 30)}\n`;
      expect(await readFile(writer.currentPath(), "utf8")).toBe(`${a}${left}${b}${c}`);
    });

    it("bails out of a zero-progress write and appends cleanly afterwards (nothing reached the file)", async () => {
      const writer = new Writer({
        tracesDir,
        sessionId: SESSION_ID,
        date: new Date(2026, 0, 9),
      });
      const stuck = assistantText("stuck");
      const writeSpy = vi.spyOn(await fileHandleProto(tracesDir), "write");
      try {
        writeSpy.mockImplementationOnce((...args: unknown[]) =>
          Promise.resolve({ bytesWritten: 0, buffer: args[0] }),
        );
        await writer.write(stuck);
      } finally {
        writeSpy.mockRestore();
      }

      // Zero bytes landed, so the tail is intact: the next append gets no heal prefix.
      const next = assistantText("clean append");
      await writer.write(next);
      expect(await readFile(writer.currentPath(), "utf8")).toBe(
        `${JSON.stringify(stuck)}\n${JSON.stringify(next)}\n`,
      );
    });
  });

  describe("while the disk refuses writes", () => {
    /** Every write fails with `code` until the returned function is called. */
    async function refuse(code: string): Promise<() => void> {
      const spy = vi.spyOn(await fileHandleProto(tracesDir), "write").mockImplementation(() => {
        return Promise.reject(Object.assign(new Error(`${code}: refused`), { code }));
      });
      return () => spy.mockRestore();
    }
    let unsaved: UnsavedTraces;
    /** What `unsaved` said, a reason at a time; null once all is saved. */
    let said: (string | null)[];
    const newWriter = (sessionId = SESSION_ID, dir = tracesDir) =>
      new Writer({ tracesDir: dir, sessionId, date: new Date(2026, 0, 9), unsaved });

    beforeEach(() => {
      vi.spyOn(process.stderr, "write").mockImplementation(() => true);
      unsaved = new UnsavedTraces();
      said = [];
      unsaved.onChange = () => said.push(unsaved.current?.reason ?? null);
    });
    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("holds every record from the first refused one on, and writes them in order, each in its file", async () => {
      const writer = newWriter();
      const firstPath = writer.currentPath();
      const [a, b, c, d] = ["a", "b", "c", "d"].map((text) => assistantText(text));
      const free = await refuse("ENOSPC");
      await writer.writeAll([meta(), a!]);
      await writer.rotate();
      await writer.write(b!);
      free();
      // A folder that cannot be made is as good as a full disk.
      await rm(join(tracesDir, "2026-01-09"), { recursive: true });
      await writeFile(join(tracesDir, "2026-01-09"), "");
      await writer.write(c!);
      expect(writer.unsavedRecords()).toHaveLength(4);
      expect(writer.unsavedRecords(true)).toEqual([b, c]);
      await rm(join(tracesDir, "2026-01-09"));
      await writer.write(d!);
      expect((await readTrace(firstPath)).map((m) => m.type)).toEqual([
        "session_meta",
        "model_msg",
      ]);
      expect(await readTrace(writer.currentPath())).toEqual([b, c, d]);
      expect(said).toEqual(["disk_full", "other", null]);
    });

    it("tries again by itself, for every writer that shares it, and once more as it closes", async () => {
      const [parent, child] = [newWriter(), newWriter("sess_child")];
      let free = await refuse("EACCES");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await Promise.all([parent.write(meta()), child.write(assistantText("a"))]);
      expect(unsaved.current?.reason).toBe("no_permission");
      expect(await unsaved.settle("sess_child")).toBe(false);
      free();
      await vi.advanceTimersByTimeAsync(3000);
      await vi.waitFor(() => expect(unsaved.current).toBeNull());
      expect(await readTrace(child.currentPath())).toHaveLength(1);

      free = await refuse("ENOSPC");
      await child.write(assistantText("b"));
      free();
      await unsaved.close();
      expect(await readTrace(child.currentPath())).toHaveLength(2);
    });

    it("does not bring the folder of a deleted Agent back", async () => {
      const agent = join(tracesDir, "agent");
      await mkdir(agent);
      const free = await refuse("ENOSPC");
      const writer = newWriter(SESSION_ID, join(agent, "traces"));
      await writer.write(meta());
      free();
      await rm(agent, { recursive: true });
      await unsaved.close();
      await expect(stat(agent)).rejects.toThrow("ENOENT");
      expect(unsaved.current).toBeNull();
    });
  });

  // A process death mid-append can only truncate the LAST record (single-write appends), but
  // resumption keeps writing to the same file — without healing, the first post-resume record
  // would glue onto the torn line and be swallowed with it.
  describe("crash-torn tail healing on resume", () => {
    const DATE_DIR = "2026-01-09";

    /** A Writer resuming the session's existing 001 shard (dateDir pins the original file). */
    function resumingWriter(): Writer {
      return new Writer({ tracesDir, sessionId: SESSION_ID, dateDir: DATE_DIR, startIndex: 1 });
    }

    async function seedShard(content: string): Promise<string> {
      await mkdir(join(tracesDir, DATE_DIR), { recursive: true });
      const path = join(tracesDir, DATE_DIR, `${SESSION_ID}_001.jsonl`);
      await writeFile(path, content, "utf8");
      return path;
    }

    it("starts the next record on a fresh line after a torn tail", async () => {
      const head = meta();
      const intact = `${JSON.stringify(head)}\n`;
      const torn = JSON.stringify(assistantText("giant record")).slice(0, 40); // no trailing \n
      const path = await seedShard(intact + torn);

      const afterCrash = assistantText("after crash");
      await resumingWriter().write(afterCrash);

      const raw = await readFile(path, "utf8");
      expect(raw).toBe(`${intact + torn}\n${JSON.stringify(afterCrash)}\n`);
      // The torn line is skipped as malformed; both intact records survive.
      expect(parseTraceLines(raw)).toEqual([head, afterCrash]);
    });

    it("appends without a heal prefix when the resumed file ends cleanly", async () => {
      const intact = `${JSON.stringify(meta())}\n`;
      const path = await seedShard(intact);

      const next = assistantText("resumed");
      await resumingWriter().write(next);

      expect(await readFile(path, "utf8")).toBe(`${intact}${JSON.stringify(next)}\n`);
    });

    it("treats an empty pre-existing file as clean", async () => {
      const path = await seedShard("");

      const next = assistantText("first record");
      await resumingWriter().write(next);

      expect(await readFile(path, "utf8")).toBe(`${JSON.stringify(next)}\n`);
    });

    it("probes once per shard: a healed file gets no second prefix, and rotation resets the state", async () => {
      const torn = `{"timestamp":"x","type":"model_msg","payload":{"type":"text","role":"assist`;
      const path = await seedShard(torn);

      const writer = resumingWriter();
      const first = assistantText("heals");
      const second = assistantText("plain append");
      await writer.writeAll([first, second]);
      expect(await readFile(path, "utf8")).toBe(
        `${torn}\n${JSON.stringify(first)}\n${JSON.stringify(second)}\n`,
      );

      // The next shard is a brand-new file: no heal prefix may leak into it.
      await writer.rotate();
      const fresh = assistantText("next shard");
      await writer.write(fresh);
      expect(await readFile(writer.currentPath(), "utf8")).toBe(`${JSON.stringify(fresh)}\n`);
    });
  });
});
