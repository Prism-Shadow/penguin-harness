/**
 * Windowed history reads (TraceService.readMessagesPage + GET /messages paging params).
 *
 * Covers: tail/before window slicing mid-shard and across shard boundaries, cursor
 * round-trips, pairing-safe cut points (a window never separates a tool_call from its
 * output, a compaction span, or a steering group), subagent expansion happening only
 * for pointers inside the window, outline-turn counting (`earlierTurns`) staying in
 * step with the Web's buildOutline rule (its twin fixtures live in
 * web/test/outline-model.test.ts and stream-model.test.ts — keep the two sides
 * agreeing), prior stats (elapsed / subagent tokens / session tokens / context), the
 * shard-read discipline (an old-window request never reads the newest shard and vice
 * versa, once the per-shard prefix cache is primed), and the no-params full read
 * staying byte-identical with no `page` envelope.
 *
 * The byte budget (MESSAGES_PAGE_MAX_BYTES):
 * - Given a newest unit larger than the budget, the page holds its newest step — from the request
 *   that carries the oversized tool output on — with a cursor and the Task's start time; the page
 *   before holds the step with that output alone, and the one before it the rest.
 * - Given units that together pass the budget, they join newest-first until the next one
 *   would pass it, and the cut page equals a unit-count cut at the same place (cursor,
 *   prior stats, messages) — even when the whole history is within the unit count.
 * - Given units carrying screenshots, an image counts as its reference URL, not its bytes.
 *
 * Task records (task_begin / task_end):
 * - Given the same Tasks with and without the pair, the windows hold the same prompts and carry
 *   the same prior figures — a Task stopped before any request included, whose elapsed time must
 *   not stretch to the next Task's task_begin.
 */
import fs from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  abortEvent,
  assistantText,
  compactionBegin,
  compactionEnd,
  imageUrlMessage,
  requestBegin,
  requestEnd,
  approvalDecision,
  sessionMeta,
  sessionUpdate,
  subagentEvent,
  taskBegin,
  taskEnd,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "@prismshadow/penguin-core";
import {
  buildBackgroundTaskDoneMessage,
  buildHandoffMessage,
  buildModelSwitchMessage,
} from "@prismshadow/amsp/markers";
import type { AmspRecord, SessionMetaPayload, TokenCounts } from "@prismshadow/penguin-core";
import { decodeCursor, encodeCursor } from "../src/message-window.js";
import { MESSAGES_PAGE_MAX_BYTES } from "../src/trace-service.js";
import type { TraceService } from "../src/trace-service.js";
import { makeTempRoot, makeTraceHarness, writeTraceFile } from "./helpers.js";

const P = "project-w";
const A = "agent-w";
const S = "session-2026-07-20-10-00-00-aabb0001";
const CHILD = "session-2026-07-20-10-00-05-ccdd0002";

function at(ts: string, msg: AmspRecord): AmspRecord {
  return { ...msg, timestamp: ts };
}

function counts(total: number): TokenCounts {
  return { cache_read: 0, cache_write: 0, output: total, total };
}

function metaPayload(over: Partial<SessionMetaPayload> = {}): SessionMetaPayload {
  return {
    session_id: S,
    model_id: "m1",
    provider: "custom",
    model_context_window: 1000,
    system_prompt: "sp",
    agent_state: "/tmp/a",
    workspace: "/tmp/w",
    source: "user",
    ...over,
  };
}

/** One complete turn (prompt → request → reply → usage), 4 messages, spaced inside one minute `mm`. */
function turn(mm: number, n: number, sessionTotal: number): AmspRecord[] {
  const t = (s: string) => `2026-07-20T10:${String(mm).padStart(2, "0")}:${s}Z`;
  return [
    at(t("00.000"), userText(`q${n}`)),
    at(t("01.000"), requestBegin()),
    at(t("02.000"), assistantText(`a${n}`)),
    at(t("03.000"), requestEnd("completed")),
    at(t("03.500"), tokenUsage(counts(sessionTotal), counts(100 + n))),
  ];
}

/**
 * One Task whose tool output carries `outputChars` characters of text, or as many characters
 * of base64 in one PNG screenshot when `image` is set.
 */
function heavyTurn(mm: number, n: number, outputChars: number, image = false): AmspRecord[] {
  const t = (s: string) => `2026-07-20T10:${String(mm).padStart(2, "0")}:${s}Z`;
  const output = image
    ? toolCallOutput({
        output: "screenshot",
        toolCallId: `t${n}`,
        images: [`data:image/png;base64,${"A".repeat(outputChars)}`],
        status: "completed",
      })
    : toolCallOutput({ output: "x".repeat(outputChars), toolCallId: `t${n}`, status: "completed" });
  return [
    at(t("00.000"), userText(`q${n}`)),
    at(t("01.000"), requestBegin()),
    at(t("02.000"), toolCall({ name: "exec", arguments: "{}", toolCallId: `t${n}` })),
    at(t("03.000"), requestEnd("completed")),
    at(t("04.000"), output),
    at(t("05.000"), requestBegin()),
    at(t("06.000"), assistantText(`a${n}`)),
    at(t("07.000"), requestEnd("completed")),
    at(t("07.500"), tokenUsage(counts(1000 * n), counts(100 + n))),
  ];
}

const textOf = (m: AmspRecord): string | undefined => (m.payload as { text?: string }).text;
const userTexts = (ms: AmspRecord[]): string[] =>
  ms
    .filter(
      (m) =>
        m.type === "model_msg" &&
        (m.payload as { type?: string; role?: string }).type === "text" &&
        (m.payload as { role?: string }).role === "user",
    )
    .map((m) => textOf(m)!);

describe("messages windowed reads", () => {
  let root: string;
  let service: TraceService;
  let harness: ReturnType<typeof makeTraceHarness>;

  beforeEach(async () => {
    root = await makeTempRoot();
    harness = makeTraceHarness(root);
    service = harness.service;
  });
  afterEach(async () => {
    harness.close();
    await fs.rm(root, { recursive: true, force: true });
  });

  it("tail mid-shard: newest N units, before cursor round-trips to the previous window, beginning ends the chain", async () => {
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      ...turn(1, 2, 2000),
      ...turn(2, 3, 3000),
      ...turn(3, 4, 4000),
    ]);

    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 2 });
    expect(userTexts(tail.messages)).toEqual(["q3", "q4"]);
    expect(tail.messages.some((m) => m.type === "session_meta")).toBe(false);
    expect(tail.before).toBeDefined();
    expect(tail.prior.turns).toBe(2);
    // The cursor names the window's first unit: shard 1, ordinal of q3 (meta + 2×5 turns).
    expect(decodeCursor(tail.before!)).toEqual({ fileIndex: 1, ordinal: 11 });

    const mid = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 1,
    });
    expect(userTexts(mid.messages)).toEqual(["q2"]);
    expect(mid.prior.turns).toBe(1);
    expect(mid.before).toBeDefined();

    // The oldest window absorbs the preamble (session_meta) and carries no cursor.
    const first = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(mid.before!)!,
      limit: 5,
    });
    expect(userTexts(first.messages)).toEqual(["q1"]);
    expect(first.messages[0]!.type).toBe("session_meta");
    expect(first.before).toBeUndefined();
    expect(first.prior).toEqual({
      turns: 0,
      subagentTokens: 0,
      elapsedMs: 0,
      apiMs: 0,
      toolMs: 0,
      sessionTokens: 0,
      contextTokens: 0,
    });

    // Windows tile the transcript exactly: concatenated they equal the full read.
    const full = await service.readMessages(P, A, S);
    expect([...first.messages, ...mid.messages, ...tail.messages]).toEqual(full);
  });

  it("windows span shard boundaries; a mid-Task rotation stays glued to its Task's window", async () => {
    // Shard 1: turn 1, then turn 2 begins and rotates mid-Task (auto compaction with
    // carry-over): the continuation lives in shard 2 with no new user prompt.
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      at("2026-07-20T10:01:00.000Z", userText("q2")),
      at("2026-07-20T10:01:01.000Z", requestBegin()),
      at("2026-07-20T10:01:02.000Z", requestEnd("completed")),
      at("2026-07-20T10:01:02.100Z", tokenUsage(counts(2000), counts(900))),
      at(
        "2026-07-20T10:01:03.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 900, turns: 2 }),
      ),
      at("2026-07-20T10:01:04.000Z", requestBegin()),
      at("2026-07-20T10:01:05.000Z", assistantText("[summary]s[/summary]")),
      at("2026-07-20T10:01:06.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:01:07.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
      ),
    ]);
    await writeTraceFile(root, P, A, "2026-07-20", S, 2, [
      sessionMeta(metaPayload()),
      at("2026-07-20T10:01:08.000Z", userText("[context_summary]\ns\n[/context_summary]")),
      at("2026-07-20T10:01:09.000Z", requestBegin()),
      at("2026-07-20T10:01:10.000Z", assistantText("a2")),
      at("2026-07-20T10:01:11.000Z", requestEnd("completed")),
      at("2026-07-20T10:01:11.500Z", tokenUsage(counts(2500), counts(300))),
      ...turn(2, 3, 3000),
    ]);

    // Tail of 2 units = turn 2 (which spans BOTH shards, compaction included) + turn 3.
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 2 });
    expect(userTexts(tail.messages)[0]).toBe("q2");
    expect(userTexts(tail.messages)).toContain("q3");
    expect(
      tail.messages.some((m) => (m.payload as { type?: string }).type === "compaction_begin"),
    ).toBe(true);
    // The rotated shard's rewritten session_meta and summary injection ride along inside the window.
    expect(tail.messages.filter((m) => m.type === "session_meta")).toHaveLength(1);
    expect(decodeCursor(tail.before!)).toEqual({ fileIndex: 1, ordinal: 6 });
    expect(tail.prior.turns).toBe(1);

    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 10,
    });
    expect(userTexts(older.messages)).toEqual(["q1"]);
    expect(older.before).toBeUndefined();
    const full = await service.readMessages(P, A, S);
    expect([...older.messages, ...tail.messages]).toEqual(full);
  });

  it("a compaction the user quit out of keeps the conversation after it visible (issue #288)", async () => {
    // The process died mid-compaction, leaving compaction_begin with no end; core's resume
    // closes the span as `failed` before the session continues the shard. The scanner must
    // treat everything after the closure as ordinary conversation again — before the fix,
    // the unclosed begin kept `compactionActive` set for the rest of the shard and every
    // later prompt vanished from the window (no boundary, no unit, no messages).
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      at(
        "2026-07-20T10:01:00.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 900, turns: 1 }),
      ),
      at("2026-07-20T10:01:01.000Z", userText("COMPACT NOW")),
      at("2026-07-20T10:01:02.000Z", requestBegin()),
      // ...process died; the resume closed the span before writing anything else:
      at(
        "2026-07-20T10:01:30.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "retryable" }),
      ),
      ...turn(2, 2, 2000),
    ]);

    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    // The post-crash prompt is a unit of its own and stays visible.
    expect(userTexts(tail.messages)).toEqual(["q2"]);
    expect(tail.prior.turns).toBe(1);

    // The windows still tile the transcript exactly.
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 10,
    });
    const full = await service.readMessages(P, A, S);
    expect([...older.messages, ...tail.messages]).toEqual(full);
  });

  it("a mid-task compaction the user interrupted keeps its own turn's messages in the window", async () => {
    // The user hit stop during a mid-task compaction: the engine closes the pair and ends
    // the run with an abort, all inside the turn that q1 opened. The abort does not cut a
    // window of its own, and the interrupted compaction stays attached to its turn.
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      at(
        "2026-07-20T10:01:00.000Z",
        compactionBegin({ reason: "context", mode: "summarize", context: 900, turns: 1 }),
      ),
      at("2026-07-20T10:01:01.000Z", userText("COMPACT NOW")),
      at(
        "2026-07-20T10:01:02.000Z",
        compactionEnd({ reason: "context", mode: "summarize", status: "aborted" }),
      ),
      at("2026-07-20T10:01:03.000Z", abortEvent("compaction_interrupted")),
      ...turn(2, 2, 2000),
    ]);

    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(tail.messages)).toEqual(["q2"]);
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 10,
    });
    const full = await service.readMessages(P, A, S);
    expect([...older.messages, ...tail.messages]).toEqual(full);
  });

  it("cuts are pairing-safe: a tool_call and its output never split, steering images stay with their chip", async () => {
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      // Turn 2: tool call whose output lands after request_end, steering + image mid-run.
      at("2026-07-20T10:01:00.000Z", userText("q2")),
      at("2026-07-20T10:01:01.000Z", requestBegin()),
      at("2026-07-20T10:01:02.000Z", toolCall({ name: "exec", arguments: "{}", toolCallId: "t1" })),
      at("2026-07-20T10:01:03.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:01:04.000Z",
        toolCallOutput({ output: "out", toolCallId: "t1", status: "completed" }),
      ),
      at("2026-07-20T10:01:05.000Z", userText("[user_steering]\nfaster\n[/user_steering]")),
      at("2026-07-20T10:01:05.100Z", imageUrlMessage("data:image/png;base64,AAAA")),
      at("2026-07-20T10:01:06.000Z", requestBegin()),
      at("2026-07-20T10:01:07.000Z", assistantText("a2")),
      at("2026-07-20T10:01:08.000Z", requestEnd("completed")),
      at("2026-07-20T10:01:08.500Z", tokenUsage(counts(2000), counts(200))),
    ]);

    // limit 1 must take the WHOLE second turn: the cut lands at q2, never at the
    // steering text, its image, or between t1's call and output.
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(tail.messages)[0]).toBe("q2");
    const kinds = tail.messages.map((m) => (m.payload as { type?: string }).type);
    expect(kinds).toContain("tool_call");
    expect(kinds).toContain("tool_call_output");
    expect(kinds).toContain("image_url");
    // Steering opened no new unit: the previous window holds exactly turn 1.
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 10,
    });
    expect(userTexts(older.messages)).toEqual(["q1"]);
  });

  it("a steered background notice never cuts a window; an idle-launched notice cuts and counts a turn", async () => {
    // Twin of the trace-service and stream-model steered-notice cases: the four "what is one
    // turn" implementations must agree. The steered form (delivery: steering) stays inside
    // its unit; the unstamped form is a task's own input — a unit boundary AND an outline
    // entry (its question is the report body, so the entry is real).
    const steered = buildBackgroundTaskDoneMessage(
      {
        kind: "command",
        id: "proc-1",
        status: "completed",
        detail: "exit code 0",
        delivery: "steering",
      },
      "Background command finished",
    );
    const plain = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-2", status: "failed", detail: "exit code 1" },
      "Background command failed",
    );
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      // Turn 2: reply lands, then the steered notice continues the same Task with one more request.
      at("2026-07-20T10:01:00.000Z", userText("q2")),
      at("2026-07-20T10:01:01.000Z", requestBegin()),
      at("2026-07-20T10:01:02.000Z", assistantText("a2")),
      at("2026-07-20T10:01:03.000Z", requestEnd("completed")),
      at("2026-07-20T10:01:04.000Z", userText(steered, "harness")),
      at("2026-07-20T10:01:05.000Z", requestBegin()),
      at("2026-07-20T10:01:06.000Z", assistantText("noted the finish")),
      at("2026-07-20T10:01:07.000Z", requestEnd("completed")),
      at("2026-07-20T10:01:07.500Z", tokenUsage(counts(2000), counts(200))),
      // Turn 3: the idle-launched notice task.
      at("2026-07-20T10:02:00.000Z", userText(plain, "harness")),
      at("2026-07-20T10:02:01.000Z", requestBegin()),
      at("2026-07-20T10:02:02.000Z", assistantText("a3")),
      at("2026-07-20T10:02:03.000Z", requestEnd("completed")),
      at("2026-07-20T10:02:03.500Z", tokenUsage(counts(3000), counts(300))),
    ]);

    // The newest unit is the idle notice's own turn, with two entries (q1, q2) before it —
    // the steered notice opened neither a unit nor an entry.
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(tail.messages)[0]).toContain("proc-2");
    expect(tail.prior.turns).toBe(2);
    // The previous window is the WHOLE second turn: the cut lands at q2, never at the
    // steered notice.
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 1,
    });
    expect(userTexts(older.messages)[0]).toBe("q2");
    expect(userTexts(older.messages).some((t) => t.includes("proc-1"))).toBe(true);
    expect(older.prior.turns).toBe(1);
  });

  it("an UNSTAMPED notice in a tool-continuation gap neither cuts nor counts (pre-stamp traces)", async () => {
    // Legacy shape: no delivery stamp, but the notice sits between a turn's tool output and
    // the continuation request — in-task by position, mirroring the reducer and trace
    // analysis. The window must keep the whole turn together.
    const plain = buildBackgroundTaskDoneMessage(
      { kind: "command", id: "proc-9", status: "completed", detail: "exit code 0" },
      "Background command finished",
    );
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      at("2026-07-20T10:01:00.000Z", userText("q2")),
      at("2026-07-20T10:01:01.000Z", requestBegin()),
      at("2026-07-20T10:01:02.000Z", toolCall({ name: "exec", arguments: "{}", toolCallId: "t1" })),
      at("2026-07-20T10:01:03.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:01:04.000Z",
        toolCallOutput({ output: "launched", toolCallId: "t1", status: "completed" }),
      ),
      at("2026-07-20T10:01:05.000Z", userText(plain, "harness")),
      at("2026-07-20T10:01:06.000Z", requestBegin()),
      at("2026-07-20T10:01:07.000Z", assistantText("done")),
      at("2026-07-20T10:01:08.000Z", requestEnd("completed")),
      at("2026-07-20T10:01:08.500Z", tokenUsage(counts(2000), counts(200))),
    ]);
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    // The newest unit is the WHOLE second turn — the cut lands at q2, not at the notice —
    // and only q1 precedes it in the outline numbering.
    expect(userTexts(tail.messages)[0]).toBe("q2");
    expect(userTexts(tail.messages).some((t) => t.includes("proc-9"))).toBe(true);
    expect(tail.prior.turns).toBe(1);
  });

  it("a text+images send is one unit and one outline turn; banner and goal-round prompts cut but never count", async () => {
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      // Send 1: text + two images (one entry, one unit).
      at("2026-07-20T10:00:00.000Z", userText("look")),
      at("2026-07-20T10:00:00.100Z", imageUrlMessage("data:image/png;base64,AAAA")),
      at("2026-07-20T10:00:00.200Z", imageUrlMessage("data:image/png;base64,BBBB")),
      at("2026-07-20T10:00:01.000Z", requestBegin()),
      at("2026-07-20T10:00:02.000Z", assistantText("a1")),
      at("2026-07-20T10:00:03.000Z", requestEnd("completed")),
      at("2026-07-20T10:00:03.500Z", tokenUsage(counts(1000), counts(100))),
      // A handoff banner send: machine-only, no outline entry (buildOutline returns null body).
      at(
        "2026-07-20T10:01:00.000Z",
        userText(buildHandoffMessage({ agentId: "worker", workspace: "/tmp/w" })),
      ),
      at("2026-07-20T10:01:01.000Z", requestBegin()),
      at("2026-07-20T10:01:02.000Z", assistantText("a2")),
      at("2026-07-20T10:01:03.000Z", requestEnd("completed")),
      at("2026-07-20T10:01:03.500Z", tokenUsage(counts(2000), counts(200))),
      // A harness-injected input (a goal round's protocol): starts a Task but opens no outline entry.
      at("2026-07-20T10:02:00.000Z", userText("goal round 2 protocol", "harness")),
      at("2026-07-20T10:02:01.000Z", requestBegin()),
      at("2026-07-20T10:02:02.000Z", assistantText("a3")),
      at("2026-07-20T10:02:03.000Z", requestEnd("completed")),
      at("2026-07-20T10:02:03.500Z", tokenUsage(counts(3000), counts(300))),
      ...turn(3, 4, 4000),
    ]);

    // Four units in total (each send cuts), but only ONE outline entry precedes q4:
    // the text+images send counts once, the banner and the goal round count zero —
    // exactly buildOutline's rule, so q4 renders as global turn 2 with offset 1.
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(tail.messages)).toEqual(["q4"]);
    expect(tail.prior.turns).toBe(1);

    // Walk one more window back: the goal-round unit alone; still 1 entry before it.
    const goalWin = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 1,
    });
    expect(userTexts(goalWin.messages)[0]).toContain("goal round 2 protocol");
    expect(goalWin.prior.turns).toBe(1);

    const bannerWin = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(goalWin.before!)!,
      limit: 1,
    });
    expect(bannerWin.prior.turns).toBe(1); // only the image send precedes the banner
    const firstWin = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(bannerWin.before!)!,
      limit: 1,
    });
    expect(firstWin.prior.turns).toBe(0);
    expect(firstWin.before).toBeUndefined();
    // The text and its two images stayed one unit.
    expect(userTexts(firstWin.messages)).toEqual(["look"]);
    expect(
      firstWin.messages.filter((m) => (m.payload as { type?: string }).type === "image_url"),
    ).toHaveLength(2);
  });

  it("prior stats: finished-Task elapsed, session/context token readings", async () => {
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000), // request_begin 10:00:01 → request_end 10:00:03 = 2s... elapsed = lastReqEnd - firstMsg(q1 at 10:00:00) = 3s
      ...turn(1, 2, 2000),
      ...turn(2, 3, 3000),
    ]);
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    // Web semantics: a turn's elapsed = last request_end − its first message = 3s each.
    expect(tail.prior.elapsedMs).toBe(2 * 3000);
    expect(tail.prior.sessionTokens).toBe(2000); // last session.total before the window
    expect(tail.prior.contextTokens).toBe(102); // last request.total before the window (turn(…, 2) writes 100+2)
    expect(tail.prior.subagentTokens).toBe(0);
  });

  it("Task records change no window: the same Tasks page with the same prompts and prior figures with or without them", async () => {
    const PAIRED = "session-2026-07-20-10-00-00-aabb0009";
    const tasks: AmspRecord[][] = [
      turn(0, 1, 1000),
      // Stopped before any request: its elapsed time runs to its last record (1s), so the next
      // Task's task_begin, minutes later, must not stretch it.
      [
        at("2026-07-20T10:01:00.000Z", userText("q2")),
        at("2026-07-20T10:01:01.000Z", abortEvent()),
      ],
      turn(5, 3, 3000),
    ];
    const ends = [
      "2026-07-20T10:00:03.600Z",
      "2026-07-20T10:01:01.000Z",
      "2026-07-20T10:05:03.600Z",
    ];
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...tasks.flat(),
    ]);
    await writeTraceFile(root, P, A, "2026-07-20", PAIRED, 1, [
      sessionMeta(metaPayload({ session_id: PAIRED })),
      ...tasks.flatMap((task, i) => [
        at(task[0]!.timestamp, taskBegin()),
        ...task,
        at(ends[i]!, taskEnd()),
      ]),
    ]);

    for (const limit of [1, 2]) {
      const plain = await service.readMessagesPage(P, A, S, { kind: "tail", limit });
      const paired = await service.readMessagesPage(P, A, PAIRED, { kind: "tail", limit });
      expect(userTexts(paired.messages)).toEqual(userTexts(plain.messages));
      expect(paired.prior).toEqual(plain.prior);
    }
    const tail = await service.readMessagesPage(P, A, PAIRED, { kind: "tail", limit: 1 });
    expect(tail.prior.elapsedMs).toBe(3000 + 1000);
  });

  it("subagent pointers expand only inside the window; earlier children feed prior.subagentTokens without appearing", async () => {
    const child2 = "session-2026-07-20-10-02-00-eeff0003";
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      // Turn 1 spawns CHILD.
      at("2026-07-20T10:00:00.000Z", userText("q1")),
      at("2026-07-20T10:00:01.000Z", requestBegin()),
      at(
        "2026-07-20T10:00:02.000Z",
        toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "c1" }),
      ),
      at("2026-07-20T10:00:03.000Z", subagentEvent(CHILD)),
      at("2026-07-20T10:00:04.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:00:05.000Z",
        toolCallOutput({ output: "done", toolCallId: "c1", status: "completed" }),
      ),
      at("2026-07-20T10:00:06.000Z", tokenUsage(counts(1000), counts(100))),
      // Turn 2 spawns child2.
      at("2026-07-20T10:01:00.000Z", userText("q2")),
      at("2026-07-20T10:01:01.000Z", requestBegin()),
      at(
        "2026-07-20T10:01:02.000Z",
        toolCall({ name: "run_subagent", arguments: "{}", toolCallId: "c2" }),
      ),
      at("2026-07-20T10:01:03.000Z", subagentEvent(child2)),
      at("2026-07-20T10:01:04.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:01:05.000Z",
        toolCallOutput({ output: "done", toolCallId: "c2", status: "completed" }),
      ),
      at("2026-07-20T10:01:06.000Z", tokenUsage(counts(2000), counts(120))),
    ]);
    await writeTraceFile(root, P, A, "2026-07-20", CHILD, 1, [
      sessionMeta(metaPayload({ session_id: CHILD })),
      at("2026-07-20T10:00:03.500Z", assistantText("child says")),
      at("2026-07-20T10:00:03.800Z", tokenUsage(counts(400), counts(400))),
    ]);
    await writeTraceFile(root, P, A, "2026-07-20", child2, 1, [
      sessionMeta(metaPayload({ session_id: child2 })),
      at("2026-07-20T10:01:03.500Z", assistantText("child2 says")),
      at("2026-07-20T10:01:03.800Z", tokenUsage(counts(70), counts(70))),
    ]);

    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    // The window (turn 2) expands child2 in place, origin-tagged, pointer replaced.
    const origins = tail.messages.filter((m) => m.origin !== undefined);
    expect(origins.length).toBeGreaterThan(0);
    for (const m of origins) expect(m.origin).toEqual([child2]);
    expect(tail.messages.some((m) => (m.payload as { type?: string }).type === "subagent")).toBe(
      false,
    );
    // CHILD (turn 1) is NOT in the window — its usage rides prior.subagentTokens instead.
    expect(tail.messages.some((m) => textOf(m) === "child says")).toBe(false);
    expect(tail.prior.subagentTokens).toBe(400);

    // The older window then expands CHILD with the exact shape the full path produces.
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 10,
    });
    const full = await service.readMessages(P, A, S);
    expect([...older.messages, ...tail.messages]).toEqual(full);
  });

  it("shard-read discipline: after priming, old-window requests never read the newest shard and tail requests never read old shards", async () => {
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      ...turn(1, 2, 2000),
    ]);
    await writeTraceFile(root, P, A, "2026-07-21", S, 2, [
      sessionMeta(metaPayload()),
      ...turn(2, 3, 3000),
    ]);
    await writeTraceFile(root, P, A, "2026-07-21", S, 3, [
      sessionMeta(metaPayload()),
      ...turn(3, 4, 4000),
      ...turn(4, 5, 5000),
    ]);

    // Priming: the first windowed read backfills the per-shard prefix cache (reads old shards once).
    const primed = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(primed.messages)).toEqual(["q5"]);

    // A tail request now touches ONLY the newest shard.
    harness.shardReads.length = 0;
    await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(harness.shardReads).toHaveLength(1);
    expect(harness.shardReads[0]).toContain(`${S}_003.jsonl`);

    // An old-window request touches ONLY its own shard — never the newest one.
    harness.shardReads.length = 0;
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: { fileIndex: 2, ordinal: 1 },
      limit: 1,
    });
    expect(userTexts(older.messages)).toEqual(["q2"]);
    expect(harness.shardReads.every((p) => !p.includes(`${S}_003.jsonl`))).toBe(true);
    expect(harness.shardReads.some((p) => p.includes(`${S}_001.jsonl`))).toBe(true);
  });

  it("prior stats carry the elapsed breakdown, unioning parallel tools like trace-service does", async () => {
    // The window scanner mirrors stream-model so a windowed reload lands on the same header
    // figures as a full load. The breakdown has to be mirrored too: seeding a full elapsed time
    // beside components covering only the loaded window would under-report against their total.
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      at("2026-07-20T10:00:00.000Z", userText("q1")),
      at("2026-07-20T10:00:01.000Z", requestBegin()),
      at("2026-07-20T10:00:02.000Z", toolCall({ name: "exec", arguments: "{}", toolCallId: "t1" })),
      at("2026-07-20T10:00:02.000Z", toolCall({ name: "read", arguments: "{}", toolCallId: "t2" })),
      at("2026-07-20T10:00:03.000Z", approvalDecision("allow", "t1")),
      at("2026-07-20T10:00:04.000Z", approvalDecision("allow", "t2")),
      at("2026-07-20T10:00:05.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:00:09.000Z",
        toolCallOutput({ output: "a", toolCallId: "t1", status: "completed" }),
      ),
      at(
        "2026-07-20T10:00:11.000Z",
        toolCallOutput({ output: "b", toolCallId: "t2", status: "completed" }),
      ),
      at("2026-07-20T10:00:11.000Z", requestBegin()),
      at("2026-07-20T10:00:13.000Z", assistantText("a1")),
      at("2026-07-20T10:00:13.000Z", requestEnd("completed")),
      at("2026-07-20T10:00:13.500Z", tokenUsage(counts(1000), counts(100))),
      ...turn(1, 2, 2000),
    ]);

    // A tail window holding only the SECOND turn: the first turn's figures ride prior.
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(tail.messages)).toEqual(["q2"]);
    // API: 01→05 less the two approval waits (1s + 2s), plus 11→13.
    expect(tail.prior.apiMs).toBe(1_000 + 2_000);
    // Tools: the union of [03,09] and [04,11] — 8s of wall time, not 6s + 7s summed.
    expect(tail.prior.toolMs).toBe(8_000);
    expect(tail.prior.elapsedMs).toBe(13_000);
  });

  it("counts side-by-side tools of a Task once, also when the Task runs on into the next file", async () => {
    const t = (sec: number) => `2026-07-20T10:00:${String(sec).padStart(2, "0")}.000Z`;
    const call = (sec: number, id: string) =>
      at(t(sec), toolCall({ name: "exec", arguments: "{}", toolCallId: id }));
    const settled = (sec: number, id: string) =>
      at(t(sec), toolCallOutput({ output: "o", toolCallId: id, status: "completed" }));
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      at(t(0), userText("q1")),
      ...[call(2, "long"), call(3, "a"), settled(5, "a"), call(6, "b"), settled(8, "b")],
      settled(9, "long"),
    ]);
    await writeTraceFile(root, P, A, "2026-07-20", S, 2, [
      sessionMeta(metaPayload()),
      ...[call(12, "c"), settled(14, "c"), call(14, "d"), settled(15, "d")],
      ...turn(1, 2, 2000),
    ]);
    await writeTraceFile(root, P, A, "2026-07-20", S, 3, [
      sessionMeta(metaPayload()),
      ...turn(2, 3, 3000),
    ]);
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 2 });
    expect(userTexts(tail.messages)).toEqual(["q2", "q3"]);
    // [02,09] holds both short runs; [12,14] and [14,15] touch.
    expect(tail.prior.toolMs).toBe(7_000 + 3_000);
  });

  it("a page that starts inside a Task counts only the tools before it, at the first visit too", async () => {
    const t = (sec: number) => `2026-07-20T10:00:${String(sec).padStart(2, "0")}.000Z`;
    const step = (sec: number, id: string) => [
      at(t(sec), requestBegin()),
      at(t(sec), toolCall({ name: "exec", arguments: "{}", toolCallId: id })),
      at(t(sec), requestEnd("completed")),
      at(t(sec + 4), toolCallOutput({ output: "o", toolCallId: id, status: "completed" })),
    ];
    const files = [
      [at(t(0), userText("q1")), ...step(1, "a")],
      [...step(10, "b"), ...step(20, "c")],
      [at(t(30), assistantText("done"))],
    ];
    for (const [i, records] of files.entries()) {
      const file = [sessionMeta(metaPayload()), ...records];
      await writeTraceFile(root, P, A, "2026-07-20", S, i + 1, file);
    }
    // The page holds the newest step alone: it begins in the second file, behind two runs of 4 s.
    const page = () => service.readMessagesPage(P, A, S, { kind: "tail", limit: 1, budget: 1 });
    const first = await page();
    expect(decodeCursor(first.before!)).toEqual({ fileIndex: 2, ordinal: 5 });
    expect(first.prior.toolMs).toBe(8_000);
    expect((await page()).prior).toEqual(first.prior);
  });

  it("cursor edge cases: unknown shard yields an empty end-of-history page; empty sessions page cleanly", async () => {
    expect(await service.readMessagesPage(P, A, S, { kind: "tail", limit: 5 })).toEqual({
      messages: [],
      units: 0,
      prior: {
        turns: 0,
        subagentTokens: 0,
        elapsedMs: 0,
        apiMs: 0,
        toolMs: 0,
        sessionTokens: 0,
        contextTokens: 0,
      },
    });
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
    ]);
    const gone = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: { fileIndex: 9, ordinal: 4 },
      limit: 5,
    });
    expect(gone.messages).toEqual([]);
    expect(gone.before).toBeUndefined();
    // Round-trip of the cursor encoding itself.
    expect(decodeCursor(encodeCursor({ fileIndex: 12, ordinal: 345 }))).toEqual({
      fileIndex: 12,
      ordinal: 345,
    });
    expect(decodeCursor("12:")).toBeNull();
    expect(decodeCursor("a:b")).toBeNull();
  });

  it("tail covering the whole transcript returns everything with no cursor and equals the full read", async () => {
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      ...turn(1, 2, 2000),
    ]);
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 50 });
    expect(tail.before).toBeUndefined();
    expect(tail.prior.turns).toBe(0);
    expect(tail.messages).toEqual(await service.readMessages(P, A, S));
  });

  it("a newest unit over the byte budget is split at its steps, and each page before continues there", async () => {
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...turn(0, 1, 1000),
      ...turn(1, 2, 2000),
      ...heavyTurn(2, 3, MESSAGES_PAGE_MAX_BYTES + 1),
    ]);
    // The step after the oversized output: the answer, with when its Task began.
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 50 });
    expect(userTexts(tail.messages)).toEqual([]);
    expect(textOf(tail.messages.find((m) => m.type === "model_msg")!)).toBe("a3");
    expect(tail.taskStartedAt).toBe("2026-07-20T10:02:00.000Z");
    expect(tail.units).toBe(0);
    expect(tail.prior.turns).toBe(3);

    // The step that holds the output comes alone, over the budget: nothing splits it further.
    const heavy = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(tail.before!)!,
      limit: 50,
    });
    expect(userTexts(heavy.messages)).toEqual(["q3"]);
    expect(heavy.taskStartedAt).toBeUndefined();
    expect(heavy.units).toBe(1);
    expect(heavy.prior.turns).toBe(2);

    const rest = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(heavy.before!)!,
      limit: 50,
    });
    expect(userTexts(rest.messages)).toEqual(["q1", "q2"]);
    expect(rest.before).toBeUndefined();
    expect([...rest.messages, ...heavy.messages, ...tail.messages]).toEqual(
      await service.readMessages(P, A, S),
    );
  });

  it("units join newest-first until the next would pass the budget; the cut equals a unit-count cut there", async () => {
    const unitChars = Math.ceil(MESSAGES_PAGE_MAX_BYTES * 0.35);
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...heavyTurn(0, 1, unitChars),
      ...heavyTurn(1, 2, unitChars),
      ...heavyTurn(2, 3, unitChars),
    ]);
    // Three units are within the count but not the budget: two fit.
    const cut = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 50 });
    expect(userTexts(cut.messages)).toEqual(["q2", "q3"]);
    expect(cut).toEqual(await service.readMessagesPage(P, A, S, { kind: "tail", limit: 2 }));

    const first = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(cut.before!)!,
      limit: 50,
    });
    expect(userTexts(first.messages)).toEqual(["q1"]);
    expect(first.before).toBeUndefined();
    expect([...first.messages, ...cut.messages]).toEqual(await service.readMessages(P, A, S));
  });

  it("a screenshot costs its reference, not its bytes, against the budget", async () => {
    const imageChars = Math.ceil(MESSAGES_PAGE_MAX_BYTES * 0.4);
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload()),
      ...heavyTurn(0, 1, imageChars, true),
      ...heavyTurn(1, 2, imageChars, true),
      ...heavyTurn(2, 3, imageChars, true),
    ]);
    const tail = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 50 });
    expect(userTexts(tail.messages)).toEqual(["q1", "q2", "q3"]);
    expect(tail.before).toBeUndefined();
  });

  it("names the model of the context a window starts in: the session_meta heading that shard, which the window does not hold", async () => {
    // A Session that switched models: shard 1 on m1, closed by the switch's compaction; shard 2
    // on another provider's m2, opened with its summary and continued for two turns.
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload({ model_id: "m1" })),
      ...turn(0, 1, 1000),
      ...turn(1, 2, 2000),
      at(
        "2026-07-20T10:02:00.000Z",
        compactionBegin({ reason: "manual", mode: "summarize", context: 102, turns: 2 }),
      ),
      at("2026-07-20T10:02:01.000Z", requestBegin()),
      at("2026-07-20T10:02:02.000Z", assistantText("[summary]s[/summary]")),
      at("2026-07-20T10:02:03.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:02:04.000Z",
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      ),
    ]);
    await writeTraceFile(root, P, A, "2026-07-20", S, 2, [
      sessionMeta(metaPayload({ provider: "other", model_id: "m2" })),
      at("2026-07-20T10:02:05.000Z", userText("[context_summary]\ns\n[/context_summary]")),
      ...turn(3, 3, 3000),
      ...turn(4, 4, 4000),
    ]);
    const M1 = { provider: "custom", modelId: "m1" };
    const M2 = { provider: "other", modelId: "m2" };
    const metas = (ms: AmspRecord[]) => ms.filter((m) => m.type === "session_meta");

    // Partway into the context after the switch: no meta in the window, and it runs on m2.
    const last = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(last.messages)).toEqual(["q4"]);
    expect(metas(last.messages)).toEqual([]);
    expect(last.contextModel).toEqual(M2);

    // From that context's first prompt: still m2 — the records it opened with (its meta, the
    // summary) close the unit before, so they belong to the window before.
    const afterSwitch = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 2 });
    expect(userTexts(afterSwitch.messages)).toEqual(["q3", "q4"]);
    expect(metas(afterSwitch.messages)).toEqual([]);
    expect(afterSwitch.contextModel).toEqual(M2);

    // Partway into the context the switch closed: it starts on m1, and the m2 meta further
    // down is what tells the switch.
    const acrossSwitch = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 3 });
    expect(userTexts(acrossSwitch.messages)[0]).toBe("q2");
    expect(acrossSwitch.contextModel).toEqual(M1);
    expect(
      metas(acrossSwitch.messages).map((m) => (m.payload as SessionMetaPayload).model_id),
    ).toEqual(["m2"]);

    // The window before the switched context ends with that context's opening records.
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(afterSwitch.before!)!,
      limit: 1,
    });
    expect(userTexts(older.messages)[0]).toBe("q2");
    expect(older.contextModel).toEqual(M1);
    expect((older.messages.at(-2)!.payload as SessionMetaPayload).model_id).toBe("m2");

    // A window that reaches the beginning holds the first meta itself and names the same model.
    const whole = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 50 });
    expect(whole.before).toBeUndefined();
    expect(whole.contextModel).toEqual(M1);
    // Nothing is repeated to say so: the windows still tile the transcript exactly.
    const first = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(older.before!)!,
      limit: 5,
    });
    expect([...first.messages, ...older.messages, ...afterSwitch.messages]).toEqual(
      await service.readMessages(P, A, S),
    );
  });

  it("a window that starts behind a switch's pending session_update names the target, not the model its shard opened on", async () => {
    // Shard 1 on m1, closed by the switch's compaction, the target recorded behind it. The next
    // Task was stopped while its MCP servers connected, so its prompt landed in this shard too:
    // the next file never opened.
    await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload({ model_id: "m1" })),
      ...turn(0, 1, 1000),
      ...turn(1, 2, 2000),
      at(
        "2026-07-20T10:02:00.000Z",
        compactionBegin({ reason: "manual", mode: "summarize", context: 102, turns: 2 }),
      ),
      at("2026-07-20T10:02:01.000Z", requestBegin()),
      at("2026-07-20T10:02:02.000Z", assistantText("[summary]s[/summary]")),
      at("2026-07-20T10:02:03.000Z", requestEnd("completed")),
      at(
        "2026-07-20T10:02:04.000Z",
        compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      ),
      at("2026-07-20T10:02:05.000Z", sessionUpdate({ provider: "other", model_id: "m2" })),
      at("2026-07-20T10:03:00.000Z", taskBegin()),
      at("2026-07-20T10:03:00.100Z", userText("q3")),
      at("2026-07-20T10:03:01.000Z", abortEvent()),
      at("2026-07-20T10:03:01.100Z", taskEnd()),
    ]);

    const last = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 1 });
    expect(userTexts(last.messages)).toEqual(["q3"]);
    expect(last.contextModel).toEqual({ provider: "other", modelId: "m2" });

    // A window from before the switch starts on m1 and holds the record that tells it.
    const across = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 2 });
    expect(userTexts(across.messages)).toEqual(["q2", "q3"]);
    expect(across.contextModel).toEqual({ provider: "custom", modelId: "m1" });
    expect(
      across.messages.filter((m) => (m.payload as { type?: string }).type === "session_update"),
    ).toHaveLength(1);
  });

  it("a switch that handed over by Trace path opens no window of its own: like a summary, its handoff closes the window before", async () => {
    // Shard 1 on m1, its summary request failed; shard 2 on m2 opens with the handoff naming
    // this Session and shard 1, then two turns.
    const shard1 = await writeTraceFile(root, P, A, "2026-07-20", S, 1, [
      sessionMeta(metaPayload({ model_id: "m1" })),
      ...turn(0, 1, 1000),
      ...turn(1, 2, 2000),
      at(
        "2026-07-20T10:02:00.000Z",
        compactionBegin({ reason: "manual", mode: "summarize", context: 102, turns: 2 }),
      ),
      at(
        "2026-07-20T10:02:04.000Z",
        compactionEnd({ reason: "manual", mode: "summarize", status: "fatal" }),
      ),
    ]);
    const handoff = buildModelSwitchMessage({
      sessionId: S,
      tracePath: shard1,
      prevProvider: "custom",
      prevModelId: "m1",
    });
    await writeTraceFile(root, P, A, "2026-07-20", S, 2, [
      sessionMeta(metaPayload({ provider: "other", model_id: "m2" })),
      at("2026-07-20T10:02:05.000Z", userText(handoff)),
      ...turn(3, 3, 3000),
      ...turn(4, 4, 4000),
    ]);

    const afterSwitch = await service.readMessagesPage(P, A, S, { kind: "tail", limit: 2 });
    expect(userTexts(afterSwitch.messages)).toEqual(["q3", "q4"]);
    const older = await service.readMessagesPage(P, A, S, {
      kind: "before",
      cursor: decodeCursor(afterSwitch.before!)!,
      limit: 1,
    });
    expect(userTexts(older.messages)).toEqual(["q2", handoff]);
  });
});
