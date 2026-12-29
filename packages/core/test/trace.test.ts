import {
  chmod,
  mkdir,
  mkdtemp,
  open,
  readFile,
  readdir,
  rm,
  stat,
  statfs,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";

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
import { isRecordUnsaved } from "../src/interfaces/index.js";
import {
  Writer,
  forgetTraces,
  parseTraceLines,
  readTrace,
  settleTrace,
  traceCopyFileName,
} from "../src/trace/index.js";

// The free space the writer reads is the real disk's, and files open, close and are copied as ever,
// unless a test says otherwise.
vi.mock("node:fs/promises", async (original) => {
  const real = await original<typeof import("node:fs/promises")>();
  return {
    ...real,
    open: vi.fn(real.open),
    statfs: vi.fn(real.statfs),
    writeFile: vi.fn(real.writeFile),
  };
});

const SESSION_ID = "sess_abc";

/** FileHandle's prototype, grabbed from a throwaway handle (the class is not exported). */
async function fileHandleProto(dir: string): Promise<{
  write: (...args: unknown[]) => unknown;
  truncate: (...args: unknown[]) => unknown;
}> {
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

    it("a write into a folder that cannot be made is held, and lands in order once it can", async () => {
      const writer = new Writer({
        tracesDir,
        sessionId: SESSION_ID,
        date: new Date(2026, 0, 9),
      });
      // Occupy the date-dir path with a regular file so mkdir (and the append) must fail.
      const dateDirPath = join(tracesDir, "2026-01-09");
      await writeFile(dateDirPath, "blocker", "utf8");
      const [head, blocked] = [meta(), assistantText("also blocked")];
      await Promise.all([writer.write(head), writer.write(blocked)]);
      expect(writer.unsaved()).toMatchObject({ reason: "other", records: 2 });

      // Once the cause clears, the next record lands at once and the held ones go ahead of it: the
      // session_meta right away, since no resume could read the file without it.
      await rm(dateDirPath);
      const recovered = assistantText("after recovery");
      await writer.write(recovered);
      const waiting = await readTrace(writer.currentPath());
      expect(waiting.map(isRecordUnsaved)).toEqual([false, true, false]);
      expect(waiting[0]).toEqual(head);
      expect(waiting.at(-1)).toEqual(recovered);
      expect(await writer.saveUnsaved()).toBe(true);
      expect(await readTrace(writer.currentPath())).toEqual([head, blocked, recovered]);
    });
  });

  // The failure branches of the single-write append: a record cut short is taken out of the file
  // again, or its torn line healed; a zero-progress write must bail out instead of looping.
  describe("append failure semantics", () => {
    it.each([true, false])(
      "takes a partial append back out of the file, or starts a fresh line behind it (%s)",
      async (canTruncate) => {
        const writer = new Writer({
          tracesDir,
          sessionId: SESSION_ID,
          date: new Date(2026, 0, 9),
        });
        const [first, torn, next] = ["first", "torn by a full disk", "after the failure"].map(
          (text) => assistantText(text),
        );
        await writer.write(first!);
        const piece = JSON.stringify(torn).slice(0, 30);
        // Every record is one write: this one lands 30 bytes, then the disk is full.
        const proto = await fileHandleProto(tracesDir);
        const realWrite = proto.write;
        const full = () => Promise.reject(Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }));
        const writeSpy = vi
          .spyOn(proto, "write")
          .mockImplementationOnce(function (this: unknown, ...args: unknown[]) {
            return realWrite.call(this, args[0], args[1], piece.length);
          })
          .mockImplementationOnce(full);
        const truncateSpy = canTruncate
          ? null
          : vi.spyOn(proto, "truncate").mockImplementation(full);
        try {
          await writer.write(torn!);
        } finally {
          writeSpy.mockRestore();
          truncateSpy?.mockRestore();
        }
        expect(writer.unsaved()).toMatchObject({ reason: "disk_full", records: 1 });

        // The next record is on disk at once, and the late one gets the place it had.
        await writer.write(next!);
        const [a, b, c] = [first, torn, next].map((record) => `${JSON.stringify(record)}\n`);
        const mark = `{"timestamp":"${torn!.timestamp}","type":"event_msg","payload":{"type":"record_unsaved"}}\n`;
        const left = canTruncate ? "" : `${piece}\n`;
        expect(await readFile(writer.currentPath(), "utf8")).toBe(`${a}${left}${mark}${c}`);
        expect(await writer.saveUnsaved()).toBe(true);
        expect(await readFile(writer.currentPath(), "utf8")).toBe(`${a}${b}${c}`);
      },
    );

    it.each([0, 40])(
      "writes a session_meta that failed at byte %i ahead of the next record",
      async (at) => {
        const writer = new Writer({ tracesDir, sessionId: SESSION_ID, date: new Date(2026, 0, 9) });
        const opening = meta();
        const proto = await fileHandleProto(tracesDir);
        const originalWrite = proto.write;
        const writeSpy = vi.spyOn(proto, "write");
        try {
          if (at > 0)
            writeSpy.mockImplementationOnce(function (this: unknown, ...args: unknown[]) {
              return originalWrite.call(this, args[0], args[1], at);
            });
          writeSpy.mockImplementationOnce(() => Promise.reject(new Error("ENOSPC")));
          await writer.write(opening);
          expect(writer.unsaved()?.records).toBe(1);
        } finally {
          writeSpy.mockRestore();
        }
        const answer = assistantText("written once there was room");
        await writer.write(answer);
        await writer.write(answer);
        const raw = await readFile(writer.currentPath(), "utf8");
        expect(parseTraceLines(raw)).toEqual([opening, answer, answer]);
        expect(writer.unsaved()).toBeNull();

        // The next file opens with its own.
        await writer.rotate();
        await writer.write(answer);
        expect(await readTrace(writer.currentPath())).toEqual([answer]);
      },
    );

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
        expect(writer.unsaved()).toMatchObject({ reason: "disk_full", records: 1 });
      } finally {
        writeSpy.mockRestore();
      }

      // Zero bytes landed, so both records follow as clean lines, with no blank one between.
      const next = assistantText("clean append");
      await writer.write(next);
      expect(await writer.saveUnsaved()).toBe(true);
      expect(await readFile(writer.currentPath(), "utf8")).toBe(
        `${JSON.stringify(stuck)}\n${JSON.stringify(next)}\n`,
      );
    });
  });

  // A disk that takes nothing, or not everything, for a while: what it takes is there at once, and
  // once it takes the rest the Trace is the one it would have been.
  describe("while the disk refuses writes", () => {
    /** Every write of more than `over` bytes fails with `code` until `free` is called. */
    async function refusingDisk(code: string, over = 0): Promise<{ free: () => void }> {
      const proto = await fileHandleProto(tracesDir);
      const real = proto.write;
      const spy = vi.spyOn(proto, "write").mockImplementation(function (
        this: unknown,
        ...args: unknown[]
      ) {
        if ((args[0] as Buffer).length <= over) return real.apply(this, args);
        return Promise.reject(Object.assign(new Error(`${code}: refused`), { code }));
      });
      return { free: () => spy.mockRestore() };
    }
    /** The free space the file system names, from now on. */
    const freeSpace = (bytes: number) =>
      vi
        .mocked(statfs)
        .mockResolvedValue({ bavail: bytes, bsize: 1, blocks: 1 } as Awaited<
          ReturnType<typeof statfs>
        >);
    /** The first letter of each record in a file, `_` for the mark of one that is missing. */
    const letters = async (path: string) =>
      (await readTrace(path))
        .map((m) => (isRecordUnsaved(m) ? "_" : (m.payload as { text: string }).text[0]))
        .join("");
    const newWriter = () =>
      new Writer({ tracesDir, sessionId: SESSION_ID, date: new Date(2026, 0, 9) });

    beforeEach(() => {
      vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    });
    afterEach(async () => {
      vi.useRealTimers();
      vi.restoreAllMocks();
      const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      vi.mocked(statfs).mockImplementation(real.statfs);
      vi.mocked(writeFile).mockImplementation(real.writeFile);
      vi.mocked(open).mockImplementation(real.open);
    });

    it("a record that doesn't fit holds back none of the later ones, and gets its place once it does", async () => {
      const writer = newWriter();
      await writer.write(assistantText("a"));
      const disk = await refusingDisk("ENOSPC", 1000);
      const big = assistantText(`b${"x".repeat(2000)}`);
      await writer.write(big);
      for (const text of ["c", "d", "e"]) await writer.write(assistantText(text));
      // A mark keeps its place, so no later record's position changes when it comes in.
      expect(await letters(writer.currentPath())).toBe("a_cde");
      expect(writer.unsaved()).toMatchObject({ reason: "disk_full", records: 1 });
      // Who builds on the current file reads it whole (the compaction's hand-off does).
      const whole = parseTraceLines(await writer.contents());
      expect(whole).toHaveLength(5);
      expect(whole[1]).toEqual(big);

      disk.free();
      await writer.write(assistantText("f"));
      expect(await writer.saveUnsaved()).toBe(true);
      await writer.write(assistantText("g"));
      expect(await letters(writer.currentPath())).toBe("abcdefg");
      // The copy it was put right with took the file's place.
      expect(await readdir(dirname(writer.currentPath()))).toHaveLength(1);
    });

    it("brings the missing ones in as far as there is room, and leaves some for the next records", async () => {
      const writer = newWriter();
      await writer.write(assistantText("a"));
      const disk = await refusingDisk("ENOSPC");
      await writer.write(assistantText(`b${"x".repeat(50_000)}`));
      await writer.write(assistantText("c"));
      disk.free();
      // Room for them, but none to spare.
      freeSpace(60_000);
      expect(await writer.saveUnsaved()).toBe(false);
      expect(await letters(writer.currentPath())).toBe("a");
      // Room for the small one alone, then for both behind another record.
      freeSpace(4 * 1024 * 1024 + 10_000);
      expect(await writer.saveUnsaved()).toBe(false);
      expect(await letters(writer.currentPath())).toBe("a_c");
      await writer.write(assistantText("d"));
      expect(writer.unsaved()).toMatchObject({ reason: "disk_full", records: 1 });
      // The last attempt of a Session that ends needs no spare room.
      freeSpace(60_000);
      expect(await writer.close()).toBe(true);
      expect(await letters(writer.currentPath())).toBe("abcd");
    });

    it.each([
      ["on a disk so full that it would take a later record's room", 60_000],
      ["where a quota refuses only that", 16 * 1024 * 1024],
    ])("leaves the mark out %s", async (_where, free) => {
      const writer = newWriter();
      const disk = await refusingDisk("ENOSPC", free === 60_000 ? 1000 : 150);
      freeSpace(free);
      await writer.write(assistantText(`a${"x".repeat(2000)}`));
      await writer.write(assistantText("b"));
      disk.free();
      freeSpace(16 * 1024 * 1024);
      await writer.write(assistantText("c"));
      expect(await letters(writer.currentPath())).toBe("bc");
      expect(await writer.saveUnsaved()).toBe(true);
      expect(await letters(writer.currentPath())).toBe("abc");
    });

    it("holds what is behind a session_meta the disk refuses, and lets it follow at once", async () => {
      const writer = newWriter();
      const disk = await refusingDisk("ENOSPC", 200);
      const opening = meta();
      const [a, b] = ["a", "b"].map((text) => assistantText(text));
      await writer.write(opening);
      await writer.write(a!);
      // A file with records and no session_meta would end the Session for good after a restart.
      expect(await letters(writer.currentPath()).catch(() => "")).toBe("");
      expect(writer.unsaved()).toMatchObject({ reason: "disk_full", records: 2 });
      disk.free();
      // Room for the next record, though not to spare for all that is missing.
      freeSpace(100_000);
      expect(await writer.saveUnsaved()).toBe(false);
      await writer.write(b!);
      const [first, ...rest] = await readTrace(writer.currentPath());
      expect(first).toEqual(opening);
      expect(rest.map(isRecordUnsaved)).toEqual([true, false]);
      freeSpace(1e9);
      expect(await writer.saveUnsaved()).toBe(true);
      expect(await readTrace(writer.currentPath())).toEqual([opening, a, b]);
    });

    it("keeps each record in its file over a file split, and one refused file holds back no other", async () => {
      const writer = newWriter();
      const firstPath = writer.currentPath();
      await writer.write(assistantText("a"));
      await chmod(firstPath, 0o444);
      const disk = await refusingDisk("EACCES");
      await writer.write(assistantText("b"));
      disk.free();
      await writer.rotate();
      await writer.write(assistantText("c"));
      expect(writer.unsaved()).toMatchObject({ reason: "no_permission", records: 1 });
      expect(await letters(writer.currentPath())).toBe("c");
      expect(await writer.saveUnsaved()).toBe(true);
      expect(await letters(firstPath)).toBe("ab");
      expect((await stat(firstPath)).mode & 0o777).toBe(0o444);
      expect(await letters(writer.currentPath())).toBe("c");
    });

    it("makes the date folder again when somebody removed it", async () => {
      const writer = newWriter();
      await writer.write(assistantText("a"));
      await rm(dirname(writer.currentPath()), { recursive: true });
      await writer.write(assistantText("b"));
      expect(writer.unsaved()).toMatchObject({ reason: "other", records: 1 });
      await writer.write(assistantText("c"));
      expect(await writer.saveUnsaved()).toBe(true);
      expect(await letters(writer.currentPath())).toBe("bc");
    });

    /** A file whose second of three records the disk refused, and is ready to take. */
    async function gapped() {
      const writer = newWriter();
      await writer.write(assistantText("a"));
      const disk = await refusingDisk("ENOSPC", 1000);
      await writer.write(assistantText(`b${"x".repeat(2000)}`));
      await writer.write(assistantText("c"));
      disk.free();
      return { writer, path: writer.currentPath(), folder: dirname(writer.currentPath()) };
    }

    it("does not bring a file back that was removed while its copy was made", async () => {
      const { writer, path, folder } = await gapped();
      const real = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
      vi.mocked(writeFile).mockImplementationOnce(async (...args) => {
        await real.writeFile(...args);
        await rm(path);
      });
      expect(await writer.saveUnsaved()).toBe(false);
      expect(await readdir(folder)).toEqual([]);
    });

    it("drops what is missing of a Session, or of all of an Agent's, as they are deleted", async () => {
      for (const which of [[SESSION_ID], []]) {
        const { writer, folder } = await gapped();
        const said: [unknown, boolean][] = [];
        writer.onUnsavedChange((filled) => said.push([writer.unsaved(), filled]));
        await forgetTraces(tracesDir, "sess_other");
        await forgetTraces(folder);
        expect(writer.unsaved()?.records).toBe(1);
        await forgetTraces(tracesDir, ...which);
        expect(said).toEqual([[null, false]]);
        await rm(folder, { recursive: true });
        expect(await writer.saveUnsaved()).toBe(true);
        expect(await readdir(tracesDir)).not.toContain(basename(folder));
      }
    });

    it("is found from another copy of core, such as the host's beside a plugin's", async () => {
      vi.resetModules();
      const other = await import("../src/trace/index.js");
      expect(other.Writer).not.toBe(Writer);

      const kept = await gapped();
      expect(await other.settleTrace(tracesDir, SESSION_ID)).toBe(true);
      expect(kept.writer.unsaved()).toBeNull();
      await rm(kept.folder, { recursive: true });

      const { writer } = await gapped();
      await other.forgetTraces(tracesDir, SESSION_ID);
      expect(writer.unsaved()).toBeNull();
    });

    describe("a copy that failed", () => {
      /** Refuses the next copy after it took `ms`. */
      const refuseCopy = (ms: number) =>
        vi.mocked(writeFile).mockImplementationOnce(() => {
          vi.setSystemTime(Date.now() + ms);
          return Promise.reject(new Error("no quota"));
        });

      it.each([
        ["at the next attempt when it took no time", 0, 0],
        ["after five times as long as it took", 400, 2000],
        ["after 15 seconds at the latest", 60_000, 15_000],
      ])("is made again %s", async (_when, took, rest) => {
        const { writer, path } = await gapped();
        vi.useFakeTimers({ toFake: ["Date"] });
        refuseCopy(took);
        expect(await writer.saveUnsaved()).toBe(false);
        vi.mocked(writeFile).mockClear();
        if (rest > 0) {
          vi.setSystemTime(Date.now() + rest - 1);
          expect(await writer.saveUnsaved()).toBe(false);
          expect(writeFile).not.toHaveBeenCalled();
          expect(await letters(path)).toBe("a_c");
          vi.setSystemTime(Date.now() + 1);
        }
        expect(await writer.saveUnsaved()).toBe(true);
        expect(await letters(path)).toBe("abc");
      });

      it("is made again at once as the writer is closed", async () => {
        const { writer, path } = await gapped();
        vi.useFakeTimers({ toFake: ["Date"] });
        refuseCopy(60_000);
        expect(await writer.saveUnsaved()).toBe(false);
        expect(await writer.close()).toBe(true);
        expect(await letters(path)).toBe("abc");
      });
    });

    it("removes the copy a crash left once the Session is continued", async () => {
      const { writer, path, folder } = await gapped();
      await writer.close();
      const copy = join(folder, traceCopyFileName(SESSION_ID));
      await writeFile(copy, "half of the file");
      await newWriter().write(assistantText("d"));
      expect(await readdir(folder)).toEqual([basename(path)]);
      expect(await letters(path)).toBe("abcd");
    });

    it("another writer of the Session waits for what is missing, and loses nothing to it", async () => {
      const [first, second] = [newWriter(), newWriter()];
      await first.write(assistantText("a"));
      const disk = await refusingDisk("ENOSPC", 1000);
      await first.write(assistantText(`b${"x".repeat(2000)}`));
      expect(await settleTrace(tracesDir, SESSION_ID)).toBe(false);
      expect(await settleTrace(tracesDir, "another")).toBe(true);
      await second.write(assistantText("c"));
      disk.free();
      // Bringing the record in replaces the file while the other one goes on writing to it.
      const later = [..."defghijk"].map((text) => second.write(assistantText(text)));
      const [settled] = await Promise.all([settleTrace(tracesDir, SESSION_ID), ...later]);
      expect(settled).toBe(true);
      expect(await letters(second.currentPath())).toBe("abcdefghijk");
    });

    it.each([
      ["", false],
      [", and never without the session_meta its file opens with", true],
    ])(
      "whatever the disk takes is there from then on, in order, through refusals of every kind%s",
      async (_, opens) => {
        const proto = await fileHandleProto(tracesDir);
        const real = { write: proto.write, truncate: proto.truncate };
        const disk = await vi.importActual<typeof import("node:fs/promises")>("node:fs/promises");
        const refuse = (code: string) => Promise.reject(Object.assign(new Error(code), { code }));
        for (let seed = 1; seed <= 12; seed++) {
          let state = seed;
          const chance = () => (state = (state * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
          const writer = new Writer({
            tracesDir,
            sessionId: `s${seed}`,
            date: new Date(2026, 0, 9),
          });
          /** Per file: every record, and those the disk took when they were written. */
          const files = [
            { path: writer.currentPath(), all: [] as string[], taken: [] as string[] },
          ];
          let healthy = false;
          const begin = async () => {
            if (!opens) return;
            await writer.write(meta());
            files.at(-1)!.all.push("opening");
          };
          vi.spyOn(proto, "write").mockImplementation(function (this: unknown, ...args: unknown[]) {
            const [data, from, length] = args as [Buffer, number, number];
            const dice = healthy ? 1 : chance();
            if (dice < 0.3) return refuse(["ENOSPC", "EIO", "EACCES"][Math.floor(dice * 10)]!);
            if (dice < 0.35) return Promise.resolve({ bytesWritten: 0 });
            const part = dice < 0.6 ? Math.max(1, Math.floor(length * chance())) : length;
            return real.write.call(this, data, from, part);
          });
          vi.spyOn(proto, "truncate").mockImplementation(function (this: unknown, ...args) {
            return !healthy && chance() < 0.3 ? refuse("EIO") : real.truncate.apply(this, args);
          });
          vi.mocked(open).mockImplementation(async (...args) => {
            const handle = await disk.open(...args);
            const close = handle.close.bind(handle);
            handle.close = async () => {
              await close();
              if (!healthy && chance() < 0.05) await refuse("EIO");
            };
            return handle;
          });
          const onDisk = async (path: string) =>
            parseTraceLines(await readFile(path, "utf8").catch(() => ""))
              .filter((m) => !isRecordUnsaved(m))
              .map((m) => (m.payload as { text?: string }).text ?? "opening");
          await begin();
          for (let i = 0; i < 20; i++) {
            freeSpace(chance() < 0.5 ? 0 : 1e9);
            if (chance() < 0.08) {
              await writer.rotate();
              files.push({ path: writer.currentPath(), all: [], taken: [] });
              await begin();
            }
            const text = `${i} é漢 ${"z".repeat(Math.floor(chance() * 40))}`;
            const missing = writer.unsaved()?.records ?? 0;
            await writer.write(assistantText(text));
            const file = files.at(-1)!;
            file.all.push(text);
            // An opening that came in just now makes the count say nothing about this record.
            if (!opens && (writer.unsaved()?.records ?? 0) === missing) file.taken.push(text);
            if (chance() < 0.3) await writer.saveUnsaved();
            // What a crash at this moment would leave.
            for (const file of files) {
              const { path, all, taken } = file;
              const there = await onDisk(path);
              expect(there).toEqual(all.filter((t) => there.includes(t)));
              expect(there).toEqual(expect.arrayContaining(taken));
              file.taken = [...new Set([...taken, ...there])];
              if (opens && there.length > 0) expect(there[0]).toBe("opening");
            }
          }
          healthy = true;
          freeSpace(1e9);
          expect(await writer.close()).toBe(true);
          for (const { path, all } of files) expect(await onDisk(path)).toEqual(all);
        }
      },
    );

    it("tries again on its own, with no further write", async () => {
      const writer = newWriter();
      const disk = await refusingDisk("ENOSPC");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      const answer = assistantText("the last words of a turn");
      await writer.write(answer);
      expect(writer.unsaved()).not.toBeNull();
      disk.free();
      vi.advanceTimersByTime(3000);
      vi.useRealTimers();
      await vi.waitFor(() => expect(writer.unsaved()).toBeNull());
      expect(await readTrace(writer.currentPath())).toEqual([answer]);
    });

    it("says when it begins, when the reason changes, when records come in and when it ends", async () => {
      const writer = newWriter();
      const said: [string | null, boolean][] = [];
      writer.onUnsavedChange((filled) => said.push([writer.unsaved()?.reason ?? null, filled]));
      const full = await refusingDisk("ENOSPC");
      await writer.write(assistantText("one"));
      await writer.write(assistantText("two"));
      const since = writer.unsaved()?.since;
      full.free();
      const locked = await refusingDisk("EACCES");
      await writer.write(assistantText(`three ${"x".repeat(50_000)}`));
      expect(writer.unsaved()).toEqual({ reason: "no_permission", since, records: 3 });
      locked.free();
      freeSpace(4 * 1024 * 1024 + 10_000);
      expect(await writer.saveUnsaved()).toBe(false);
      expect(await writer.saveUnsaved()).toBe(false);
      freeSpace(1e9);
      expect(await writer.saveUnsaved()).toBe(true);
      expect(said).toEqual([
        ["disk_full", false],
        ["no_permission", false],
        ["disk_full", true],
        [null, true],
      ]);
    });

    it("stops trying once closed, after one last attempt", async () => {
      const writer = newWriter();
      const disk = await refusingDisk("ENOSPC");
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
      await writer.write(assistantText("kept"));
      expect(await writer.close()).toBe(false);
      expect(vi.getTimerCount()).toBe(0);
      disk.free();
      expect(await writer.close()).toBe(true);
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
