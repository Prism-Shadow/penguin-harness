/**
 * A history page stays within its byte budget however the conversation is shaped (issue #2197:
 * one `[scheduled_task]` prompt whose single Task spawned fourteen subagents with ~677 MB of
 * Traces between them, read as one unit, expanded whole and serialized past V8's longest string).
 * The caps are the service's own, set small here so the shapes stay small.
 *
 * - Given one Task far larger than a page, its pages are its steps: the newest page starts at a
 *   step and says when the Task began, no page parts a tool call from its output, each stays
 *   within the budget, and the pages walked back by their cursors are the transcript, once each.
 * - Given such a Task in which an early request failed with a call nobody had decided, so that the
 *   call has no output, it still reads in step pages.
 * - Given one prompt that spawned many subagents each larger than a page, the page keeps their
 *   pointers instead of their records, stays within the cap, and still counts their tokens.
 * - Given one subagent whose own Trace alone passes the page, its pointer stays on the parent's
 *   page and its history reads in pages of its own, the same way.
 * - Given a whole read past the answer cap, it is refused as `history_too_large` (413 on
 *   `/messages`, the stream's `error` event on `history`) instead of a bare internal error; the
 *   in-process read with no cap still answers.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  assistantText,
  requestBegin,
  requestEnd,
  sessionMeta,
  subagentEvent,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import type { AmspRecord, TokenCounts } from "@prismshadow/penguin-core";
import { decodeCursor } from "../src/message-window.js";
import type { HistoryStreamError, MessagesPageResult, MessagesResponse } from "../src/trace.js";
import { writeTraceFile } from "./helpers.js";
import { eventReader } from "./fixtures/history-stream.js";
import { makeTraceApp, sessionRow, uniqueSessionId, uniqueUser, USER_HEADER } from "./route-app.js";
import type { TraceApp } from "./route-app.js";

const PROJECT = "default_project";
const AGENT = "default_agent";
const DATE = "2026-12-14";
/** The page cap the scenarios read under. */
const PAGE = 32 * 1024;

let t: TraceApp;

beforeAll(async () => {
  t = await makeTraceApp({ users: [uniqueUser("admin")] });
  t.access.grant("admin", PROJECT);
  t.service.pageMaxBytes = PAGE;
});

afterAll(async () => {
  await t.removeRoot();
});

const counts = (total: number): TokenCounts => ({
  cache_read: 0,
  cache_write: 0,
  output: total,
  total,
});

/** Seconds past the scenario's start, as a Trace timestamp. */
const at = (seconds: number): string =>
  new Date(Date.UTC(2026, 11, 14, 8, 0, seconds)).toISOString();
const stamped = (seconds: number, m: AmspRecord): AmspRecord => ({ ...m, timestamp: at(seconds) });

const meta = (sessionId: string): AmspRecord =>
  sessionMeta({
    session_id: sessionId,
    provider: "custom",
    model_id: "m1",
    model_context_window: 1_000_000,
    system_prompt: "",
    agent_state: "/tmp/a",
    workspace: "/tmp/w",
    source: "user",
  });

/** One step: a request that calls a tool, the tool's output, `chars` long. */
function step(n: number, chars: number, from: number): AmspRecord[] {
  return [
    stamped(from, requestBegin()),
    stamped(
      from,
      toolCall({ name: "exec_command", arguments: `{"cmd":"s${n}"}`, toolCallId: `t${n}` }),
    ),
    stamped(from + 1, requestEnd("completed")),
    stamped(
      from + 1,
      toolCallOutput({
        output: `${n % 10}`.repeat(chars),
        toolCallId: `t${n}`,
        status: "completed",
      }),
    ),
  ];
}

/** One prompt and one Task of `steps` tool steps, then the answer. */
function longTask(
  prompt: string,
  steps: number,
  chars: number,
  sender?: "parent_agent",
): AmspRecord[] {
  const records: AmspRecord[] = [stamped(0, userText(prompt, sender))];
  for (let n = 1; n <= steps; n++) records.push(...step(n, chars, n * 2));
  const end = steps * 2 + 2;
  records.push(
    stamped(end, requestBegin()),
    stamped(end, assistantText("done")),
    stamped(end + 1, requestEnd("completed")),
    stamped(end + 1, tokenUsage(counts(1000), counts(100))),
  );
  return records;
}

/** A step that spawns `child`, whose run_subagent output names it. */
function spawn(n: number, child: string, from: number): AmspRecord[] {
  return [
    stamped(from, requestBegin()),
    stamped(
      from,
      toolCall({ name: "run_subagent", arguments: `{"prompt":"part ${n}"}`, toolCallId: `s${n}` }),
    ),
    stamped(from + 1, requestEnd("completed")),
    stamped(from + 1, subagentEvent(child)),
    stamped(
      from + 1,
      toolCallOutput({
        output: `finished [subagent idle with subagent_id sa_${n}; Session ID: ${child}]`,
        toolCallId: `s${n}`,
        status: "completed",
      }),
    ),
  ];
}

/** A child's Trace: its opening prompt, a long Task, and the tokens it spent. */
async function writeChild(
  child: string,
  steps: number,
  chars: number,
  tokens: number,
): Promise<void> {
  const task = longTask("part", steps, chars, "parent_agent");
  task[task.length - 1] = stamped(steps * 2 + 3, tokenUsage(counts(tokens), counts(tokens)));
  await writeTraceFile(t.root, PROJECT, AGENT, DATE, child, 1, [meta(child), ...task]);
}

/** A parent of one prompt whose Task spawns `children`, one step each. */
async function writeSpawningParent(sid: string, children: string[]): Promise<void> {
  t.sessions.insert(sessionRow(sid));
  const records: AmspRecord[] = [meta(sid), stamped(0, userText("[scheduled_task] run the batch"))];
  children.forEach((child, i) => records.push(...spawn(i + 1, child, (i + 1) * 2)));
  const end = children.length * 2 + 2;
  records.push(
    stamped(end, requestBegin()),
    stamped(end, assistantText("all parts done")),
    stamped(end + 1, requestEnd("completed")),
    stamped(end + 1, tokenUsage(counts(5000), counts(500))),
  );
  await writeTraceFile(t.root, PROJECT, AGENT, DATE, sid, 1, records);
}

const bytesOf = (records: readonly AmspRecord[]): number =>
  records.reduce((n, m) => n + Buffer.byteLength(JSON.stringify(m), "utf8"), 0);

/** Every page of a Session, newest first, walked back by the cursors. */
async function pages(sid: string): Promise<MessagesPageResult[]> {
  const out = [await t.service.readMessagesPage(PROJECT, AGENT, sid, { kind: "tail", limit: 20 })];
  while (out.at(-1)!.before !== undefined) {
    out.push(
      await t.service.readMessagesPage(PROJECT, AGENT, sid, {
        kind: "before",
        cursor: decodeCursor(out.at(-1)!.before!)!,
        limit: 20,
      }),
    );
  }
  return out;
}

const callIds = (records: readonly AmspRecord[], type: string): string[] =>
  records
    .filter((m) => (m.payload as { type?: string }).type === type && m.origin === undefined)
    .map((m) => (m.payload as { tool_call_id: string }).tool_call_id);

const pointers = (records: readonly AmspRecord[]): string[] =>
  records
    .filter((m) => m.type === "event_msg" && (m.payload as { type?: string }).type === "subagent")
    .map((m) => (m.payload as { session_id: string }).session_id);

describe("one Task far larger than a page", () => {
  const sid = uniqueSessionId();
  beforeAll(async () => {
    t.sessions.insert(sessionRow(sid));
    // An hour-long single turn: 60 tool steps of 4 KB, some 240 KB against a 32 KiB page.
    await writeTraceFile(t.root, PROJECT, AGENT, DATE, sid, 1, [
      meta(sid),
      ...longTask("[scheduled_task] go", 60, 4_000),
    ]);
  });

  it("reads in step pages that keep each call with its output and tile the transcript", async () => {
    const all = await pages(sid);
    expect(all.length).toBeGreaterThan(6);
    const [newest] = all;
    // The newest page starts inside the Task: it says when the Task began and holds no Task start.
    expect(newest!.taskStartedAt).toBe(at(0));
    expect(newest!.units).toBe(0);
    expect(newest!.prior.turns).toBe(1);
    for (const page of all) {
      expect(bytesOf(page.messages)).toBeLessThanOrEqual(PAGE);
      expect(callIds(page.messages, "tool_call_output")).toEqual(
        callIds(page.messages, "tool_call"),
      );
    }
    // The oldest page holds the prompt, counts its one Task, and nothing is before it.
    const oldest = all.at(-1)!;
    expect(oldest.before).toBeUndefined();
    expect(oldest.taskStartedAt).toBeUndefined();
    expect(oldest.units).toBe(1);
    const whole = await t.service.readMessages(PROJECT, AGENT, sid);
    expect(all.reverse().flatMap((p) => p.messages)).toEqual(whole);
  });

  it("carries the Task's model and tool time before a step cut in the prior", async () => {
    const [newest] = await pages(sid);
    // Every earlier step spent a second in the model; the Task itself has not finished.
    expect(newest!.prior.apiMs).toBeGreaterThan(0);
    expect(newest!.prior.elapsedMs).toBe(0);
  });
});

describe("a long Task whose first request failed with its call undecided", () => {
  it("still reads in step pages", async () => {
    const sid = uniqueSessionId();
    t.sessions.insert(sessionRow(sid));
    const [prompt, ...rest] = longTask("go", 60, 4_000);
    await writeTraceFile(t.root, PROJECT, AGENT, DATE, sid, 1, [
      meta(sid),
      prompt!,
      stamped(0, requestBegin()),
      stamped(0, toolCall({ name: "exec_command", arguments: "{}", toolCallId: "withdrawn" })),
      stamped(1, requestEnd("retryable")),
      ...rest,
    ]);
    const all = await pages(sid);
    expect(all.length).toBeGreaterThan(6);
    for (const page of all) expect(bytesOf(page.messages)).toBeLessThanOrEqual(PAGE);
  });
});

describe("one prompt that spawned many subagents, each larger than a page", () => {
  const sid = uniqueSessionId();
  const children = Array.from({ length: 14 }, () => uniqueSessionId());
  beforeAll(async () => {
    // Each child: 20 steps of 4 KB, some 80 KB, more than the 32 KiB page on its own.
    for (const [i, child] of children.entries()) await writeChild(child, 20, 4_000, 100 + i);
    await writeSpawningParent(sid, children);
  });

  it("keeps their pointers instead of their records, stays within the cap and counts their tokens", async () => {
    const all = await pages(sid);
    const everyTokens = children.reduce((n, _c, i) => n + 100 + i, 0);
    for (const page of all) {
      expect(bytesOf(page.messages)).toBeLessThanOrEqual(PAGE);
      expect(page.messages.some((m) => m.origin !== undefined)).toBe(false);
    }
    // Every child is named exactly once, by its pointer, on the page its spawn is on.
    expect(all.flatMap((p) => pointers(p.messages)).sort()).toEqual([...children].sort());
    // The newest page's prior holds every child's tokens: those spawned before it and those it names.
    expect(all[0]!.prior.subagentTokens).toBe(everyTokens);
  });

  it("refuses the whole read past the answer cap as history_too_large, on both routes", async () => {
    const cap = t.service.historyMaxBytes;
    t.service.historyMaxBytes = 512 * 1024;
    try {
      const res = await t.app.request(`/api/sessions/${sid}/messages`, {
        headers: { [USER_HEADER]: "admin" },
      });
      expect(res.status).toBe(413);
      const body = (await res.json()) as { error: { code: string } };
      expect(body.error.code).toBe("history_too_large");

      const reader = eventReader(
        await t.app.request(`/api/sessions/${sid}/history`, {
          headers: { [USER_HEADER]: "admin" },
        }),
      );
      await reader.finished;
      const events = reader.named();
      const error = events.find((e) => e.event === "error");
      expect((JSON.parse(error!.data) as HistoryStreamError).code).toBe("history_too_large");

      // A windowed read is never refused: its page is bounded by the page cap.
      const tail = await t.app.request(`/api/sessions/${sid}/messages?tailLimit=20`, {
        headers: { [USER_HEADER]: "admin" },
      });
      expect(tail.status).toBe(200);
      expect(((await tail.json()) as MessagesResponse).page).toBeDefined();
      // The in-process read nobody serializes has no cap.
      expect((await t.service.readMessages(PROJECT, AGENT, sid)).length).toBeGreaterThan(0);
    } finally {
      t.service.historyMaxBytes = cap;
    }
  });
});

describe("a few subagents, one of them alone longer than a page", () => {
  const sid = uniqueSessionId();
  const small = uniqueSessionId();
  const long = uniqueSessionId();
  const other = uniqueSessionId();
  beforeAll(async () => {
    await writeChild(small, 1, 200, 7);
    // An hour of one subagent: 60 steps of 4 KB.
    await writeChild(long, 60, 4_000, 900);
    await writeChild(other, 1, 200, 11);
    await writeSpawningParent(sid, [small, long, other]);
  });

  it("expands the children that fit and keeps the long one a pointer", async () => {
    const [tail] = await pages(sid);
    expect(tail!.before).toBeUndefined();
    expect(pointers(tail!.messages)).toEqual([long]);
    const origins = new Set(tail!.messages.flatMap((m) => m.origin ?? []));
    expect(origins).toEqual(new Set([small, other]));
    expect(tail!.prior.subagentTokens).toBe(900);
  });

  it("reads the long child's own history in step pages, the same way", async () => {
    t.sessions.insert(sessionRow(long));
    const all = await pages(long);
    expect(all.length).toBeGreaterThan(6);
    expect(all[0]!.taskStartedAt).toBe(at(0));
    for (const page of all) expect(bytesOf(page.messages)).toBeLessThanOrEqual(PAGE);
    expect(all.reverse().flatMap((p) => p.messages)).toEqual(
      await t.service.readMessages(PROJECT, AGENT, long),
    );
  });
});
