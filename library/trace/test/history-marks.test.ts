/**
 * A page of a long conversation is read from the marks in its Trace files (src/trace-marks.ts).
 *
 * Whatever the marks, a page is the page: the same records, prior numbers, cursor, model and
 * Task start as a read of the whole file gives. Every scenario walks a conversation from its
 * end to its beginning, page by page, under several unit counts and byte budgets, with a service
 * that reads whole files beside one whose marks lie close together.
 *
 * - Given a conversation of many shapes (tasks of many steps, steering, compactions, images,
 *   model switches, subagents, a rotated file), the pages are the same while the marks are made,
 *   when they are used, and after a restart.
 * - Given marks, the newest page reads the end of the file only, also when one Task alone fills it.
 *   The marks of such a Task hold each of its tool runs once, and its tool time counts runs that
 *   overlap, touch or come out of order once.
 * - Given a file that grew, an earlier file of the Session that did, a subagent that went on, the
 *   pages are those of the files as they are.
 * - Given a file rewritten, cut short, put back from a copy, or edited by hand so that its size
 *   and its modification time stay the same, before a read or in the middle of one, no page shows
 *   what was there before; a file written a moment ago is never taken for unchanged.
 * - Given the database of a 0.2.23 server that a hot update boots on, a long conversation opens,
 *   and its marks are kept.
 * - Given a database that takes no writes, as on a full disk, the pages are the same, without marks,
 *   with marks and with marks that no longer fit. Once there is room, the marks are written.
 */
import { renameSync } from "node:fs";
import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  imageUrlMessage,
  requestBegin,
  requestEnd,
  sessionMeta,
  sessionUpdate,
  subagentEvent,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import { buildModelSwitchMessage } from "@prismshadow/amsp/markers";
import type { AmspRecord } from "@prismshadow/penguin-core";
import { wire } from "@prismshadow/penguin-core/kernel";
import { applySchemas, openBareDatabase } from "@prismshadow/penguin-library-db";
import { addToolRun, decodeCursor, mergedIntervalMs } from "../src/message-window.js";
import type { ToolRun } from "../src/message-window.js";
import { TRACE_SCHEMA } from "../src/schema.js";
import { TraceIndexService } from "../src/trace-index.js";
import { fileStamp } from "../src/trace-marks.js";
import { TraceService } from "../src/trace-service.js";
import type { MessagesPageRequest, MessagesPageResult } from "../src/trace.js";
import { makeTempRoot, makeTraceHarness, writeTraceFile } from "./helpers.js";

const P = "project-m";
const A = "agent-m";
const DAY = "2026-08-03";
const S = "session-2026-08-03-09-00-00-aabb0001";
const CHILDREN = [1, 2, 3].map((n) => `session-2026-08-03-09-00-0${n}-ccdd000${n}`);

const meta = (id: string, model = "m1"): AmspRecord =>
  sessionMeta({
    session_id: id,
    model_id: model,
    provider: "custom",
    model_context_window: 100_000,
    system_prompt: "sp",
    agent_state: "/tmp/a",
    workspace: "/ws/one",
    source: "user",
  });

const counts = (total: number) => ({ cache_read: 0, cache_write: 0, output: total, total });

/** A repeatable stream of numbers in [0, n). */
function dice(seed: number): (n: number) => number {
  let x = seed;
  return (n) => {
    x = (x * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((x / 2_147_483_648) * n);
  };
}

/** `units` Tasks of every shape a window's cuts and numbers depend on, a second or more apart. */
function conversation(roll: (n: number) => number, units: number, children: string[]) {
  const records: AmspRecord[] = [];
  let at = Date.UTC(2026, 7, 3, 9);
  let tokens = 0;
  let call = 0;
  const say = (...said: AmspRecord[]): void => {
    for (const record of said) {
      at += 200 + roll(3000);
      records.push({ ...record, timestamp: new Date(at).toISOString() });
    }
  };
  const step = (): void => {
    say(requestBegin());
    if (roll(3) === 0) say(thinkingMessage("t".repeat(roll(300))));
    const ids = Array.from({ length: 1 + roll(3) }, () => `call-${(call += 1)}`);
    for (const id of ids) say(toolCall({ name: "exec", arguments: "{}", toolCallId: id }));
    say(requestEnd("completed"), tokenUsage(counts((tokens += roll(900))), counts(roll(900))));
    const child = roll(6) === 0 ? children.shift() : undefined;
    if (child !== undefined) say(subagentEvent(child));
    for (const id of ids) {
      const output = "o".repeat(roll(1500));
      say(toolCallOutput({ output, toolCallId: id, status: "completed" }));
    }
    if (roll(5) === 0) say(userText("[user_steering]\nmore of it\n[/user_steering]"));
  };
  for (let n = 0; n < units; n++) {
    say(taskBegin(), userText(`ask ${n}`));
    if (roll(6) === 0) say(imageUrlMessage("data:image/png;base64,iVBORw0KGgo="));
    for (let i = roll(7); i > 0; i--) step();
    if (roll(6) === 0) {
      const cause = { reason: "context", mode: "summarize" } as const;
      say(compactionBegin({ ...cause, context: 9, turns: 1 }), requestBegin());
      say(assistantText("a summary"), tokenUsage(counts((tokens += 5)), counts(5)));
      say(requestEnd("completed"), compactionEnd({ ...cause, status: "completed" }));
    }
    say(requestBegin(), assistantText(`answer ${n} ${"a".repeat(roll(400))}`));
    say(requestEnd("completed"), tokenUsage(counts((tokens += 40)), counts(40)), taskEnd());
    if (roll(8) === 0) {
      // The next context opens with a handoff that names the Session itself: no Task of its own.
      const handoff = buildModelSwitchMessage({ sessionId: S, prevModelId: "m1" });
      say(sessionUpdate({ provider: "custom", model_id: `m-${n}` }), userText(handoff));
    }
  }
  return records;
}

let root: string;
let h: ReturnType<typeof makeTraceHarness>;
let plain: ReturnType<typeof makeTraceHarness>;
/** Reads whole files, over index rows of its own that keep nothing about them. */
let whole: TraceService;
let marked: TraceService;
let bytesRead: number;

/** A service over the same index rows that has read nothing yet, as after a restart. */
function service(segmentBytes: number): TraceService {
  const store = h.traceIndex.repo;
  const index = wire(TraceIndexService, { paths: { root }, repo: store, sources: h.sources });
  const made = wire(TraceService, { paths: { root }, index, store, sources: h.sources });
  made.segmentBytes = segmentBytes;
  return made;
}

beforeEach(async () => {
  root = await makeTempRoot();
  // A minute later than the files say: one written just now is trusted less (fileStamp).
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 60_000 });
  h = makeTraceHarness(root);
  plain = makeTraceHarness(root);
  whole = plain.service;
  whole.segmentBytes = Infinity;
  vi.spyOn(plain.traceIndex.repo, "getPageStats").mockReturnValue(null);
  marked = service(2000);
  bytesRead = 0;
  marked.observeShardRead = (_path, bytes) => (bytesRead += bytes);
});
afterEach(async () => {
  vi.useRealTimers();
  h.close();
  plain.close();
  await fs.rm(root, { recursive: true, force: true });
});

const write = (id: string, index: number, records: AmspRecord[]) =>
  writeTraceFile(root, P, A, DAY, id, index, records);

const marks = (index = 1): number => {
  const kept = h.traceIndex.repo.getMarks(P, A, S, index);
  return kept === null ? 0 : (JSON.parse(kept) as { marks: unknown[] }).marks.length;
};

/** Every page from the end to the beginning; each asked of both services. */
async function walk(limit: number, budget?: number): Promise<MessagesPageResult[]> {
  const pages: MessagesPageResult[] = [];
  const size = budget !== undefined ? { budget } : {};
  let req: MessagesPageRequest = { kind: "tail", limit, ...size };
  for (;;) {
    const expected = await whole.readMessagesPage(P, A, S, req);
    expect(await marked.readMessagesPage(P, A, S, req)).toEqual(expected);
    pages.push(expected);
    if (expected.before === undefined) return pages;
    req = { kind: "before", cursor: decodeCursor(expected.before)!, limit, ...size };
  }
}

async function walks(): Promise<void> {
  await walk(1, 500);
  await walk(3, 6000);
  await walk(20, 2500);
  await walk(20);
}

describe("a page read from marks", () => {
  for (const seed of [1, 2, 3]) {
    it(`is the page of the whole file (conversation ${seed})`, async () => {
      const roll = dice(seed);
      const children = [...CHILDREN];
      const first = conversation(roll, 7, children);
      const second = conversation(roll, 7, children);
      for (const id of CHILDREN) {
        const own = conversation(roll, 2, []);
        await write(id, 1, [meta(id), ...own]);
      }
      await write(S, 1, [meta(S), ...first]);
      await write(S, 2, [meta(S, "m2"), ...second]);
      await walks();
      expect(marks(1)).toBeGreaterThan(3);
      expect(marks(2)).toBeGreaterThan(3);
      // Again, now that every mark is there, and by a service that has read nothing yet.
      marked = service(2000);
      await walks();
      // Hundreds of reads of whole files: more than the usual 5 s on a busy machine.
    }, 30_000);
  }

  it("reads the end of the file only", async () => {
    const file = await write(S, 1, [meta(S), ...conversation(dice(7), 60, [])]);
    const { size } = await fs.stat(file);
    const tail = { kind: "tail", limit: 3, budget: 1500 } as const;
    await marked.readMessagesPage(P, A, S, tail);
    expect(bytesRead).toBe(size);
    bytesRead = 0;
    const page = await marked.readMessagesPage(P, A, S, tail);
    expect(page).toEqual(await whole.readMessagesPage(P, A, S, tail));
    expect(bytesRead).toBeGreaterThan(0);
    expect(bytesRead).toBeLessThan(size / 10);
  });

  it("reads the last steps only when one Task fills the page", async () => {
    const steps = Array.from({ length: 120 }, (_, n) => [
      requestBegin(),
      toolCall({ name: "exec", arguments: "{}", toolCallId: `c${n}` }),
      requestEnd("completed"),
      toolCallOutput({ output: "o".repeat(500), toolCallId: `c${n}`, status: "completed" }),
    ])
      .flat()
      .map((record, n) => ({
        ...record,
        timestamp: new Date(Date.UTC(2026, 7, 3, 9, 0, n)).toISOString(),
      }));
    const file = await write(S, 1, [meta(S), userText("go"), ...steps]);
    const { size } = await fs.stat(file);
    const pages = await walk(20, 3000);
    expect(pages.length).toBeGreaterThan(5);
    bytesRead = 0;
    await marked.readMessagesPage(P, A, S, { kind: "tail", limit: 20, budget: 3000 });
    expect(bytesRead).toBeLessThan(size / 10);
    const kept = JSON.parse(h.traceIndex.repo.getMarks(P, A, S, 1)!) as {
      marks: Array<{ state: { task: { toolIntervals: ToolRun[] } } }>;
    };
    const runs = kept.marks.flatMap((mark) => mark.state.task.toolIntervals);
    expect(runs.length).toBeGreaterThan(100);
    expect(new Set(runs.map(String)).size).toBe(runs.length);
  });

  it("counts the time of tools that run side by side once", () => {
    const roll = dice(21);
    for (let round = 0; round < 200; round++) {
      const task = { toolIntervals: [] as ToolRun[], toolMs: 0 };
      const runs: ToolRun[] = [];
      for (let n = 1 + roll(40); n > 0; n--) {
        // Mostly in order, as they settle; some far back, as after a clock was set.
        const start = roll(5) === 0 ? roll(1000) : 20 * runs.length + roll(60);
        runs.push([start, start + 1 + roll(80)]);
        addToolRun(task, runs.at(-1)!);
        expect(task.toolMs).toBe(mergedIntervalMs(runs));
      }
      const { toolIntervals } = task;
      expect(toolIntervals.every(([start], i) => i === 0 || start > toolIntervals[i - 1]![1])).toBe(
        true,
      );
    }
  });
});

describe("marks and files that change", () => {
  it("goes on from the last mark when the file grew", async () => {
    const roll = dice(11);
    const file = await write(S, 1, [meta(S), ...conversation(roll, 8, [])]);
    await walks();
    const before = marks();
    const more = conversation(roll, 4, []);
    await fs.appendFile(file, more.map((record) => `${JSON.stringify(record)}\n`).join(""));
    await walks();
    expect(marks()).toBeGreaterThan(before);
  });

  it("counts what a subagent spent since", async () => {
    const [child] = CHILDREN;
    const told = [userText("first"), subagentEvent(child!), assistantText("sent")];
    await write(S, 1, [meta(S), ...told, ...conversation(dice(12), 12, [])]);
    const file = await write(child!, 1, [meta(child!), tokenUsage(counts(100), counts(100))]);
    const spent = async () => (await walk(1))[0]!.prior.subagentTokens;
    expect(await spent()).toBe(100);
    await fs.appendFile(file, `${JSON.stringify(tokenUsage(counts(150), counts(50)))}\n`);
    expect(await spent()).toBe(150);
  });

  it("counts on from an earlier file that grew", async () => {
    const [child] = CHILDREN;
    await write(child!, 1, [meta(child!), tokenUsage(counts(100), counts(100))]);
    const file = await write(S, 1, [meta(S), userText("first"), assistantText("one")]);
    await write(S, 2, [meta(S), ...conversation(dice(15), 8, [])]);
    const spent = async () => (await walk(1))[0]!.prior.subagentTokens;
    expect(await spent()).toBe(0);
    expect(marks(2)).toBeGreaterThan(3);
    await fs.appendFile(file, `${JSON.stringify(subagentEvent(child!))}\n`);
    expect(await spent()).toBe(100);
  });

  it("makes its marks again for a file rewritten or cut short", async () => {
    const file = await write(S, 1, [meta(S), ...conversation(dice(13), 8, [])]);
    await walks();
    const other = [meta(S), ...conversation(dice(14), 12, [])];
    await fs.writeFile(file, other.map((record) => `${JSON.stringify(record)}\n`).join(""));
    await walks();
    const text = await fs.readFile(file, "utf8");
    // Torn in the middle of a record, as a crash leaves it.
    await fs.writeFile(file, text.slice(0, Math.floor(text.length / 2)));
    await walks();
  });

  /** The file's first Task starts a minute earlier; the size and the modification time stay. */
  async function edit(file: string): Promise<void> {
    const { atime, mtime, size } = await fs.stat(file);
    let left = 3;
    const text = (await fs.readFile(file, "utf8")).replace(/T09:00:0\d\.\d{3}Z/g, (time) =>
      left-- > 0 ? "T08:59:00.000Z" : time,
    );
    await fs.writeFile(file, text);
    await fs.utimes(file, atime, mtime);
    expect((await fs.stat(file)).size).toBe(size);
  }

  const elapsed = async () => (await walk(1))[0]!.prior.elapsedMs;

  it("sees an edit that leaves the size and the modification time as they were", async () => {
    const file = await write(S, 1, [meta(S), ...conversation(dice(16), 12, [])]);
    await walks();
    const before = await elapsed();
    await edit(file);
    expect(await elapsed()).toBeGreaterThan(before + 55_000);
    await walks();
  });

  it("sees such an edit in an earlier file of the Session", async () => {
    const roll = dice(17);
    const file = await write(S, 1, [meta(S), ...conversation(roll, 8, [])]);
    await write(S, 2, [meta(S), ...conversation(roll, 8, [])]);
    await walks();
    const before = await elapsed();
    await edit(file);
    expect(await elapsed()).toBeGreaterThan(before + 55_000);
    await walks();
  });

  it("reads a file put back from a copy as it was then", async () => {
    const roll = dice(18);
    const file = await write(S, 1, [meta(S), ...conversation(roll, 8, [])]);
    await fs.cp(file, `${file}.bak`, { preserveTimestamps: true });
    await edit(file);
    const more = conversation(roll, 8, []);
    await fs.appendFile(file, more.map((record) => `${JSON.stringify(record)}\n`).join(""));
    await walks();
    const before = await elapsed();
    await fs.rename(`${file}.bak`, file);
    expect(await elapsed()).toBeLessThan(before - 55_000);
    await walks();
  });

  it("reads again when the file is replaced in the middle of a read", async () => {
    const file = await write(S, 1, [meta(S), ...conversation(dice(19), 12, [])]);
    await walks();
    const other = [meta(S), ...conversation(dice(20), 14, [])];
    await fs.writeFile(
      `${file}.new`,
      other.map((record) => `${JSON.stringify(record)}\n`).join(""),
    );
    const { repo } = h.traceIndex;
    const getMarks = repo.getMarks.bind(repo);
    vi.spyOn(repo, "getMarks").mockImplementationOnce((...of) => {
      const kept = getMarks(...of);
      renameSync(`${file}.new`, file);
      return kept;
    });
    const tail = { kind: "tail", limit: 3, budget: 1500 } as const;
    const page = await marked.readMessagesPage(P, A, S, tail);
    expect(page).toEqual(await whole.readMessagesPage(P, A, S, tail));
    await walks();
  });

  it("opens after a hot update of a 0.2.23 server, and keeps its marks", async () => {
    // The table as 0.2.23 made it. A hot update boots on the open database, so the schema's own
    // statements are all that reaches it (DbModule).
    const db = openBareDatabase(":memory:");
    db.exec(`CREATE TABLE trace_files (
      project_id TEXT NOT NULL,
      agent_id   TEXT NOT NULL,
      session_id TEXT NOT NULL,
      file_index INTEGER NOT NULL,
      date       TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      page_stats TEXT,
      PRIMARY KEY (project_id, agent_id, session_id, file_index)
    )`);
    applySchemas(db, [TRACE_SCHEMA]);
    h.close();
    h = makeTraceHarness(root, { db });
    marked = service(2000);
    await write(S, 1, [meta(S), ...conversation(dice(22), 12, [])]);
    await walks();
    expect(marks()).toBeGreaterThan(3);
  });

  it("opens while the disk is full, and writes the marks once there is room", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await write(S, 1, [meta(S), ...conversation(dice(23), 12, [])]);
    h.refuseIndexWrites(true);
    await walks();
    const stored = () =>
      h.db.prepare("SELECT marks FROM trace_files WHERE session_id = ?").get(S)?.marks ?? null;
    expect(stored()).toBeNull();
    h.refuseIndexWrites(false);
    await walk(1);
    expect(stored()).not.toBeNull();
    // Kept from before the disk filled up, and of use.
    h.refuseIndexWrites(true);
    bytesRead = 0;
    await marked.readMessagesPage(P, A, S, { kind: "tail", limit: 1, budget: 500 });
    expect(bytesRead).toBeLessThan(10_000);
  });

  it("opens a file replaced while the disk is full, though its old marks stay on disk", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const file = await write(S, 1, [meta(S), ...conversation(dice(24), 12, [])]);
    await walks();
    h.refuseIndexWrites(true);
    const other = [meta(S), ...conversation(dice(25), 14, [])];
    await fs.writeFile(
      `${file}.new`,
      other.map((record) => `${JSON.stringify(record)}\n`).join(""),
    );
    // In the middle of a read: its marks were found to fit, and are no longer.
    const { repo } = h.traceIndex;
    const getMarks = repo.getMarks.bind(repo);
    vi.spyOn(repo, "getMarks").mockImplementationOnce((...of) => {
      const kept = getMarks(...of);
      renameSync(`${file}.new`, file);
      return kept;
    });
    await marked.readMessagesPage(P, A, S, { kind: "tail", limit: 3, budget: 1500 });
    await walks();
  });

  it("knows a file by its stamp only once it has been still for a while", async () => {
    const file = await write(S, 1, [meta(S)]);
    const stamp = fileStamp(file);
    expect(fileStamp(file)).toBe(stamp);
    const { atime, mtime } = await fs.stat(file);
    await fs.writeFile(file, await fs.readFile(file));
    await fs.utimes(file, atime, mtime);
    expect(fileStamp(file)).not.toBe(stamp);
    vi.useRealTimers();
    expect(fileStamp(file)).not.toBe(fileStamp(file));
  });
});
