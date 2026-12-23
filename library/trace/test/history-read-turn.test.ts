/**
 * How a history read reaches its Trace files (TraceService.readHistoryWindow).
 *
 * A conversation that opens waits for this read while the server is busy with the page's other
 * requests, so the read must not give the event loop away for a file call.
 *
 * - Given a Session the index knows, its window is read within one turn of the event loop, its
 *   subagent's Trace included, and no other Session's file is looked for, also right after a
 *   restart, when the index has not been compared with the disk yet.
 * - Given a file written after the ones the index knows, the read holds its records.
 * - Given a known file that is gone, the read holds what is left.
 * - Given an earlier file put back that the index does not know, the read holds it.
 * - Given an older file that grew, the window scan kept for it is not used any more.
 * - Given an index that takes no writes, as on a full disk, Sessions are read with what their
 *   files hold now, new files and new Sessions included, also after a restart; a file that is
 *   gone is gone. Once writes work again, a read brings the index up to date.
 * - Given subagents that together outweigh what one turn reads, the loop turns between them.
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

  const { service, index } = restarted();
  const { texts, turned } = await read(service);
  expect(texts).toEqual(["ask", "child ask", "child answer", "answer"]);
  expect(turned).toBe(false);
  expect(index.counters).toEqual({ gateStats: 0, dirScans: 0, headReads: 0 });
});

it("holds a file written after the ones the index knows", async () => {
  await write(S, 1, [meta(S), userText("first"), assistantText("one")]);
  await h.traceIndex.reconcileAgent(P, A);
  await write(S, 2, [meta(S), userText("second"), assistantText("two")]);
  expect((await read(h.service)).texts).toEqual(["first", "one", "second", "two"]);
});

it("holds what is left when a known file is gone", async () => {
  await write(S, 1, [meta(S), userText("first"), assistantText("one")]);
  const second = await write(S, 2, [meta(S), userText("second"), assistantText("two")]);
  await h.traceIndex.reconcileAgent(P, A);
  await fs.rm(second);
  expect((await read(h.service)).texts).toEqual(["first", "one"]);
});

it("holds an earlier file that was put back", async () => {
  await write(S, 2, [meta(S), userText("second"), assistantText("two")]);
  await h.traceIndex.reconcileAgent(P, A);
  await write(S, 1, [meta(S), userText("first"), assistantText("one")]);
  expect((await read(h.service)).texts).toEqual(["first", "one", "second", "two"]);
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
  const removed = await write(CHILD, 1, [meta(CHILD), userText("removed meanwhile")]);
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
  const { service, index } = restarted();
  await index.reconcileAgent(P, A);
  expect(await last(service)).toEqual(grown);

  const other = "session-2026-07-20-10-00-09-ccdd0009";
  const third = await write(S, 3, [meta(S), userText("third")]);
  await write(other, 1, [meta(other), userText("a new chat")]);
  await h.traceIndex.reconcileAgent(P, A);
  expect((await read(h.service)).texts).toContain("third");
  expect((await read(h.service, other)).texts).toEqual(["a new chat"]);
  expect(h.traceIndex.repo.getSession(other)?.metaRead).toBe(true);
  expect(h.traceIndex.repo.listSessionsByAgent(P, A).map((s) => s.sessionId)).toContain(other);
  expect(h.traceIndex.repo.findAgentBySession(P, other)).toBe(A);
  await fs.rm(third);
  await fs.rm(removed);
  await h.traceIndex.reconcileAgent(P, A);
  expect((await read(h.service)).texts).not.toContain("third");
  expect(h.traceIndex.repo.listFilesBySession(P, A, CHILD)).toEqual([]);
  expect(warned).toHaveBeenCalledTimes(1);

  h.refuseIndexWrites(false);
  expect(await last(h.service)).toEqual(grown);
  const { index: fresh } = restarted();
  const known = fresh.repo.listFilesByAgent(P, A);
  expect(known.map((f) => [f.sessionId, f.fileIndex])).toEqual([
    [other, 1],
    [S, 1],
    [S, 2],
  ]);
  expect(known[1]?.sizeBytes).toBe((await fs.stat(first)).size);
  expect(fresh.repo.getSession(other)?.metaRead).toBe(true);
  warned.mockRestore();
});

it("lets the event loop turn between subagents that are large together", async () => {
  const children = [1, 2, 3].map((n) => `session-2026-07-20-10-00-0${n}-ccdd000${n}`);
  await write(S, 1, [meta(S), userText("ask"), ...children.map((id) => subagentEvent(id))]);
  for (const id of children) {
    await write(id, 1, [meta(id), assistantText("x".repeat(2 * 1024 * 1024))]);
  }
  await h.traceIndex.reconcileAgent(P, A);
  expect((await read(h.service)).turned).toBe(true);
});
