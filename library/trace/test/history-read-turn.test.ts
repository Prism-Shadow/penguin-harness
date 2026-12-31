/**
 * How a history read reaches its Trace files (TraceService.readHistoryWindow).
 *
 * A conversation that opens waits for this read while the server is busy with the page's other
 * requests, so the read must not give the event loop away for a file call.
 *
 * - Given a Session the index knows, its window is read within one turn of the event loop, its
 *   subagent's Trace included, and no other Session's file is looked for, also right after a
 *   restart, when the index has not been compared with the disk yet.
 * - Given files before and after the ones the index knows, the read holds their records; given a
 *   known file that is gone, it holds what is left.
 * - Given an older file that grew, the window scan kept for it is not used any more.
 * - Given an index that takes no writes, as on a full disk, a Session whose files grew is read
 *   with what they hold now, also after a restart.
 * - Given a file that takes longer than one turn may, the loop turns while it is read,
 *   and a short conversation asked for meanwhile is there before it.
 */
import fs from "node:fs/promises";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  assistantText,
  sessionMeta,
  subagentEvent,
  tokenUsage,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, SessionMetaPayload } from "@prismshadow/penguin-core";
import { TraceIndexService } from "../src/trace-index.js";
import { TraceService } from "../src/trace-service.js";
import { wire } from "@prismshadow/penguin-core/kernel";
import { makeTempRoot, makeTraceHarness, writeTraceFile } from "./helpers.js";

const P = "project-h";
const A = "agent-h";
const DAY = "2026-07-20";
const S = "session-2026-07-20-10-00-00-aabb0001";
const CHILD = "session-2026-07-20-10-00-05-ccdd0002";
const OTHER = "session-2026-07-19-09-00-00-eeff0003";

const meta = (session_id: string): AmspRecord =>
  sessionMeta({
    session_id,
    model_id: "m1",
    provider: "custom",
    model_context_window: 1000,
    system_prompt: "sp",
    agent_state: "/tmp/a",
    workspace: "/ws/one",
    source: "user",
  } satisfies SessionMetaPayload);

const usage = (total: number): AmspRecord => {
  const counts = { cache_read: 0, cache_write: 0, output: total, total };
  return tokenUsage(counts, counts);
};

let root: string;
let h: ReturnType<typeof makeTraceHarness>;

beforeEach(async () => {
  root = await makeTempRoot();
  h = makeTraceHarness(root);
});
afterEach(async () => {
  vi.restoreAllMocks();
  h.close();
  await fs.rm(root, { recursive: true, force: true });
});

const write = (id: string, index: number, records: AmspRecord[], day = DAY) =>
  writeTraceFile(root, P, A, day, id, index, records);

const TAIL = { kind: "tail", limit: 20 } as const;

/** The window's texts, and whether the event loop turned before it was read. */
async function read(service: TraceService, id = S): Promise<{ texts: string[]; turned: boolean }> {
  let turned = false;
  setImmediate(() => (turned = true));
  const { messages } = await service.readHistoryWindow(P, A, id, TAIL);
  const texts = messages.flatMap((m) => {
    const text = (m.payload as { text?: unknown }).text;
    return typeof text === "string" ? [text.slice(0, 20)] : [];
  });
  return { texts, turned };
}

/** The same data after a restart: the rows are there, the reconciler has seen nothing yet. */
function restarted(): { service: TraceService; index: TraceIndexService } {
  const store = h.traceIndex.repo;
  const index = wire(TraceIndexService, { paths: { root }, repo: store, sources: h.sources });
  const service = wire(TraceService, { paths: { root }, index, store, sources: h.sources });
  return { service, index };
}

it("reads a known Session's window in one turn, without looking at the others", async () => {
  await write(S, 1, [meta(S), userText("ask"), subagentEvent(CHILD), assistantText("answer")]);
  await write(CHILD, 1, [meta(CHILD), userText("child ask"), assistantText("child answer")]);
  await write(OTHER, 1, [meta(OTHER), userText("elsewhere")], "2026-07-19");
  await h.traceIndex.reconcileAgent(P, A);

  // A busy machine must not make this read a long one.
  vi.spyOn(performance, "now").mockReturnValue(0);
  const { service, index } = restarted();
  const { texts, turned } = await read(service);
  expect(texts).toEqual(["ask", "child ask", "child answer", "answer"]);
  expect(turned).toBe(false);
  expect(index.counters).toEqual({ gateStats: 0, dirScans: 0, headReads: 0 });
});

it("holds files the index does not know, before and after the known one", async () => {
  await write(S, 2, [meta(S), userText("second"), assistantText("two")]);
  await h.traceIndex.reconcileAgent(P, A);
  await write(S, 1, [meta(S), userText("first"), assistantText("one")]);
  const both = ["first", "one", "second", "two"];
  expect((await read(h.service)).texts).toEqual(both);
  await write(S, 3, [meta(S), userText("third")]);
  expect((await read(h.service)).texts).toEqual([...both, "third"]);
});

it("holds what is left when a known file is gone", async () => {
  await write(S, 1, [meta(S), userText("first"), assistantText("one")]);
  const second = await write(S, 2, [meta(S), userText("second"), assistantText("two")]);
  await h.traceIndex.reconcileAgent(P, A);
  await fs.rm(second);
  expect((await read(h.service)).texts).toEqual(["first", "one"]);
});

it("scans an older file again once it grew", async () => {
  const first = await write(S, 1, [meta(S), userText("first"), assistantText("one"), usage(10)]);
  await write(S, 2, [meta(S), userText("second"), assistantText("two"), usage(20)]);
  await h.traceIndex.reconcileAgent(P, A);
  const prior = async () => {
    const { page } = await h.service.readHistoryWindow(P, A, S, { kind: "tail", limit: 1 });
    return page?.prior.sessionTokens;
  };
  expect(await prior()).toBe(10);
  await fs.appendFile(first, `${JSON.stringify(usage(30))}\n`);
  expect(await prior()).toBe(30);
});

it("reads files that grew though the index takes no writes", async () => {
  const warned = vi.spyOn(console, "warn").mockImplementation(() => undefined);
  const first = await write(S, 1, [meta(S), userText("first"), assistantText("one"), usage(10)]);
  const second = await write(S, 2, [meta(S), userText("second"), assistantText("two")]);
  await h.traceIndex.reconcileAgent(P, A);
  const last = async (service: TraceService) => {
    const { messages, page } = await service.readHistoryWindow(P, A, S, { kind: "tail", limit: 1 });
    const text = (messages.at(-1)?.payload as { text?: string }).text;
    return { text, prior: page?.prior.sessionTokens };
  };
  expect(await last(h.service)).toEqual({ text: "two", prior: 10 });

  h.refuseIndexWrites(true);
  await fs.appendFile(first, `${JSON.stringify(usage(30))}\n`);
  await fs.appendFile(second, `${JSON.stringify(assistantText("and more"))}\n`);
  const grown = { text: "and more", prior: 30 };
  expect(await last(h.service)).toEqual(grown);
  expect(await last(makeTraceHarness(root, { db: h.db }).service)).toEqual(grown);
  h.refuseIndexWrites(false);
  expect(await last(h.service)).toEqual(grown);
  warned.mockRestore();
});

it("lets the event loop turn while it reads a long file", async () => {
  const said = "é".repeat(200_000);
  await write(S, 1, [meta(S), userText("ask"), ...[1, 2, 3].map(() => assistantText(said))]);
  await h.traceIndex.reconcileAgent(P, A);
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (clock += 10));
  const { texts, turned } = await read(h.service);
  expect(turned).toBe(true);
  expect(texts).toHaveLength(4);
});

it("reads a short conversation while a long one is being read", async () => {
  await write(S, 1, [
    meta(S),
    ...Array.from({ length: 12 }, () => userText("x".repeat(256 * 1024))),
  ]);
  await write(OTHER, 1, [meta(OTHER), userText("short")]);
  await h.traceIndex.reconcileAgent(P, A);
  let clock = 0;
  vi.spyOn(performance, "now").mockImplementation(() => (clock += 10));
  const done: string[] = [];
  const long = read(h.service).then(() => done.push("long"));
  await new Promise((resolve) => setImmediate(resolve));
  const short = read(h.service, OTHER).then(() => done.push("short"));
  await Promise.all([long, short]);
  expect(done).toEqual(["short", "long"]);
});
