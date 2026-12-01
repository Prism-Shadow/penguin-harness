/**
 * Terminal outcome handling in `watchTask` (`penguin run`, `penguin session input -m`) and
 * atomic `steerIfBusy` delivery in `penguin session input -m`, driven through `cli()` against
 * the in-process fake server.
 *
 * - Given a Task whose main-session `request_end` ends `fatal`, when `penguin run` or
 *   `penguin session input -m` watches it, then it exits 1 and `--json` reports
 *   `status: "failed"` with `error: { code, message }` instead of `"completed"`.
 * - Given a Task whose retry ladder exhausts (`request_end` `retryable` with no `retry_in_ms`,
 *   with or without `error_message`), when `penguin run` watches it, then it exits 1 and
 *   `--json` reports `status: "failed"` with the classified code and message.
 * - Given a Task whose `request_end` fails (`retryable` with `retry_in_ms`, or a legacy status)
 *   and a following `request_begin` completes the turn, when `penguin run` watches it, then it
 *   exits 0 with `status: "completed"`.
 * - Given a compaction span whose internal summarization request fails and recovers via
 *   `compaction_end` (`completed` hand-off note), when `penguin run --json` watches it, then it
 *   exits 0 with `status: "completed"` and omits the internal summary draft from `text`.
 * - Given an unclosed `compaction_begin` (including an unclosed `partial_text` delta missing
 *   `stop`) followed by `compaction_end` or a new shard's `session_meta`, when `penguin run`
 *   watches it in both rendered and `--json` modes, then `StreamRenderer` and `watchTask` release
 *   the compaction state at the boundary and render/collect the new shard's reply or failure.
 * - Given a subagent (`origin` non-empty) emitting `request_end` (`fatal`) and `abort` while the
 *   main Session completes, when `penguin run --json` watches it, then the parent exits 0.
 * - Given terminal `compaction_end` (`fatal` / `aborted`), `request_end` (`aborted`), coded
 *   `max_turns` overriding an earlier failure, or uncoded legacy `abort.reason` records (provider
 *   failure prose vs `"aborted during ..."`), `watchTask` classifies failed vs aborted accurately.
 * - Given a main-session `task_begin` left open without `task_end` (infrastructure throw) or a
 *   planned retry (`retry_in_ms` set) cut off before retrying, `watchTask` marks the run failed.
 * - Given a `--goal` run, `goal_finished("aborted")` after a fatal error exits 1 with
 *   `status: "aborted"` plus `error`, missing `goal_finished` falls back to `status: "failed"`
 *   plus `error`, and `goal_finished("complete")` exits 0 without `error`.
 * - Given `resync_required` mid-compaction or after a terminal failure already reached `idle`,
 *   `watchTask` rehydrates from `GET /messages?live=run` without leaking summary text or
 *   misreporting a fatal turn as `completed`.
 * - Given `pendingFollowUps` with multiple queued items (`A` before `B`), busy-state recall, or
 *   an inline deferred model switch while `idle(queued=1)`, `waitForTaskStart` correlates by
 *   follow-up ID, answers compaction-only approvals when foregrounded, and withdraws only its own
 *   item on Ctrl-C without aborting the active predecessor.
 * - Given rebroadcast `idle` frames or intervening turns before `POST /tasks` (in both
 *   `run --session` and `session input -m`, including `steered: true` into a mid-compaction run),
 *   Ctrl-C before `POST`, `--json` / `--timeout` with pending approvals, bare-poll compaction
 *   summaries, legacy `409 compacting` / `not_running` fallbacks, replacement Session IDs,
 *   whitespace-only `-m`, and `600h` (>32-bit) timeouts, the CLI preserves each contract.
 * - Given concurrent follow-up enqueues (`A` and `B` after `B`'s pre-POST snapshot), a `409`
 *   `follow_up_started` when another client already recalled `B` while the predecessor is still
 *   running, or Ctrl-C before the SSE frame carrying `pendingFollowUps` arrives, `session input`
 *   recalls only `B`'s positively identified follow-up ID and never aborts the predecessor.
 * - Given neighboring Tasks (`A` before direct `B`, or `C` buffered behind steered `B`) or a
 *   mid-compaction steer whose SSE missed `compaction_begin` before `/messages?live=run`
 *   completed, `watchTask` isolates the watched turn and aligns snapshot and live cursors.
 * - Given an unclosed `task_begin` with `abort`, `resync_required` after `B` failed and `C`
 *   succeeded, multi-round stop-hook continuations with early `--goal` recovery, or
 *   `live.omitted > 0` evicting `task_begin`, `watchTask` preserves the watched run's verdict.
 * - Given a replacement Session transitioning `running -> idle` between `/stream` and `/messages`
 *   (or already `idle` in rendered mode), or a hanging post-delivery `/messages` read under
 *   `--timeout`, the CLI recovers the verdict/rendered reply and bounds post-delivery I/O.
 * - Given SIGINT during an in-flight direct `POST`, concurrent duplicate-text follow-ups (`"continue"`
 *   queued by two callers), a buffered predecessor `idle(queued=0)` before `postCursor`, or a
 *   `503` recall failure, `session input` dispatches `/abort` at most once, refuses ambiguous
 *   `DELETE`, and reports failed recalls truthfully instead of claiming `aborted`.
 * - Given a preceding empty-input `/retry` or buffered `resync_required`, pre-existing same-text
 *   history (`"continue"`), an unpersisted prompt after restart, a failed steered Task followed by
 *   successor `C`, or a steered Task starting after initial `idle` with delayed SSE `running`,
 *   `watchTask` and `waitForTaskStart` isolate the watched turn without hanging or misattributing.
 * - Given pre-steer assistant text before `userSteeringText`, undelivered `returnedSteering`,
 *   `tracePosition` + `live.omitted > 0` hydration, `goal` stop-hook outcomes vs stale `/goal`,
 *   stalled approval POSTs under `--timeout`, subagent `approval_decision`, and rendered resync /
 *   cut-off diagnostics, the CLI preserves exact JSON and human-readable output contracts.
 * - Given SIGINT during `POST /tasks` after our turn already buffered `idle` and successor `B`
 *   began, a fast queued follow-up completing before `postCursor`, an `approval_request` advancing
 *   `postCursor` past `task_state`, a later caller queueing duplicate `"continue"` after `postCursor`,
 *   forward run selection across resyncs, or repeated `"continue"` steering into the same Task, the
 *   CLI isolates our turn, avoids aborting `B`, and verifies our own follow-up/steer delivery.
 * - Given persistent `503` errors on resync `GET /messages?live=run`, `resync_required` during
 *   predecessor skipping, post-cursor persisted records during `live.omitted` hydration, rendered
 *   idle resync starting mid-compaction, parent + child approvals sharing `tool_call_id`, child
 *   approvals outliving parent `idle` in `chat`, failed approval POSTs, transport `AbortSignal`
 *   cancellation on `--timeout` / pre-POST Ctrl-C, folded `partial_text` continuation on resync,
 *   whitespace-padded `--goal` objectives, and `tailLimit=1` pre-POST bookmarks, every contract holds.
 * - Given reconnects before queued correlation, ambiguous duplicate follow-up launches, subscriber
 *   cursor gaps on recall, empty `tailLimit=1` pages (`page.before`), stale `returnedSteering` IDs,
 *   pre-POST steer transitions, third-party later steers, post-steer `GET` Ctrl-C, shard rotations
 *   (`tracePosition.fileIndex`), pre-`running` resync `503`s, non-mutating `hasBufferedIdle`,
 *   direct-start pending child approvals, child `partial_text` resyncs, and SHA-256 record digests,
 *   each edge case preserves exact CLI semantics.
 * - Given interrupted post-submit cursor reads with duplicate follow-ups, Ctrl-C during resync
 *   recovery after `idle` + successor `running`, predecessor rebroadcast `running` frames before
 *   direct prompt echo, observed-anchor resyncs when a successor repeats the same prompt, live
 *   resync input flag restoration, tail-paged slices starting after `task_begin`, failed pre-submit
 *   history reads, idle replacement-session `GET /messages` failures, withdrawn pre-existing
 *   pending steers, stalled task/recall/approval HTTP requests, and compaction-decided approvals,
 *   every invariant holds.
 */
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abortEvent,
  approvalDecision,
  assistantText,
  compactionBegin,
  compactionEnd,
  hookEvent,
  partialText,
  requestBegin,
  requestEnd,
  sessionMeta,
  taskBegin,
  taskEnd,
  toolCall,
  userSteeringText,
  userText,
  withOrigin,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import { promptApproval } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";
import { FakeServer } from "./fake-server.js";

function streamedText(text: string): AmspRecord[] {
  return [
    partialText("start"),
    partialText("delta", text),
    partialText("stop"),
    assistantText(text),
  ];
}

function meta(sessionId: string): AmspRecord {
  return sessionMeta({
    session_id: sessionId,
    provider: "prov-default",
    model_id: "model-default",
    model_context_window: 128_000,
    system_prompt: "sys",
    agent_state: "/tmp/agent_state",
    workspace: "/ws",
    source: "cli",
  });
}

function uncodedLegacyAbort(reason: string): AmspRecord {
  const rec = abortEvent("user_abort", reason);
  delete (rec.payload as { error_code?: string }).error_code;
  (rec.payload as { reason?: string }).reason = reason;
  return rec;
}

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];
let outSpy: { mockRestore(): void };
let errSpy: { mockRestore(): void };

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  stderr = [];
  outSpy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  errSpy = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});

afterEach(() => {
  vi.useRealTimers();
  outSpy.mockRestore();
  errSpy.mockRestore();
  uninstall();
});

const out = () => stdout.join("");
const err = () => stderr.join("");

describe("watchTask terminal errors, aborts, and resyncs", () => {
  it("marks fatal request_end outside compaction as failed (exit 1) in both run and session input", async () => {
    server.onTask = () => [
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 invalid x-api-key" }),
    ];

    const runCode = await cli(["run", "-m", "hello", "--json"]);
    expect(runCode).toBe(1);
    const runJson = JSON.parse(out()) as {
      sessionId: string;
      status: string;
      text: string;
      error?: { code: string; message: string };
    };
    expect(runJson.status).toBe("failed");
    expect(runJson.text).toBe("");
    expect(runJson.error).toEqual({ code: "auth", message: "401 invalid x-api-key" });

    stdout.length = 0;
    const idle = server.addSession({ sessionId: "session-2026-08-25-10-00-00-fa7a1001" });
    const inputCode = await cli(["session", "input", idle.sessionId, "-m", "follow up", "--json"]);
    expect(inputCode).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: idle.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "401 invalid x-api-key" },
    });

    // Rendered (non-JSON) mode also exits 1 and prints the fatal request error.
    stdout.length = 0;
    expect(await cli(["run", "-m", "hello"])).toBe(1);
    expect(out()).toContain("401 invalid x-api-key");
  });

  it("marks exhausted retryable request_end (no retry_in_ms) as failed, with provider detail or fallback", async () => {
    server.onTask = () => [
      requestBegin(),
      requestEnd("retryable", {
        attempt: 1,
        retryInMs: 1000,
        errorCode: "rate_limited",
        errorMessage: "429 burst limit",
      }),
      requestBegin(),
      requestEnd("retryable", {
        attempt: 2,
        errorCode: "rate_limited",
        errorMessage: "429 quota exhausted",
      }),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "rate_limited", message: "429 quota exhausted" },
    });

    // Idle timeout carries error_code without error_message: fallback message names attempts + code.
    stdout.length = 0;
    server.onTask = () => [
      requestBegin(),
      requestEnd("retryable", { attempt: 3, errorCode: "timeout" }),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "timeout", message: "LLM request failed after 3 attempts (timeout)." },
    });
  });

  it("does not fail when a retryable or legacy failed request_end is followed by a successful retry", async () => {
    server.onTask = () => [
      requestBegin(),
      requestEnd("retryable", { attempt: 1, retryInMs: 500, errorCode: "network" }),
      requestBegin(),
      requestEnd("failed" as Parameters<typeof requestEnd>[0], {
        attempt: 2,
        errorMessage: "transient",
      }),
      requestBegin(),
      ...streamedText("recovered answer"),
      requestEnd("completed", { attempt: 3 }),
    ];

    expect(await cli(["run", "-m", "q", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      status: "completed",
      text: "recovered answer",
    });
  });

  it("does not fail or leak summary text when an in-compaction summarization request fails and recovers via completed hand-off", async () => {
    server.onTask = (session) => [
      requestBegin(),
      requestEnd("retryable", {
        attempt: 1,
        retryInMs: 0,
        errorCode: "rejected",
        errorMessage: "400 context window exceeded",
      }),
      compactionBegin({ reason: "context", mode: "summarize", context: 120_000, turns: 4 }),
      requestBegin(),
      assistantText("[summary]internal draft that must stay hidden[/summary]"),
      requestEnd("fatal", {
        attempt: 1,
        errorCode: "rejected",
        errorMessage: "400 summarization too long",
      }),
      requestBegin(),
      requestEnd("retryable", {
        attempt: 2,
        errorCode: "timeout",
      }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "completed",
        attempt: 2,
        errorCode: "rejected",
        errorMessage: "400 summarization too long",
      }),
      meta(session.sessionId),
      requestBegin(),
      ...streamedText("continued on fresh context"),
      requestEnd("completed"),
    ];

    expect(await cli(["run", "-m", "finish work", "--json"])).toBe(0);
    const parsed = JSON.parse(out()) as {
      status: string;
      text: string;
      error?: unknown;
    };
    expect(parsed.status).toBe("completed");
    expect(parsed.text).toBe("continued on fresh context");
    expect(parsed.error).toBeUndefined();
  });

  it("resets compaction state across session_meta in both rendered (missing partial_text.stop) and --json modes", async () => {
    // Rendered mode: summary partial_text lost its `stop` before session_meta opened the new shard.
    // StreamRenderer must release the old `llm` holder so the new shard's reply renders intact.
    server.onTask = (session) => [
      compactionBegin({ reason: "context", mode: "summarize", context: 100_000, turns: 3 }),
      partialText("start"),
      partialText("delta", "[summary]hidden draft"),
      meta(session.sessionId),
      requestBegin(),
      ...streamedText("visible after shard boundary"),
      requestEnd("completed"),
    ];
    expect(await cli(["run", "-m", "q"])).toBe(0);
    expect(out()).toContain("visible after shard boundary");
    expect(out()).not.toContain("hidden draft");

    // JSON mode: next shard completes.
    stdout.length = 0;
    expect(await cli(["run", "-m", "q", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      status: "completed",
      text: "visible after shard boundary",
    });

    // Next shard fails fatally: failure after session_meta is not masked by the unclosed span.
    stdout.length = 0;
    server.onTask = (session) => [
      compactionBegin({ reason: "context", mode: "summarize", context: 100_000, turns: 3 }),
      meta(session.sessionId),
      requestBegin(),
      requestEnd("fatal", { errorCode: "denied", errorMessage: "403 model access denied" }),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "denied", message: "403 model access denied" },
    });
  });

  it("ignores subagent-origin fatal request_end and abort when the main Session completes", async () => {
    const childOrigin = "session-2026-08-25-10-00-00-c411d001";
    server.onTask = () => [
      withOrigin(
        compactionBegin({ reason: "turns", mode: "summarize", context: 1000, turns: 2 }),
        childOrigin,
      ),
      withOrigin(requestBegin(), childOrigin),
      withOrigin(
        requestEnd("fatal", { errorCode: "auth", errorMessage: "child key missing" }),
        childOrigin,
      ),
      withOrigin(abortEvent("user_abort"), childOrigin),
      requestBegin(),
      ...streamedText("parent handled child failure"),
      requestEnd("completed"),
    ];

    expect(await cli(["run", "-m", "delegate", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      status: "completed",
      text: "parent handled child failure",
    });
  });

  it("handles compaction_end, request_end, max_turns, and legacy uncoded abort.reason precedence", async () => {
    // 1. compaction_end fatal -> failed
    server.onTask = () => [
      compactionBegin({ reason: "context", mode: "summarize", context: 90_000, turns: 5 }),
      compactionEnd({
        reason: "context",
        mode: "summarize",
        status: "fatal",
        errorMessage: "next context model unavailable",
      }),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "compaction_failed", message: "next context model unavailable" },
    });

    // 2. compaction_end fatal followed by coded max_turns abort -> aborted (max_turns wins)
    stdout.length = 0;
    server.onTask = () => [
      compactionBegin({ reason: "turns", mode: "summarize", context: 90_000, turns: 5 }),
      compactionEnd({
        reason: "turns",
        mode: "summarize",
        status: "fatal",
        errorMessage: "summary failed before turn cap",
      }),
      abortEvent("max_turns", "turn limit reached"),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    const maxTurnsJson = JSON.parse(out()) as { status: string; error?: unknown };
    expect(maxTurnsJson.status).toBe("aborted");
    expect(maxTurnsJson.error).toBeUndefined();

    // 3. request_end(fatal, auth) followed by legacy provider-error abort.reason -> stays failed/auth
    stdout.length = 0;
    server.onTask = () => [
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth" }),
      uncodedLegacyAbort("llm request error: 401 Missing Authentication header"),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "auth", message: "llm request error: 401 Missing Authentication header" },
    });

    // 4. request_end(timeout) followed by legacy user-interrupt abort.reason -> aborted
    stdout.length = 0;
    server.onTask = () => [
      requestBegin(),
      requestEnd("timeout" as Parameters<typeof requestEnd>[0], { attempt: 1 }),
      uncodedLegacyAbort("aborted during reconnect backoff"),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    const legacyInterrupted = JSON.parse(out()) as { status: string; error?: unknown };
    expect(legacyInterrupted.status).toBe("aborted");
    expect(legacyInterrupted.error).toBeUndefined();

    // 5. compaction_end(aborted) and request_end(aborted) -> aborted
    stdout.length = 0;
    server.onTask = () => [
      compactionBegin({ reason: "context", mode: "summarize", context: 90_000, turns: 5 }),
      compactionEnd({ reason: "context", mode: "summarize", status: "aborted" }),
    ];
    expect(await cli(["run", "-m", "q", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({ status: "aborted" });

    stdout.length = 0;
    server.onTask = () => [requestBegin(), requestEnd("aborted")];
    const s = server.addSession({ sessionId: "session-2026-08-25-10-00-00-ab047001" });
    expect(await cli(["session", "input", s.sessionId, "-m", "stop me", "--json"])).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: s.sessionId,
      status: "aborted",
      text: "",
    });
  });

  it("marks unclosed main-session task_begin or cut-off retry_in_ms runs as failed instead of completed", async () => {
    // Infrastructure/hook exception leaves task_begin open without task_end.
    server.onTask = () => [taskBegin()];
    expect(await cli(["run", "-m", "boom", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "internal", message: "Task ended unexpectedly before completion." },
    });

    // Planned retry (retry_in_ms set) whose run died before request_begin or abort arrived.
    stdout.length = 0;
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("retryable", {
        attempt: 1,
        retryInMs: 2000,
        errorCode: "network",
        errorMessage: "socket hang up",
      }),
    ];
    expect(await cli(["run", "-m", "cutoff", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "network", message: "socket hang up" },
    });
  });

  it("preserves goal_finished outcomes on --goal while attaching terminal error on non-complete runs", async () => {
    // Real server path: fatal error followed by goal_finished(outcome: "aborted").
    server.hangTasks = true;
    server.onTask = () => [];
    const fatalGoal = cli(["run", "-m", "ship feature", "--goal", "100k", "--json"]);
    await vi.waitFor(() => expect(server.sessions.size).toBe(1), { interval: 5 });
    const goalSession = [...server.sessions.values()][0]!;
    await vi.waitFor(() => expect(goalSession.tasks).toHaveLength(1), { interval: 5 });
    server.emit(goalSession.sessionId, requestBegin());
    server.emit(
      goalSession.sessionId,
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 bad token" }),
    );
    server.emitServerEvent(goalSession.sessionId, {
      type: "goal_finished",
      sessionId: goalSession.sessionId,
      outcome: "aborted",
      rounds: 1,
      used: 500,
    });
    goalSession.status = "idle";
    server.emitServerEvent(goalSession.sessionId, { type: "task_state", state: "idle" });
    expect(await fatalGoal).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: goalSession.sessionId,
      status: "aborted",
      text: "",
      error: { code: "auth", message: "401 bad token" },
    });

    // Fallback when goal_finished is absent: status is "failed" with error.
    stdout.length = 0;
    server.hangTasks = false;
    server.onTask = () => [
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 bad token" }),
    ];
    expect(await cli(["run", "-m", "ship feature", "--goal", "100k", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "auth", message: "401 bad token" },
    });

    // Completed goal omits error and exits 0.
    stdout.length = 0;
    server.hangTasks = true;
    server.onTask = () => [];
    const okGoal = cli(["run", "-m", "finish goal", "--goal", "100k", "--json"]);
    await vi.waitFor(() => expect(server.sessions.size).toBe(3), { interval: 5 });
    const okSession = [...server.sessions.values()][2]!;
    await vi.waitFor(() => expect(okSession.tasks).toHaveLength(1), { interval: 5 });
    for (const msg of streamedText("goal done")) server.emit(okSession.sessionId, msg);
    server.emitServerEvent(okSession.sessionId, {
      type: "goal_finished",
      sessionId: okSession.sessionId,
      outcome: "complete",
      rounds: 2,
      used: 1200,
    });
    okSession.status = "idle";
    server.emitServerEvent(okSession.sessionId, { type: "task_state", state: "idle" });
    expect(await okGoal).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: okSession.sessionId,
      status: "complete",
      text: "goal done",
    });
  });

  it("rehydrates from GET /messages?live=run on resync_required mid-compaction and after terminal failure", async () => {
    // 1. Mid-compaction resync: live.records carries open compaction_begin, so subsequent summary text stays hidden.
    server.hangTasks = true;
    server.onTask = () => [];
    const midCompact = cli(["run", "-m", "long run", "--json"]);
    await vi.waitFor(() => expect(server.sessions.size).toBe(1), { interval: 5 });
    const s1 = [...server.sessions.values()][0]!;
    await vi.waitFor(() => expect(s1.tasks).toHaveLength(1), { interval: 5 });

    server.liveRun = [
      taskBegin(),
      userText("long run"),
      compactionBegin({ reason: "context", mode: "summarize", context: 100_000, turns: 2 }),
    ];
    server.beforeHistoryRead = () => {
      server.beforeHistoryRead = null;
      queueMicrotask(() => {
        server.emit(s1.sessionId, assistantText("[summary]must not leak after resync[/summary]"));
        server.emit(
          s1.sessionId,
          compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        );
        for (const msg of streamedText("clean post-resync answer")) server.emit(s1.sessionId, msg);
        server.emit(s1.sessionId, requestEnd("completed"));
        server.emit(s1.sessionId, taskEnd());
        s1.status = "idle";
        server.emitServerEvent(s1.sessionId, { type: "task_state", state: "idle" });
      });
    };
    server.emitServerEvent(s1.sessionId, { type: "resync_required" });
    server.emitServerEvent(s1.sessionId, { type: "task_state", state: "running" });

    expect(await midCompact).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: s1.sessionId,
      status: "completed",
      text: "clean post-resync answer",
    });

    // 2. Terminal failure inside the evicted replay gap (already idle when resynced).
    stdout.length = 0;
    server.liveRun = [];
    const s2 = server.addSession({ sessionId: "session-2026-08-25-10-00-00-4e51c002" });
    const gapFail = cli(["session", "input", s2.sessionId, "-m", "check gap", "--json"]);
    await vi.waitFor(() => expect(s2.tasks).toHaveLength(1), { interval: 5 });

    s2.status = "idle";
    server.history = [
      taskBegin(),
      userText("check gap"),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "401 expired during gap" }),
      taskEnd(),
    ];
    server.emitServerEvent(s2.sessionId, { type: "resync_required" });
    server.emitServerEvent(s2.sessionId, { type: "task_state", state: "idle" });

    expect(await gapFail).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: s2.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "401 expired during gap" },
    });
  });
});

describe("atomic penguin session input -m delivery, queue correlation, and safety", () => {
  it("delivers cleanly via steerIfBusy when a Session is compacting (--timeout 0 and waiting)", async () => {
    const compacting = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c039ac01",
      status: "compacting",
    });

    expect(
      await cli([
        "session",
        "input",
        compacting.sessionId,
        "-m",
        "queued zero",
        "--timeout",
        "0",
        "--json",
      ]),
    ).toBe(0);
    expect(compacting.followUps).toHaveLength(1);
    expect(compacting.steers).toHaveLength(0);
    expect(server.requests.some((r) => r.path.endsWith("/steer"))).toBe(false);
    expect(JSON.parse(out())).toEqual({ sessionId: compacting.sessionId, status: "running" });

    stdout.length = 0;
    const waiting = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c039ac02",
      status: "compacting",
    });
    const pending = cli([
      "session",
      "input",
      waiting.sessionId,
      "-m",
      "run after compact",
      "--json",
    ]);
    await vi.waitFor(() => expect(waiting.followUps).toHaveLength(1), { interval: 5 });

    server.emit(
      waiting.sessionId,
      compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
    );
    server.emitServerEvent(waiting.sessionId, { type: "task_state", state: "idle", queued: 1 });
    server.emitServerEvent(waiting.sessionId, {
      type: "task_state",
      state: "compacting",
      queued: 1,
    });
    server.emitServerEvent(waiting.sessionId, { type: "task_state", state: "idle", queued: 1 });
    waiting.status = "running";
    server.emitServerEvent(waiting.sessionId, { type: "task_state", state: "running", queued: 0 });
    for (const msg of streamedText("answer after compaction")) server.emit(waiting.sessionId, msg);
    server.emit(waiting.sessionId, requestEnd("completed"));
    waiting.status = "idle";
    server.emitServerEvent(waiting.sessionId, { type: "task_state", state: "idle", queued: 0 });

    expect(await pending).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: waiting.sessionId,
      status: "completed",
      text: "answer after compaction",
    });
  });

  it("correlates multiple queued follow-ups by ID (A before B), handles busy recall, and supports idle queuedModel switches", async () => {
    // 1. Follow-up A is already queued when B is submitted: B ignores A's run and returns B's reply.
    server.steerMode = "reject";
    const multi = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-f0110b01",
      status: "running",
    });
    const baseFetch = globalThis.fetch;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        (init?.method ?? "GET") === "GET" &&
        url.endsWith(`/api/sessions/${multi.sessionId}/stream`)
      ) {
        const res = await baseFetch(input, init);
        // Initial snapshot already carries queued item A.
        server.emitServerEvent(multi.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "fu-a", text: "first queued" }],
        });
        return res;
      }
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${multi.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(multi.sessionId, {
          type: "task_state",
          state: "running",
          queued: 2,
          pendingFollowUps: [
            { id: "fu-a", text: "first queued" },
            { id: "fu-b", text: "second queued" },
          ],
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const runB = cli(["session", "input", multi.sessionId, "-m", "second queued", "--json"]);
    await vi.waitFor(() => expect(multi.followUps).toHaveLength(1), { interval: 5 });

    // Predecessor ends -> A starts (B still in pendingFollowUps!) -> A emits text -> A ends -> B starts!
    server.emitServerEvent(multi.sessionId, {
      type: "task_state",
      state: "idle",
      queued: 2,
      pendingFollowUps: [
        { id: "fu-a", text: "first queued" },
        { id: "fu-b", text: "second queued" },
      ],
    });
    server.emitServerEvent(multi.sessionId, {
      type: "task_state",
      state: "running",
      queued: 1,
      pendingFollowUps: [{ id: "fu-b", text: "second queued" }],
    });
    server.emit(multi.sessionId, assistantText("A's answer — must NOT be reported for B"));
    server.emitServerEvent(multi.sessionId, {
      type: "task_state",
      state: "idle",
      queued: 1,
      pendingFollowUps: [{ id: "fu-b", text: "second queued" }],
    });
    server.emitServerEvent(multi.sessionId, {
      type: "task_state",
      state: "running",
      queued: 0,
    });
    server.emit(multi.sessionId, assistantText("B's own answer"));
    server.emit(multi.sessionId, requestEnd("completed"));
    multi.status = "idle";
    server.emitServerEvent(multi.sessionId, { type: "task_state", state: "idle", queued: 0 });

    expect(await runB).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: multi.sessionId,
      status: "completed",
      text: "B's own answer",
    });

    // 2. Recalling B while predecessor is STILL busy (and A remains in queue) settles immediately as aborted.
    stdout.length = 0;
    const busyRecall = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-f0110b02",
      status: "compacting",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${busyRecall.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(busyRecall.sessionId, {
          type: "task_state",
          state: "compacting",
          queued: 2,
          pendingFollowUps: [
            { id: "fu-a", text: "keep" },
            { id: "fu-b", text: "recall me" },
          ],
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const recalledBusy = cli([
      "session",
      "input",
      busyRecall.sessionId,
      "-m",
      "recall me",
      "--json",
    ]);
    await vi.waitFor(() => expect(busyRecall.followUps).toHaveLength(1), { interval: 5 });
    // Server recalls fu-b while still compacting with fu-a remaining.
    server.emitServerEvent(busyRecall.sessionId, {
      type: "task_state",
      state: "compacting",
      queued: 1,
      pendingFollowUps: [{ id: "fu-a", text: "keep" }],
    });
    expect(await recalledBusy).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: busyRecall.sessionId,
      status: "aborted",
      text: "",
    });

    // 3. Idle Session with pending `queuedModel` switch: idle(queued=1) -> idle(queued=1) -> running(queued=0) -> idle(queued=0).
    stdout.length = 0;
    const idleQueued = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-f0110b03",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${idleQueued.sessionId}/tasks`)) {
        idleQueued.followUps.push({ text: "after inline switch" });
        server.emitServerEvent(idleQueued.sessionId, {
          type: "task_state",
          state: "idle",
          queued: 1,
          pendingFollowUps: [{ id: "fu-switch", text: "after inline switch" }],
        });
        return new Response(JSON.stringify({ sessionId: idleQueued.sessionId, queued: true }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const inlineSwitchRun = cli([
      "session",
      "input",
      idleQueued.sessionId,
      "-m",
      "after inline switch",
      "--json",
    ]);
    await vi.waitFor(() => expect(idleQueued.followUps).toHaveLength(1), { interval: 5 });
    server.emitServerEvent(idleQueued.sessionId, {
      type: "task_state",
      state: "idle",
      queued: 1,
      pendingFollowUps: [{ id: "fu-switch", text: "after inline switch" }],
    });
    idleQueued.status = "running";
    server.emitServerEvent(idleQueued.sessionId, {
      type: "task_state",
      state: "running",
      queued: 0,
    });
    server.emit(idleQueued.sessionId, assistantText("switched model reply"));
    server.emit(idleQueued.sessionId, requestEnd("completed"));
    idleQueued.status = "idle";
    server.emitServerEvent(idleQueued.sessionId, { type: "task_state", state: "idle", queued: 0 });

    expect(await inlineSwitchRun).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: idleQueued.sessionId,
      status: "completed",
      text: "switched model reply",
    });
  });

  it("ignores rebroadcast idle frames and intervening turns before POST in both run --session and session input (including steered mid-compaction)", async () => {
    const baseFetch = globalThis.fetch;

    // 1. `run --session`: another turn runs between subscription and POST, plus rebroadcast idle.
    const reused = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-4ace0001",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${reused.sessionId}/tasks`)) {
        // Intervening turn + rebroadcast idle before our Task launches.
        server.emitServerEvent(reused.sessionId, { type: "task_state", state: "running" });
        server.emit(reused.sessionId, userText("other caller"));
        server.emit(reused.sessionId, assistantText("wrong turn output"));
        server.emitServerEvent(reused.sessionId, { type: "task_state", state: "idle" });
        server.emitServerEvent(reused.sessionId, { type: "task_state", state: "idle" });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;
    server.onTask = () => [
      userText("my run"),
      requestBegin(),
      ...streamedText("right run output"),
      requestEnd("completed"),
    ];

    expect(await cli(["run", "--session", reused.sessionId, "-m", "my run", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: reused.sessionId,
      status: "completed",
      text: "right run output",
    });

    // 2. `session input -m` steering into a newer turn that is already mid-compaction:
    // stale earlier `idle` and internal compaction summary are both suppressed.
    stdout.length = 0;
    server.steerMode = "accept";
    const steered = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-4ace0002",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${steered.sessionId}/tasks`)) {
        // Turn 1 ends, Turn 2 starts and enters compaction, then accepts our steer.
        server.emit(steered.sessionId, assistantText("stale turn 1"));
        server.emitServerEvent(steered.sessionId, { type: "task_state", state: "idle" });
        server.emitServerEvent(steered.sessionId, { type: "task_state", state: "running" });
        server.emit(steered.sessionId, taskBegin());
        server.emit(
          steered.sessionId,
          compactionBegin({ reason: "context", mode: "summarize", context: 80_000, turns: 2 }),
        );
        const res = await baseFetch(input, init);
        server.emitServerEvent(steered.sessionId, { type: "task_state", state: "running" });
        queueMicrotask(() => {
          server.emit(
            steered.sessionId,
            assistantText("[summary]internal steered summary[/summary]"),
          );
          server.emit(
            steered.sessionId,
            compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
          );
          for (const msg of streamedText("steered turn 2 answer"))
            server.emit(steered.sessionId, msg);
          server.emit(steered.sessionId, requestEnd("completed"));
          server.emit(steered.sessionId, taskEnd());
          steered.status = "idle";
          server.emitServerEvent(steered.sessionId, { type: "task_state", state: "idle" });
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", steered.sessionId, "-m", "steer into 2", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: steered.sessionId,
      status: "completed",
      text: "steered turn 2 answer",
    });
  });

  it("Ctrl-C before POST never aborts an existing Session, and Ctrl-C while queued recalls only our follow-up", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Ctrl-C during waitReady() on `run --session` does NOT POST /tasks and does NOT POST /abort.
    const active = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-5161a701",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        (init?.method ?? "GET") === "GET" &&
        url.endsWith(`/api/sessions/${active.sessionId}/stream`)
      ) {
        // Hold stream before initial snapshot and fire SIGINT.
        return new Response(
          new ReadableStream({
            start() {
              queueMicrotask(() => process.emit("SIGINT", "SIGINT"));
            },
          }),
          { status: 200, headers: { "content-type": "text/event-stream" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", active.sessionId, "-m", "do not send", "--json"])).toBe(
      1,
    );
    expect(err()).toBe("");
    expect(active.aborts).toBe(0);
    expect(active.tasks).toHaveLength(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: active.sessionId,
      status: "aborted",
      text: "",
    });

    // 2. Ctrl-C while queued in `session input -m` calls DELETE /follow-ups/:id instead of POST /abort.
    stdout.length = 0;
    const deletedFollowUps: string[] = [];
    const compacting = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-5161a702",
      status: "compacting",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${compacting.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(compacting.sessionId, {
          type: "task_state",
          state: "compacting",
          queued: 1,
          pendingFollowUps: [{ id: "fu-sigint-1", text: "queued msg" }],
        });
        return res;
      }
      const delMatch = /\/api\/sessions\/[^/]+\/follow-ups\/([^/]+)$/.exec(new URL(url).pathname);
      if (init?.method === "DELETE" && delMatch) {
        deletedFollowUps.push(decodeURIComponent(delMatch[1]!));
        return new Response(JSON.stringify({ text: "queued msg", images: [], files: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    const queuedCli = cli(["session", "input", compacting.sessionId, "-m", "queued msg", "--json"]);
    await vi.waitFor(() => expect(compacting.followUps).toHaveLength(1), { interval: 5 });
    // Let the enqueue task_state reach waitForTaskStart, then press Ctrl-C.
    await new Promise((r) => setTimeout(r, 10));
    process.emit("SIGINT", "SIGINT");

    expect(await queuedCli).toBe(1);
    expect(compacting.aborts).toBe(0);
    expect(deletedFollowUps).toEqual(["fu-sigint-1"]);
    expect(JSON.parse(out())).toEqual({
      sessionId: compacting.sessionId,
      status: "aborted",
      text: "",
    });
  });

  it("keeps --json clean of approval prompts, detaches open prompts on --timeout, and answers compaction approvals while queued", async () => {
    const tc = toolCall({ name: "write_file", arguments: '{"path":"a.txt"}', toolCallId: "tc-1" });

    // 1. `--json` never prompts on stdout and never auto-denies another surface's approval.
    const decisions: Array<{ id: string; body: unknown }> = [];
    server.onApproval = (_s, id, body) => decisions.push({ id, body });
    server.hangTasks = true;
    server.onTask = () => [];
    const jsonRun = cli(["run", "-m", "json with approval", "--json"]);
    await vi.waitFor(() => expect(server.sessions.size).toBe(1), { interval: 5 });
    const sJson = [...server.sessions.values()][0]!;
    await vi.waitFor(() => expect(sJson.tasks).toHaveLength(1), { interval: 5 });
    server.emitServerEvent(sJson.sessionId, { type: "approval_request", toolCall: tc });
    for (const msg of streamedText("approved elsewhere")) server.emit(sJson.sessionId, msg);
    server.emit(sJson.sessionId, requestEnd("completed"));
    sJson.status = "idle";
    server.emitServerEvent(sJson.sessionId, { type: "task_state", state: "idle" });

    expect(await jsonRun).toBe(0);
    expect(decisions).toHaveLength(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sJson.sessionId,
      status: "completed",
      text: "approved elsewhere",
    });

    // 2. Non-JSON `--timeout` detaches promptly even while `promptApproval` is genuinely open on a
    // hanging stdin, without POSTing a denial to the server; external `approval_decision` + `idle`
    // also closes an open stdin prompt immediately; and transient `503` on approval POST retries.
    stdout.length = 0;
    const fakeIn = new PassThrough();
    const origStdin = Object.getOwnPropertyDescriptor(process, "stdin");
    Object.defineProperty(process, "stdin", { value: fakeIn, configurable: true });
    try {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      server.hangTasks = true;
      const sTimeout = server.addSession({ sessionId: "session-2026-08-25-10-00-00-a9940002" });
      const bounded = cli([
        "session",
        "input",
        sTimeout.sessionId,
        "-m",
        "needs approval",
        "--timeout",
        "1",
      ]);
      await vi.waitFor(() => expect(sTimeout.tasks).toHaveLength(1), { interval: 5 });
      server.emitServerEvent(sTimeout.sessionId, { type: "approval_request", toolCall: tc });
      await vi.waitFor(() => expect(out()).toContain("[Y/n]"), { interval: 5 });
      await vi.advanceTimersByTimeAsync(1000);
      expect(await bounded).toBe(0);
      expect(decisions).toHaveLength(0);
      expect(out()).toContain("still running");
      vi.useRealTimers();

      // External decision + idle while local prompt is open: exits 0 immediately without stdin input.
      stdout.length = 0;
      const sExt = server.addSession({ sessionId: "session-2026-08-25-10-00-00-a9940004" });
      const extRun = cli(["session", "input", sExt.sessionId, "-m", "answered in web"]);
      await vi.waitFor(() => expect(sExt.tasks).toHaveLength(1), { interval: 5 });
      const tcExt = toolCall({
        name: "write_file",
        arguments: '{"path":"b.txt"}',
        toolCallId: "tc-ext",
      });
      server.emitServerEvent(sExt.sessionId, { type: "approval_request", toolCall: tcExt });
      await vi.waitFor(() => expect(out()).toContain("[Y/n]"), { interval: 5 });
      server.emit(sExt.sessionId, approvalDecision("allow", "tc-ext"));
      for (const msg of streamedText("completed after web approval"))
        server.emit(sExt.sessionId, msg);
      sExt.status = "idle";
      server.emitServerEvent(sExt.sessionId, { type: "task_state", state: "idle" });
      expect(await extRun).toBe(0);
      expect(decisions).toHaveLength(0);
      expect(out()).toContain("completed after web approval");

      // Transient 503 on POST /approvals/:id retries automatically and succeeds.
      stdout.length = 0;
      const baseFetch = globalThis.fetch;
      let approvalAttempts = 0;
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (init?.method === "POST" && url.includes("/approvals/tc-retry")) {
          approvalAttempts += 1;
          if (approvalAttempts === 1) {
            return new Response(
              JSON.stringify({ error: { code: "unavailable", message: "503 transient" } }),
              { status: 503, headers: { "content-type": "application/json" } },
            );
          }
        }
        return baseFetch(input, init);
      }) as typeof globalThis.fetch;
      const sRetry = server.addSession({ sessionId: "session-2026-08-25-10-00-00-a9940005" });
      const tcRetry = toolCall({
        name: "write_file",
        arguments: '{"path":"c.txt"}',
        toolCallId: "tc-retry",
      });
      server.onApproval = (_s, id, body) => {
        decisions.push({ id, body });
        for (const msg of streamedText("approved after 503 retry"))
          server.emit(sRetry.sessionId, msg);
        sRetry.status = "idle";
        server.emitServerEvent(sRetry.sessionId, { type: "task_state", state: "idle" });
      };
      const retryRun = cli(["session", "input", sRetry.sessionId, "-m", "retry approval"]);
      await vi.waitFor(() => expect(sRetry.tasks).toHaveLength(1), { interval: 5 });
      server.emitServerEvent(sRetry.sessionId, { type: "approval_request", toolCall: tcRetry });
      await vi.waitFor(() => expect(out()).toContain("[Y/n]"), { interval: 5 });
      fakeIn.write("y\n");
      expect(await retryRun).toBe(0);
      expect(approvalAttempts).toBe(2);
      expect(decisions).toEqual([{ id: "tc-retry", body: { decision: "allow" } }]);
      globalThis.fetch = baseFetch;
    } finally {
      fakeIn.destroy();
      if (origStdin) Object.defineProperty(process, "stdin", origStdin);
    }
    decisions.length = 0;

    // 3. Queued foreground `session input -m` answers a manual compaction's pending approval so the queue can drain.
    stdout.length = 0;
    server.pendingApprovals = [];
    const answerStream = new PassThrough();
    Object.defineProperty(process, "stdin", { value: answerStream, configurable: true });
    try {
      const compacting = server.addSession({
        sessionId: "session-2026-08-25-10-00-00-a9940003",
        status: "compacting",
      });
      server.onApproval = (_s, id, body) => {
        decisions.push({ id, body });
        // Approving unblocks the compaction, which finishes and starts the queued Task!
        server.emit(
          compacting.sessionId,
          compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
        );
        server.emitServerEvent(compacting.sessionId, {
          type: "task_state",
          state: "idle",
          queued: 1,
        });
        compacting.status = "running";
        server.emitServerEvent(compacting.sessionId, {
          type: "task_state",
          state: "running",
          queued: 0,
        });
        for (const msg of streamedText("unblocked queued reply")) {
          server.emit(compacting.sessionId, msg);
        }
        compacting.status = "idle";
        server.emitServerEvent(compacting.sessionId, {
          type: "task_state",
          state: "idle",
          queued: 0,
        });
      };

      const queuedFg = cli(["session", "input", compacting.sessionId, "-m", "go after approve"]);
      await vi.waitFor(() => expect(compacting.followUps).toHaveLength(1), { interval: 5 });
      server.emitServerEvent(compacting.sessionId, { type: "approval_request", toolCall: tc });
      await new Promise((r) => setTimeout(r, 15));
      answerStream.write("y\n");

      expect(await queuedFg).toBe(0);
      expect(decisions).toEqual([{ id: "tc-1", body: { decision: "allow" } }]);
      expect(out()).toContain("unblocked queued reply");
    } finally {
      answerStream.destroy();
      if (origStdin) Object.defineProperty(process, "stdin", origStdin);
      // Ensure promptApproval's module slot is clean.
      void promptApproval;
    }
  });

  it("skips boundary compaction summaries in bare poll, handles legacy compacting/settling fallbacks, replacement IDs, whitespace -m, and 600h timeouts", async () => {
    // 1. Bare `penguin session input` poll skips trailing compaction summary and returns the real answer.
    const pollSession = server.addSession({ sessionId: "session-2026-08-25-10-00-00-90110001" });
    server.history = [
      userText("question"),
      assistantText("real user-facing answer"),
      compactionBegin({ reason: "turns", mode: "summarize", context: 90_000, turns: 4 }),
      assistantText("[summary]internal boundary summary[/summary]"),
      compactionEnd({ reason: "turns", mode: "summarize", status: "completed" }),
    ];
    expect(await cli(["session", "input", pollSession.sessionId, "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: pollSession.sessionId,
      status: "idle",
      text: "real user-facing answer",
    });

    // 2. Legacy server fallbacks: `409 compacting` -> `queueIfBusy: true`; `/steer -> 409 not_running` -> `queueIfBusy: true`; non-busy error surfaces.
    stdout.length = 0;
    const baseFetch = globalThis.fetch;
    const legacyPayloads: unknown[] = [];
    const legSession = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-1e6ac101",
      status: "compacting",
    });
    let mode: "compacting" | "settling" = "compacting";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${legSession.sessionId}/tasks`)) {
        const body = JSON.parse(String(init.body)) as Record<string, unknown>;
        legacyPayloads.push(body);
        if (body.steerIfBusy === true) {
          const code = mode === "compacting" ? "compacting" : "task_in_progress";
          return new Response(JSON.stringify({ error: { code, message: code } }), {
            status: 409,
            headers: { "content-type": "application/json" },
          });
        }
        if (body.queueIfBusy === true) {
          return new Response(JSON.stringify({ sessionId: legSession.sessionId, queued: true }), {
            status: 202,
            headers: { "content-type": "application/json" },
          });
        }
      }
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${legSession.sessionId}/steer`)) {
        return new Response(
          JSON.stringify({ error: { code: "not_running", message: "settling" } }),
          { status: 409, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli([
        "session",
        "input",
        legSession.sessionId,
        "-m",
        "legacy compact",
        "--timeout",
        "0",
      ]),
    ).toBe(0);
    mode = "settling";
    expect(
      await cli([
        "session",
        "input",
        legSession.sessionId,
        "-m",
        "legacy settle",
        "--timeout",
        "0",
      ]),
    ).toBe(0);
    expect(legacyPayloads).toEqual([
      { input: [{ type: "text", text: "legacy compact" }], steerIfBusy: true },
      { input: [{ type: "text", text: "legacy compact" }], queueIfBusy: true },
      { input: [{ type: "text", text: "legacy settle" }], steerIfBusy: true },
      { input: [{ type: "text", text: "legacy settle" }], queueIfBusy: true },
    ]);

    globalThis.fetch = baseFetch;
    stderr.length = 0;
    server.refuseTasks.push("model_unavailable");
    expect(
      await cli(["session", "input", legSession.sessionId, "-m", "refused", "--timeout", "0"]),
    ).toBe(1);
    expect(err()).toContain("model_unavailable");

    // 3. Replacement Session ID returned by POST /tasks is followed in `run` (--background & foreground) and `session input -m`.
    stdout.length = 0;
    server.history = [];
    const oldSession = server.addSession({ sessionId: "session-2026-08-25-10-00-00-01d00001" });
    const healedSession = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-4ea1ed02",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${oldSession.sessionId}/tasks`)) {
        return new Response(JSON.stringify({ sessionId: healedSession.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        (init?.method ?? "GET") === "GET" &&
        url.endsWith(`/api/sessions/${healedSession.sessionId}/stream`)
      ) {
        const res = await baseFetch(input, init);
        setTimeout(() => {
          for (const msg of streamedText("reply from healed session")) {
            server.emit(healedSession.sessionId, msg);
          }
          server.emit(healedSession.sessionId, requestEnd("completed"));
          healedSession.status = "idle";
          server.emitServerEvent(healedSession.sessionId, { type: "task_state", state: "idle" });
        }, 5);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli([
        "run",
        "--session",
        oldSession.sessionId,
        "-m",
        "healbg",
        "--background",
        "--json",
      ]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({ sessionId: healedSession.sessionId });

    stdout.length = 0;
    healedSession.status = "running";
    expect(await cli(["session", "input", oldSession.sessionId, "-m", "heal wait", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: healedSession.sessionId,
      status: "completed",
      text: "reply from healed session",
    });

    // 4. Whitespace-only `-m` is rejected client-side without touching the server.
    globalThis.fetch = baseFetch;
    const reqCountBefore = server.requests.length;
    stderr.length = 0;
    expect(await cli(["session", "input", pollSession.sessionId, "-m", "   "])).toBe(1);
    expect(server.requests.length).toBe(reqCountBefore);

    // 5. `--timeout 600h` (> 2^31 - 1 ms) does not overflow Node's 32-bit setTimeout to 1 ms.
    stdout.length = 0;
    server.hangTasks = true;
    server.onTask = () => [];
    const sessionsBefore = server.sessions.size;
    const longTimeout = cli(["run", "-m", "long budget", "--timeout", "600h", "--json"]);
    await vi.waitFor(
      () => {
        expect(server.sessions.size).toBe(sessionsBefore + 1);
        expect([...server.sessions.values()].at(-1)!.tasks).toHaveLength(1);
      },
      { interval: 5 },
    );
    const lastSession = [...server.sessions.values()].at(-1)!;
    await new Promise((r) => setTimeout(r, 25));
    for (const msg of streamedText("did not expire at 1ms")) {
      server.emit(lastSession.sessionId, msg);
    }
    lastSession.status = "idle";
    server.emitServerEvent(lastSession.sessionId, { type: "task_state", state: "idle" });
    expect(await longTimeout).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: lastSession.sessionId,
      status: "completed",
      text: "did not expire at 1ms",
    });
  });

  it("positively identifies queued follow-ups on Ctrl-C (never deleting A for B, never aborting predecessor on 409, and waiting for delayed enqueue SSE)", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Concurrent enqueue of A and B after B's pre-POST snapshot: B deletes B-id, never A-id.
    const deleted: string[] = [];
    const s1 = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ca9ce101",
      status: "running",
    });
    server.steerMode = "reject";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${s1.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(s1.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "A-id", text: "A" }],
        });
        server.emitServerEvent(s1.sessionId, {
          type: "task_state",
          state: "running",
          queued: 2,
          pendingFollowUps: [
            { id: "A-id", text: "A" },
            { id: "B-id", text: "B" },
          ],
        });
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 15);
        return res;
      }
      const delMatch = /\/api\/sessions\/[^/]+\/follow-ups\/([^/]+)$/.exec(new URL(url).pathname);
      if (init?.method === "DELETE" && delMatch) {
        deleted.push(decodeURIComponent(delMatch[1]!));
        return new Response(JSON.stringify({ text: "B", images: [], files: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", s1.sessionId, "-m", "B", "--json"])).toBe(1);
    expect(deleted).toEqual(["B-id"]);
    expect(s1.aborts).toBe(0);

    // 2. Recall 409 `follow_up_started` when another client already recalled B while predecessor
    // is still running: NEVER sends POST /abort against the predecessor!
    stdout.length = 0;
    const s2 = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ca9ce102",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${s2.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(s2.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "B2-id", text: "B2" }],
        });
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 15);
        return res;
      }
      if (init?.method === "DELETE" && url.includes("/follow-ups/B2-id")) {
        // Another client already recalled B2 while predecessor stays running!
        queueMicrotask(() => {
          server.emitServerEvent(s2.sessionId, {
            type: "task_state",
            state: "running",
            queued: 0,
          });
        });
        return new Response(
          JSON.stringify({ error: { code: "follow_up_started", message: "gone" } }),
          { status: 409, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", s2.sessionId, "-m", "B2", "--json"])).toBe(1);
    expect(s2.aborts).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: s2.sessionId,
      status: "aborted",
      text: "",
    });

    // 3. Early Ctrl-C during POST before the SSE frame carrying `pendingFollowUps` arrives:
    // waits for the SSE frame and sends DELETE /follow-ups/B3-id instead of leaving it queued.
    stdout.length = 0;
    deleted.length = 0;
    const s3 = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ca9ce103",
      status: "compacting",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${s3.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        process.emit("SIGINT", "SIGINT");
        setTimeout(() => {
          server.emitServerEvent(s3.sessionId, {
            type: "task_state",
            state: "compacting",
            queued: 1,
            pendingFollowUps: [{ id: "B3-id", text: "B3" }],
          });
        }, 20);
        return res;
      }
      const delMatch = /\/api\/sessions\/[^/]+\/follow-ups\/([^/]+)$/.exec(new URL(url).pathname);
      if (init?.method === "DELETE" && delMatch) {
        deleted.push(decodeURIComponent(delMatch[1]!));
        return new Response(JSON.stringify({ text: "B3", images: [], files: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", s3.sessionId, "-m", "B3", "--json"])).toBe(1);
    expect(deleted).toEqual(["B3-id"]);
    expect(s3.aborts).toBe(0);
  });

  it("isolates neighboring Tasks on live watch (direct A->B and steered B->C) and aligns mid-compaction steer cursor", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Direct start where neighbor A's frames arrived first and B's fatal frames arrive later.
    const sDirect = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-9e164b01",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sDirect.sessionId}/tasks`)) {
        // Neighbor A ran and finished; B's frames arrive 10ms after POST returns!
        server.emitServerEvent(sDirect.sessionId, { type: "task_state", state: "running" });
        server.emit(sDirect.sessionId, taskBegin());
        server.emit(sDirect.sessionId, userText("A"));
        server.emit(sDirect.sessionId, assistantText("A's answer"));
        server.emit(sDirect.sessionId, taskEnd());
        server.emitServerEvent(sDirect.sessionId, { type: "task_state", state: "idle" });
        setTimeout(() => {
          server.emitServerEvent(sDirect.sessionId, { type: "task_state", state: "running" });
          server.emit(sDirect.sessionId, taskBegin());
          server.emit(sDirect.sessionId, userText("B"));
          server.emit(sDirect.sessionId, requestBegin());
          server.emit(
            sDirect.sessionId,
            requestEnd("fatal", { errorCode: "auth", errorMessage: "B failed" }),
          );
          server.emit(sDirect.sessionId, taskEnd());
          server.emitServerEvent(sDirect.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return new Response(JSON.stringify({ sessionId: sDirect.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sDirect.sessionId, "-m", "B", "--json"])).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sDirect.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "B failed" },
    });

    // 2. Steered turn B finishes and subsequent turn C is already buffered: stops at B's idle!
    stdout.length = 0;
    server.steerMode = "accept";
    const sSteer = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-9e164b02",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sSteer.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(sSteer.sessionId, {
          type: "task_state",
          state: "running",
          pendingSteering: [{ id: "st-b", text: "steer B" }],
        });
        server.emit(sSteer.sessionId, userText(userSteeringText("steer B")));
        server.emit(sSteer.sessionId, assistantText("B's steered answer"));
        server.emitServerEvent(sSteer.sessionId, { type: "task_state", state: "idle" });
        // Turn C starts right behind!
        server.emitServerEvent(sSteer.sessionId, { type: "task_state", state: "running" });
        server.emit(sSteer.sessionId, assistantText("C's unrelated answer"));
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sSteer.sessionId, "-m", "steer B", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sSteer.sessionId,
      status: "completed",
      text: "B's steered answer",
    });

    // 3. Steered join where SSE missed compaction_begin and buffered summary before GET /messages?live=run completed.
    stdout.length = 0;
    const sMid = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-9e164b03",
      status: "running",
    });
    let midPostSeen = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sMid.sessionId}/tasks`)) {
        midPostSeen = true;
        const res = await baseFetch(input, init);
        server.emitServerEvent(sMid.sessionId, {
          type: "task_state",
          state: "running",
          pendingSteering: [{ id: "st-mid", text: "steer mid" }],
        });
        // Buffered summary + compaction_end arrive BEFORE GET /messages?live=run snapshots at cursor!
        server.emit(sMid.sessionId, assistantText("[summary]buffered summary[/summary]"));
        server.emit(
          sMid.sessionId,
          compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
        );
        server.liveRun = [
          taskBegin(),
          compactionBegin({ reason: "context", mode: "summarize", context: 90_000, turns: 2 }),
          assistantText("[summary]buffered summary[/summary]"),
          compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
          userText(userSteeringText("steer mid")),
        ];
        return res;
      }
      if (
        midPostSeen &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sMid.sessionId}/messages`)
      ) {
        const res = await baseFetch(input, init);
        queueMicrotask(() => {
          server.emit(sMid.sessionId, assistantText("only visible steered reply"));
          server.emit(sMid.sessionId, taskEnd());
          sMid.status = "idle";
          server.emitServerEvent(sMid.sessionId, { type: "task_state", state: "idle" });
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sMid.sessionId, "-m", "steer mid", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sMid.sessionId,
      status: "completed",
      text: "only visible steered reply",
    });
    server.liveRun = [];
  });

  it("handles resync neighbor C after failed B, multi-round continuations, live.omitted > 0, early --goal recovery, and unclosed task_begin with abort", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Unclosed task_begin + abort(user_abort) without task_end -> failed/internal (matches RunCollector).
    server.hangTasks = false;
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("aborted"),
      abortEvent("user_abort"),
    ];
    expect(await cli(["run", "-m", "unclosed abort", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      status: "failed",
      error: { code: "internal", message: "Task ended unexpectedly before completion." },
    });

    // Closed task_begin..task_end + abort(user_abort) -> aborted.
    stdout.length = 0;
    server.onTask = () => [
      taskBegin(),
      requestBegin(),
      requestEnd("aborted"),
      abortEvent("user_abort"),
      taskEnd(),
    ];
    expect(await cli(["run", "-m", "closed abort", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({ status: "aborted" });

    // 2. Resync when B failed and queued C completed during the SSE gap: selects B, not C!
    stdout.length = 0;
    server.hangTasks = true;
    server.onTask = () => [];
    const sGap = server.addSession({ sessionId: "session-2026-08-25-10-00-00-4e51c010" });
    const runB = cli(["session", "input", sGap.sessionId, "-m", "B-input", "--json"]);
    await vi.waitFor(() => expect(sGap.tasks).toHaveLength(1), { interval: 5 });

    sGap.status = "idle";
    server.history = [
      // Run B (failed)
      taskBegin(),
      userText("B-input"),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "B auth failed" }),
      taskEnd(),
      // Run C (completed afterwards)
      taskBegin(),
      userText("C-input"),
      requestBegin(),
      assistantText("C succeeded"),
      requestEnd("completed"),
      taskEnd(),
    ];
    server.emitServerEvent(sGap.sessionId, { type: "resync_required" });
    server.emitServerEvent(sGap.sessionId, { type: "task_state", state: "idle" });
    expect(await runB).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sGap.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "B auth failed" },
    });

    // 3. Multi-round continuation Run + early `--goal` resync recovery (`GET /goal` -> complete).
    stdout.length = 0;
    server.history = [];
    const sGoal = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-4e51c011",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sGoal.sessionId}/tasks`)) {
        sGoal.status = "idle";
        server.history = [
          taskBegin(),
          userText("goal-obj"),
          assistantText("round 1 progress"),
          hookEvent({ hook: "stop", name: "goal", decision: "continue" }),
          taskEnd(),
          taskBegin(),
          userText("continue round 2", "harness"),
          assistantText("round 2 done"),
          hookEvent({ hook: "stop", name: "goal", decision: "stop" }),
          taskEnd(),
        ];
        queueMicrotask(() => {
          server.emitServerEvent(sGoal.sessionId, { type: "resync_required" });
          server.emitServerEvent(sGoal.sessionId, { type: "task_state", state: "idle" });
        });
        return new Response(JSON.stringify({ sessionId: sGoal.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        (init?.method ?? "GET") === "GET" &&
        url.endsWith(`/api/sessions/${sGoal.sessionId}/goal`)
      ) {
        return new Response(
          JSON.stringify({
            goal: {
              objective: "goal-obj",
              status: "complete",
              budget: 100_000,
              used: 900,
              rounds: 2,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli([
        "run",
        "--session",
        sGoal.sessionId,
        "-m",
        "goal-obj",
        "--goal",
        "100k",
        "--json",
      ]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sGoal.sessionId,
      status: "complete",
      text: "round 1 progress\nround 2 done",
    });

    // 4. `live.omitted > 0` (8 MiB live-tail cap evicted `task_begin`) still detects cut-off task!
    stdout.length = 0;
    globalThis.fetch = baseFetch;
    server.history = [];
    server.liveRunOmitted = 5;
    server.liveRun = [assistantText("tail only")];
    const sOmit = server.addSession({ sessionId: "session-2026-08-25-10-00-00-4e51c012" });
    const omitRun = cli(["session", "input", sOmit.sessionId, "-m", "big log", "--json"]);
    await vi.waitFor(() => expect(sOmit.tasks).toHaveLength(1), { interval: 5 });
    server.beforeHistoryRead = () => {
      server.beforeHistoryRead = null;
      queueMicrotask(() => {
        sOmit.status = "idle";
        server.emitServerEvent(sOmit.sessionId, { type: "task_state", state: "idle" });
      });
    };
    server.emitServerEvent(sOmit.sessionId, { type: "resync_required" });
    server.emitServerEvent(sOmit.sessionId, { type: "task_state", state: "running" });

    expect(await omitRun).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sOmit.sessionId,
      status: "failed",
      text: "tail only",
      error: { code: "internal", message: "Task ended unexpectedly before completion." },
    });
    server.liveRunOmitted = 0;
    server.liveRun = [];
  });

  it("recovers replacement-session verdicts/rendered output across running->idle transitions and bounds post-delivery GETs by --timeout", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Replacement session initially `running` on `/stream`, then `idle` on `/messages?live=run`:
    // recovers both fatal verdict (--json) and durable assistant text (rendered mode).
    const orig = server.addSession({ sessionId: "session-2026-08-25-10-00-00-4e91ac01" });
    const healed = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-4e91ac02",
      status: "running",
    });
    server.history = [
      taskBegin(),
      userText("heal-fatal"),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "healed fatal" }),
      taskEnd(),
    ];
    server.beforeHistoryRead = (s) => {
      if (s.sessionId === healed.sessionId) s.status = "idle";
    };
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${orig.sessionId}/tasks`)) {
        return new Response(JSON.stringify({ sessionId: healed.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", orig.sessionId, "-m", "heal-fatal", "--json"])).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: healed.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "healed fatal" },
    });

    // Rendered mode with both reads `idle`: prints durable assistantText via renderHistory!
    stdout.length = 0;
    healed.status = "idle";
    server.history = [
      taskBegin(),
      userText("heal-render"),
      assistantText("rendered durable healed reply"),
      requestEnd("completed"),
      taskEnd(),
    ];
    expect(await cli(["run", "--session", orig.sessionId, "-m", "heal-render"])).toBe(0);
    expect(out()).toContain("rendered durable healed reply");

    // 2. `--timeout 1` bounds a hanging post-delivery `GET /messages?live=run` on steered input!
    stdout.length = 0;
    server.beforeHistoryRead = null;
    server.steerMode = "accept";
    const slowHist = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-4e91ac03",
      status: "running",
    });
    let slowPostSeen = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${slowHist.sessionId}/tasks`)) {
        slowPostSeen = true;
      }
      if (
        slowPostSeen &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${slowHist.sessionId}/messages`)
      ) {
        return new Promise<Response>(() => {}); // never resolves
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    vi.useFakeTimers();
    const boundedSteer = cli([
      "session",
      "input",
      slowHist.sessionId,
      "-m",
      "steer bounded",
      "--timeout",
      "1",
      "--json",
    ]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await boundedSteer).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: slowHist.sessionId,
      status: "running",
      text: "",
    });
    vi.useRealTimers();
    globalThis.fetch = baseFetch;
  });

  it("dispatches /abort at most once on SIGINT, refuses ambiguous duplicate-text DELETE, ignores pre-post idle(0), and surfaces 503 recall errors", async () => {
    const baseFetch = globalThis.fetch;

    // 1. SIGINT while direct POST is in flight sends `/abort` ONLY ONCE (never aborting successor!).
    const sAbort = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ab047001",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sAbort.sessionId}/tasks`)) {
        process.emit("SIGINT", "SIGINT");
        setTimeout(() => {
          server.emitServerEvent(sAbort.sessionId, { type: "task_state", state: "running" });
          server.emit(sAbort.sessionId, taskBegin());
          server.emit(sAbort.sessionId, userText("direct-interrupt"));
          server.emit(sAbort.sessionId, abortEvent("user_abort"));
          server.emit(sAbort.sessionId, taskEnd());
          server.emitServerEvent(sAbort.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return new Response(JSON.stringify({ sessionId: sAbort.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["session", "input", sAbort.sessionId, "-m", "direct-interrupt", "--json"]),
    ).toBe(1);
    expect(sAbort.aborts).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sAbort.sessionId,
      status: "aborted",
      text: "",
    });

    // 2. Concurrent duplicate-text follow-ups (`"continue"` queued by C1 and C2): NEVER deletes C1!
    stdout.length = 0;
    const deleted: string[] = [];
    const sDup = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ab047002",
      status: "running",
    });
    server.steerMode = "reject";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sDup.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(sDup.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "c1-id", text: "continue" }],
        });
        server.emitServerEvent(sDup.sessionId, {
          type: "task_state",
          state: "running",
          queued: 2,
          pendingFollowUps: [
            { id: "c1-id", text: "continue" },
            { id: "c2-id", text: "continue" },
          ],
        });
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 10);
        return res;
      }
      const delMatch = /\/api\/sessions\/[^/]+\/follow-ups\/([^/]+)$/.exec(new URL(url).pathname);
      if (init?.method === "DELETE" && delMatch) {
        deleted.push(decodeURIComponent(delMatch[1]!));
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sDup.sessionId, "-m", "continue", "--json"])).toBe(1);
    expect(deleted).toEqual([]);
    expect(sDup.aborts).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sDup.sessionId,
      status: "failed",
      error: { code: "cancel_ambiguous" },
    });

    // 3. Buffered predecessor `idle(queued: 0)` before `postCursor` does NOT cancel queued wait;
    //    and persistent `503` on DELETE reports `status: "failed"` instead of `aborted`.
    stdout.length = 0;
    const sPreIdle = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ab047003",
      status: "compacting",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sPreIdle.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        // Predecessor emitted `idle(queued: 0)` right before our enqueue event!
        server.emitServerEvent(sPreIdle.sessionId, {
          type: "task_state",
          state: "idle",
          queued: 0,
        });
        server.emitServerEvent(sPreIdle.sessionId, {
          type: "task_state",
          state: "idle",
          queued: 1,
          pendingFollowUps: [{ id: "q-ok", text: "run-after-pre-idle" }],
        });
        setTimeout(() => {
          sPreIdle.status = "running";
          server.emitServerEvent(sPreIdle.sessionId, {
            type: "task_state",
            state: "running",
            queued: 0,
          });
          server.emit(sPreIdle.sessionId, taskBegin());
          server.emit(sPreIdle.sessionId, userText("run-after-pre-idle"));
          server.emit(sPreIdle.sessionId, assistantText("ran despite pre-idle(0)"));
          server.emit(sPreIdle.sessionId, taskEnd());
          sPreIdle.status = "idle";
          server.emitServerEvent(sPreIdle.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["session", "input", sPreIdle.sessionId, "-m", "run-after-pre-idle", "--json"]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sPreIdle.sessionId,
      status: "completed",
      text: "ran despite pre-idle(0)",
    });

    stdout.length = 0;
    const s503 = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-ab047004",
      status: "compacting",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${s503.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(s503.sessionId, {
          type: "task_state",
          state: "compacting",
          queued: 1,
          pendingFollowUps: [{ id: "q-503", text: "fail-recall" }],
        });
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 10);
        return res;
      }
      if (init?.method === "DELETE" && url.includes("/follow-ups/q-503")) {
        return new Response(
          JSON.stringify({ error: { code: "unavailable", message: "queue store unavailable" } }),
          { status: 503, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", s503.sessionId, "-m", "fail-recall", "--json"])).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: s503.sessionId,
      status: "failed",
      error: { code: "unavailable" },
    });
    globalThis.fetch = baseFetch;
  });

  it("handles empty-input /retry predecessors, buffered resync_required, old same-text history, unpersisted restarts, failed steered resyncs, and delayed steer running SSE", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Preceding empty-input `/retry` (`task_begin` with no user message) + buffered `resync_required`
    //    never hide our subsequent fatal Task.
    server.history = [];
    const sRetry = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-7e741001",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sRetry.sessionId}/tasks`)) {
        // Preceding `/retry` span with empty input!
        server.emitServerEvent(sRetry.sessionId, { type: "task_state", state: "running" });
        server.emit(sRetry.sessionId, taskBegin());
        server.emit(sRetry.sessionId, requestBegin());
        server.emit(sRetry.sessionId, assistantText("retry answer"));
        server.emit(sRetry.sessionId, taskEnd());
        server.emitServerEvent(sRetry.sessionId, { type: "task_state", state: "idle" });
        setTimeout(() => {
          server.emitServerEvent(sRetry.sessionId, { type: "task_state", state: "running" });
          server.emit(sRetry.sessionId, taskBegin());
          server.emit(sRetry.sessionId, userText("after-retry"));
          server.emit(sRetry.sessionId, requestBegin());
          server.emit(
            sRetry.sessionId,
            requestEnd("fatal", { errorCode: "auth", errorMessage: "after-retry failed" }),
          );
          server.emit(sRetry.sessionId, taskEnd());
          server.emitServerEvent(sRetry.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return new Response(JSON.stringify({ sessionId: sRetry.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sRetry.sessionId, "-m", "after-retry", "--json"])).toBe(
      1,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sRetry.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "after-retry failed" },
    });

    // Buffered `resync_required` BEFORE `running` triggers `/messages?live=run` recovery!
    stdout.length = 0;
    const sBufResync = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-7e741002",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sBufResync.sessionId}/tasks`)) {
        sBufResync.status = "running";
        server.liveRun = [
          taskBegin(),
          userText("buf-resync"),
          requestBegin(),
          requestEnd("fatal", { errorCode: "rate_limited", errorMessage: "missed fatal in gap" }),
        ];
        server.emitServerEvent(sBufResync.sessionId, { type: "resync_required" });
        server.emitServerEvent(sBufResync.sessionId, { type: "task_state", state: "running" });
        setTimeout(() => {
          server.emit(sBufResync.sessionId, taskEnd());
          sBufResync.status = "idle";
          server.emitServerEvent(sBufResync.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return new Response(JSON.stringify({ sessionId: sBufResync.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sBufResync.sessionId, "-m", "buf-resync", "--json"]),
    ).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sBufResync.sessionId,
      status: "failed",
      text: "",
      error: { code: "rate_limited", message: "missed fatal in gap" },
    });
    server.liveRun = [];

    // 2. Old `"continue"` failure in pre-POST history never overrides active `"continue"` run;
    //    and unpersisted restart recovery fails (`"The run began no Task."`) instead of returning old run.
    stdout.length = 0;
    server.history = [
      taskBegin(),
      userText("continue"),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth", errorMessage: "old continue failure" }),
      taskEnd(),
    ];
    const sRepeat = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-7e741003",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sRepeat.sessionId}/tasks`)) {
        sRepeat.status = "running";
        server.liveRun = [taskBegin(), userText("continue"), assistantText("new continue ok")];
        server.emitServerEvent(sRepeat.sessionId, { type: "resync_required" });
        setTimeout(() => {
          server.emit(sRepeat.sessionId, taskEnd());
          sRepeat.status = "idle";
          server.emitServerEvent(sRepeat.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return new Response(JSON.stringify({ sessionId: sRepeat.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sRepeat.sessionId, "-m", "continue", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sRepeat.sessionId,
      status: "completed",
      text: "new continue ok",
    });
    server.liveRun = [];

    // Server restart losing new prompt before persistence -> fails with `internal`, never old answer!
    stdout.length = 0;
    server.history = [
      taskBegin(),
      userText("yesterday"),
      assistantText("yesterday's answer"),
      taskEnd(),
    ];
    const sLost = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-7e741004",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sLost.sessionId}/tasks`)) {
        sLost.status = "idle";
        server.emitServerEvent(sLost.sessionId, { type: "resync_required" });
        return new Response(JSON.stringify({ sessionId: sLost.sessionId, queued: false }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sLost.sessionId, "-m", "lost-prompt", "--json"])).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sLost.sessionId,
      status: "failed",
      text: "",
      error: { code: "internal", message: "The run began no Task." },
    });

    // 3. Failed steered Task B followed by running successor Task C across `resync_required`!
    stdout.length = 0;
    server.history = [];
    server.steerMode = "accept";
    const sSteerGap = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-7e741005",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sSteerGap.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.history = [
          taskBegin(),
          userText("initial B"),
          userText(userSteeringText("steer-fail-B")),
          requestBegin(),
          requestEnd("fatal", { errorCode: "auth", errorMessage: "steered B died" }),
          taskEnd(),
        ];
        server.liveRun = [taskBegin(), userText("successor C"), assistantText("C ok")];
        queueMicrotask(() => {
          server.emitServerEvent(sSteerGap.sessionId, { type: "resync_required" });
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["session", "input", sSteerGap.sessionId, "-m", "steer-fail-B", "--json"]),
    ).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sSteerGap.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "steered B died" },
    });
    server.liveRun = [];
    server.history = [];

    // 4. Steered command when Task started after initial `idle` snapshot and SSE `running` was
    //    covered by `GET /messages?live=run` cursor: finishes immediately at `idle` without hanging!
    stdout.length = 0;
    const sLateRun = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-7e741006",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sLateRun.sessionId}/tasks`)) {
        // Another caller started a run right before our POST, so POST steered into it;
        // `live=run` sees `status: "running"` at cursor covering the `running` SSE frame!
        sLateRun.status = "running";
        server.liveRun = [taskBegin(), userText("starter")];
        return new Response(
          JSON.stringify({ sessionId: sLateRun.sessionId, queued: false, steered: true }),
          { status: 202, headers: { "content-type": "application/json" } },
        );
      }
      if (
        sLateRun.status === "running" &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sLateRun.sessionId}/messages`)
      ) {
        server.emitServerEvent(sLateRun.sessionId, { type: "task_state", state: "running" });
        const res = await baseFetch(input, init);
        setTimeout(() => {
          server.emit(sLateRun.sessionId, userText(userSteeringText("late-steer")));
          server.emit(sLateRun.sessionId, assistantText("late steer reply"));
          server.emit(sLateRun.sessionId, taskEnd());
          sLateRun.status = "idle";
          server.emitServerEvent(sLateRun.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sLateRun.sessionId, "-m", "late-steer", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sLateRun.sessionId,
      status: "completed",
      text: "late steer reply",
    });
    server.liveRun = [];
    globalThis.fetch = baseFetch;
  });

  it("excludes pre-steer live text, fails undelivered returnedSteering, deduplicates tracePosition on live.omitted, guards /goal recovery, bounds stalled approval POSTs, and cancels subagent approvals", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Live pre-steer assistant text before `userSteeringText` is omitted; undelivered `returnedSteering` fails!
    server.steerMode = "accept";
    const sLiveSteer = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0dec001",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sLiveSteer.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        setTimeout(() => {
          server.emitServerEvent(sLiveSteer.sessionId, {
            type: "task_state",
            state: "running",
            pendingSteering: [{ id: "st-live-1", text: "after-prev" }],
          });
          server.emit(sLiveSteer.sessionId, assistantText("previous prompt's answer"));
          server.emit(sLiveSteer.sessionId, userText(userSteeringText("after-prev")));
          server.emit(sLiveSteer.sessionId, assistantText("steered answer only"));
          server.emit(sLiveSteer.sessionId, taskEnd());
          sLiveSteer.status = "idle";
          server.emitServerEvent(sLiveSteer.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["session", "input", sLiveSteer.sessionId, "-m", "after-prev", "--json"]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sLiveSteer.sessionId,
      status: "completed",
      text: "steered answer only",
    });

    // Undelivered steer handed back in `returnedSteering` -> exit 1 (`steering_not_delivered`).
    stdout.length = 0;
    const sReturned = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0dec002",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sReturned.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        setTimeout(() => {
          server.emitServerEvent(sReturned.sessionId, {
            type: "task_state",
            state: "running",
            pendingSteering: [{ id: "st-ret-1", text: "too-late" }],
          });
          server.emit(sReturned.sessionId, assistantText("finished before steer"));
          server.emit(sReturned.sessionId, taskEnd());
          sReturned.status = "idle";
          server.emitServerEvent(sReturned.sessionId, {
            type: "task_state",
            state: "idle",
            returnedSteering: [{ id: "st-ret-1", text: "too-late" }],
          });
        }, 10);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sReturned.sessionId, "-m", "too-late", "--json"])).toBe(
      1,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sReturned.sessionId,
      status: "failed",
      text: "",
      error: {
        code: "steering_not_delivered",
        message: "The running Task ended before delivering the steering message.",
      },
    });

    // 2. `tracePosition` on `GET /messages` + `live.omitted > 0` neither duplicates answers nor leaks summary!
    stdout.length = 0;
    const omitTaskBegin = taskBegin();
    const omitCompBegin = compactionBegin({
      reason: "context",
      mode: "summarize",
      context: 80_000,
      turns: 1,
    });
    const omitSummary = assistantText("[summary]evicted compaction_begin summary[/summary]");
    const omitCompEnd = compactionEnd({
      reason: "context",
      mode: "summarize",
      status: "completed",
    });
    const omitSteerMsg = userText(userSteeringText("omit-steer"));
    const sharedAnswer = assistantText("shared answer");
    const persistedWithPos = { ...sharedAnswer, tracePosition: { fileIndex: 1, ordinal: 3 } };
    const sOmitSteer = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0dec003",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sOmitSteer.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.liveRunOmitted = 2;
        server.liveRun = [omitSummary, omitCompEnd, omitSteerMsg, sharedAnswer];
        return res;
      }
      if (
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sOmitSteer.sessionId}/messages`)
      ) {
        const parsedUrl = new URL(url);
        if (parsedUrl.searchParams.get("live") === "run") {
          return baseFetch(input, init);
        }
        queueMicrotask(() => {
          server.emit(sOmitSteer.sessionId, taskEnd());
          sOmitSteer.status = "idle";
          server.emitServerEvent(sOmitSteer.sessionId, { type: "task_state", state: "idle" });
        });
        return new Response(
          JSON.stringify({
            messages: [
              omitTaskBegin,
              omitCompBegin,
              { ...omitSummary, tracePosition: { fileIndex: 1, ordinal: 0 } },
              { ...omitCompEnd, tracePosition: { fileIndex: 1, ordinal: 1 } },
              { ...omitSteerMsg, tracePosition: { fileIndex: 1, ordinal: 2 } },
              persistedWithPos,
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["session", "input", sOmitSteer.sessionId, "-m", "omit-steer", "--json"]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sOmitSteer.sessionId,
      status: "completed",
      text: "shared answer",
    });
    server.liveRunOmitted = 0;
    server.liveRun = [];

    // 3. Goal recovery uses the watched run's own `goal` stop-hook outcome and rejects stale/later `/goal`!
    stdout.length = 0;
    server.history = [];
    const sGoalGuard = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0dec004",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sGoalGuard.sessionId}/tasks`)) {
        sGoalGuard.status = "idle";
        server.history = [
          taskBegin(),
          userText("goal-B"),
          requestBegin(),
          requestEnd("fatal", { errorCode: "auth", errorMessage: "goal B auth failed" }),
          hookEvent({
            hook: "stop",
            name: "goal",
            decision: "stop",
            output: { status: "aborted", round: 1, tokens_used: 120 },
          }),
          taskEnd(),
          // Later Goal C completed!
          taskBegin(),
          userText("goal-C"),
          assistantText("C done"),
          hookEvent({
            hook: "stop",
            name: "goal",
            decision: "stop",
            output: { status: "complete", round: 1, tokens_used: 200 },
          }),
          taskEnd(),
        ];
        queueMicrotask(() => {
          server.emitServerEvent(sGoalGuard.sessionId, { type: "resync_required" });
          server.emitServerEvent(sGoalGuard.sessionId, { type: "task_state", state: "idle" });
        });
        return new Response(JSON.stringify({ sessionId: sGoalGuard.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        (init?.method ?? "GET") === "GET" &&
        url.endsWith(`/api/sessions/${sGoalGuard.sessionId}/goal`)
      ) {
        return new Response(
          JSON.stringify({
            goal: {
              objective: "goal-C",
              status: "complete",
              budget: 100_000,
              used: 200,
              rounds: 1,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli([
        "run",
        "--session",
        sGoalGuard.sessionId,
        "-m",
        "goal-B",
        "--goal",
        "100k",
        "--json",
      ]),
    ).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sGoalGuard.sessionId,
      status: "aborted",
      text: "",
      error: { code: "auth", message: "goal B auth failed" },
    });
    server.history = [];

    // 4. Stalled `POST /approvals/:id` never blocks `--timeout`, and subagent `approval_decision`
    //    (`origin` non-empty) closes an open local prompt immediately!
    stdout.length = 0;
    const fakeIn = new PassThrough();
    const origStdin = Object.getOwnPropertyDescriptor(process, "stdin");
    Object.defineProperty(process, "stdin", { value: fakeIn, configurable: true });
    try {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      server.hangTasks = true;
      const sStallApp = server.addSession({ sessionId: "session-2026-08-25-10-00-00-c0dec005" });
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (init?.method === "POST" && url.includes("/approvals/tc-stall")) {
          return new Promise<Response>(() => {}); // stalled approval POST
        }
        return baseFetch(input, init);
      }) as typeof globalThis.fetch;

      const tcStall = toolCall({
        name: "write_file",
        arguments: '{"path":"stall.txt"}',
        toolCallId: "tc-stall",
      });
      const stallRun = cli([
        "session",
        "input",
        sStallApp.sessionId,
        "-m",
        "stall-approval",
        "--timeout",
        "1",
      ]);
      await vi.waitFor(() => expect(sStallApp.tasks).toHaveLength(1), { interval: 5 });
      server.emitServerEvent(sStallApp.sessionId, { type: "approval_request", toolCall: tcStall });
      await vi.waitFor(() => expect(out()).toContain("[Y/n]"), { interval: 5 });
      fakeIn.write("y\n");
      await vi.advanceTimersByTimeAsync(1000);
      expect(await stallRun).toBe(0);
      expect(out()).toContain("still running");
      vi.useRealTimers();

      // Subagent approval answered elsewhere (`withOrigin(["child-1"], approvalDecision(...))`)!
      stdout.length = 0;
      globalThis.fetch = baseFetch;
      const sChildApp = server.addSession({ sessionId: "session-2026-08-25-10-00-00-c0dec006" });
      const tcChild = withOrigin(
        toolCall({ name: "write_file", arguments: '{"path":"sub.txt"}', toolCallId: "tc-sub" }),
        "child-session-1",
      ) as AmspRecord<ReturnType<typeof toolCall>["payload"]>;
      const childAppRun = cli(["session", "input", sChildApp.sessionId, "-m", "subagent-approval"]);
      await vi.waitFor(() => expect(sChildApp.tasks).toHaveLength(1), { interval: 5 });
      server.emitServerEvent(sChildApp.sessionId, {
        type: "approval_request",
        origin: ["child-session-1"],
        toolCall: tcChild,
      });
      await vi.waitFor(() => expect(out()).toContain("[Y/n]"), { interval: 5 });
      server.emit(
        sChildApp.sessionId,
        withOrigin(approvalDecision("allow", "tc-sub"), "child-session-1"),
      );
      for (const msg of streamedText("done after subagent approval")) {
        server.emit(sChildApp.sessionId, msg);
      }
      sChildApp.status = "idle";
      server.emitServerEvent(sChildApp.sessionId, { type: "task_state", state: "idle" });
      expect(await childAppRun).toBe(0);
      expect(out()).toContain("done after subagent approval");
    } finally {
      vi.useRealTimers();
      fakeIn.destroy();
      if (origStdin) Object.defineProperty(process, "stdin", origStdin);
      globalThis.fetch = baseFetch;
    }

    // 5. Human-readable cut-off diagnostic + incremental resync rendering (no omitted gap, no duplicate prefix).
    stdout.length = 0;
    server.hangTasks = false;
    server.onTask = () => [taskBegin()];
    expect(await cli(["run", "-m", "cut-off-human"])).toBe(1);
    expect(out()).toContain("Task ended unexpectedly before completion.");
  });

  it("guards deferred SIGINT /abort against successor B, tracks fast pre-cursor queued runs, advances cursor across approvals, freezes post-cursor duplicate correlation, and detects repeated steering", async () => {
    const baseFetch = globalThis.fetch;

    // 1. SIGINT during `POST /tasks` when Task A already finished (`idle` buffered) and Task B is `running`
    //    must not dispatch `/abort` against successor Task B.
    const sPostDone = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f10001",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sPostDone.sessionId}/tasks`)) {
        // Task A runs and finishes, then Task B starts — all buffered before POST resolves + SIGINT fires!
        server.emitServerEvent(sPostDone.sessionId, { type: "task_state", state: "running" });
        server.emit(sPostDone.sessionId, taskBegin());
        server.emit(sPostDone.sessionId, userText("task-A"));
        server.emit(sPostDone.sessionId, assistantText("A completed cleanly"));
        server.emit(sPostDone.sessionId, taskEnd());
        server.emitServerEvent(sPostDone.sessionId, { type: "task_state", state: "idle" });
        // Successor Task B begins immediately!
        sPostDone.status = "running";
        server.emitServerEvent(sPostDone.sessionId, { type: "task_state", state: "running" });
        server.emit(sPostDone.sessionId, taskBegin());
        server.emit(sPostDone.sessionId, userText("task-B"));
        await new Promise((r) => setTimeout(r, 5));
        process.emit("SIGINT", "SIGINT");
        return new Response(JSON.stringify({ sessionId: sPostDone.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sPostDone.sessionId, "-m", "task-A", "--json"])).toBe(0);
    expect(sPostDone.aborts).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sPostDone.sessionId,
      status: "completed",
      text: "A completed cleanly",
    });
    expect(
      server.requests.some(
        (r) =>
          r.path === `/api/sessions/${sPostDone.sessionId}/messages` &&
          r.search === "?live=run&tailLimit=1",
      ),
    ).toBe(true);

    // 2. Queued follow-up starting and finishing before post-enqueue cursor GET exits 0 (`completed`), not `cancelled`.
    stdout.length = 0;
    const sFastQ = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f10002",
      status: "running",
    });
    server.steerMode = "reject";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sFastQ.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(sFastQ.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "fast-q-id", text: "fast-queued" }],
        });
        server.emitServerEvent(sFastQ.sessionId, {
          type: "task_state",
          state: "idle",
          queued: 1,
          pendingFollowUps: [{ id: "fast-q-id", text: "fast-queued" }],
        });
        server.emitServerEvent(sFastQ.sessionId, {
          type: "task_state",
          state: "running",
          queued: 0,
          pendingFollowUps: [],
        });
        server.emit(sFastQ.sessionId, taskBegin());
        server.emit(sFastQ.sessionId, userText("fast-queued"));
        server.emit(sFastQ.sessionId, assistantText("fast queued reply"));
        server.emit(sFastQ.sessionId, taskEnd());
        sFastQ.status = "idle";
        server.emitServerEvent(sFastQ.sessionId, {
          type: "task_state",
          state: "idle",
          queued: 0,
          pendingFollowUps: [],
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sFastQ.sessionId, "-m", "fast-queued", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sFastQ.sessionId,
      status: "completed",
      text: "fast queued reply",
    });

    // 3. `approval_request` advancing `postCursor` past `task_state` still finalizes `followUpId`
    //    for late Ctrl-C recall, and a later caller queueing `"continue"` after `postCursor` never clobbers `followUpId`.
    stdout.length = 0;
    const deletedIds: string[] = [];
    const sAppCur = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f10003",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sAppCur.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(sAppCur.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "q-before-approval", text: "continue" }],
        });
        // Non-task_state frame advances server.lastEventId (`postCursor`) past the `task_state`!
        server.emitServerEvent(sAppCur.sessionId, {
          type: "approval_request",
          toolCall: toolCall({ name: "bash", arguments: "{}", toolCallId: "tc-cur" }),
        });
        return res;
      }
      if (
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sAppCur.sessionId}/messages`) &&
        sAppCur.followUps.length > 0
      ) {
        const res = await baseFetch(input, init);
        // After postCursor is captured, a SECOND caller queues another `"continue"`!
        queueMicrotask(() => {
          server.emitServerEvent(sAppCur.sessionId, {
            type: "task_state",
            state: "running",
            queued: 2,
            pendingFollowUps: [
              { id: "q-before-approval", text: "continue" },
              { id: "q-after-cursor", text: "continue" },
            ],
          });
          setTimeout(() => process.emit("SIGINT", "SIGINT"), 10);
        });
        return res;
      }
      const delMatch = /\/api\/sessions\/[^/]+\/follow-ups\/([^/]+)$/.exec(new URL(url).pathname);
      if (init?.method === "DELETE" && delMatch) {
        deletedIds.push(decodeURIComponent(delMatch[1]!));
        return new Response(JSON.stringify({ text: "continue", images: [], files: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sAppCur.sessionId, "-m", "continue", "--json"])).toBe(1);
    expect(deletedIds).toEqual(["q-before-approval"]);
    expect(JSON.parse(out())).toEqual({
      sessionId: sAppCur.sessionId,
      status: "aborted",
      text: "",
    });

    // Late Ctrl-C when NO `pendingFollowUps` frame ever arrives wakes `waitForTaskStart` onto 2s recall timeout (`cancel_unconfirmed`).
    stdout.length = 0;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const sLateInt = server.addSession({
        sessionId: "session-2026-08-25-10-00-00-d2f10004",
        status: "running",
      });
      globalThis.fetch = baseFetch;
      const lateIntPromise = cli([
        "session",
        "input",
        sLateInt.sessionId,
        "-m",
        "unacked-q",
        "--json",
      ]);
      await vi.waitFor(() => expect(sLateInt.followUps).toHaveLength(1), { interval: 5 });
      await vi.advanceTimersByTimeAsync(20);
      process.emit("SIGINT", "SIGINT");
      await vi.advanceTimersByTimeAsync(2100);
      expect(await lateIntPromise).toBe(1);
      expect(JSON.parse(out())).toMatchObject({
        sessionId: sLateInt.sessionId,
        status: "failed",
        error: { code: "cancel_unconfirmed" },
      });
    } finally {
      vi.useRealTimers();
    }

    // 4. Forward run selection after `preAnchor` picks the earlier `"continue"` run (fatal)
    //    even if a later caller's `"continue"` run completed afterwards.
    stdout.length = 0;
    server.steerMode = "accept";
    server.history = [taskBegin(), userText("old"), assistantText("old-reply"), taskEnd()];
    const sForward = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f10005",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sForward.sessionId}/tasks`)) {
        server.history = [
          ...server.history,
          // Our earlier `"continue"` run failed!
          taskBegin(),
          userText("continue"),
          requestBegin(),
          requestEnd("fatal", { errorCode: "auth", errorMessage: "earlier continue failed" }),
          taskEnd(),
          // A later caller's `"continue"` run succeeded!
          taskBegin(),
          userText("continue"),
          assistantText("later continue succeeded"),
          taskEnd(),
        ];
        queueMicrotask(() => {
          server.emitServerEvent(sForward.sessionId, { type: "resync_required" });
          server.emitServerEvent(sForward.sessionId, { type: "task_state", state: "idle" });
        });
        return new Response(JSON.stringify({ sessionId: sForward.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sForward.sessionId, "-m", "continue", "--json"])).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sForward.sessionId,
      status: "failed",
      text: "",
      error: { code: "auth", message: "earlier continue failed" },
    });
    server.history = [];

    // 5. Repeated `"continue"` steering into a Task that already delivered an earlier `"continue"`
    //    before our POST fails with `steering_not_delivered` when the Task finishes before delivering the second one.
    stdout.length = 0;
    const sRepSteer = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f10006",
      status: "running",
    });
    server.liveRun = [
      taskBegin(),
      userText("initial"),
      userText(userSteeringText("continue")),
      assistantText("reply to first continue"),
    ];
    let repPostSeen = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sRepSteer.sessionId}/tasks`)) {
        repPostSeen = true;
        return baseFetch(input, init);
      }
      if (
        repPostSeen &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sRepSteer.sessionId}/messages`)
      ) {
        const res = await baseFetch(input, init);
        queueMicrotask(() => {
          server.emit(sRepSteer.sessionId, taskEnd());
          sRepSteer.status = "idle";
          server.emitServerEvent(sRepSteer.sessionId, { type: "task_state", state: "idle" });
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sRepSteer.sessionId, "-m", "continue", "--json"])).toBe(
      1,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sRepSteer.sessionId,
      status: "failed",
      text: "",
      error: {
        code: "steering_not_delivered",
        message: "The running Task ended before delivering the steering message.",
      },
    });
    server.liveRun = [];
    globalThis.fetch = baseFetch;
  });

  it("surfaces persistent resync 503s, handles skipping-phase resync, prevents post-cursor hydration dupes, hides mid-compaction resync summaries, and continues folded partial_text", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Persistent `503` on resync `GET /messages?live=run` retries at `idle` and reports `status: "failed"`.
    const sResync503 = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f20001",
      status: "idle",
    });
    let resyncPostSeen = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sResync503.sessionId}/tasks`)) {
        resyncPostSeen = true;
        sResync503.status = "running";
        server.emitServerEvent(sResync503.sessionId, { type: "task_state", state: "running" });
        setTimeout(() => {
          server.emitServerEvent(sResync503.sessionId, { type: "resync_required" });
          sResync503.status = "idle";
          server.emitServerEvent(sResync503.sessionId, { type: "task_state", state: "idle" });
        }, 5);
        return new Response(JSON.stringify({ sessionId: sResync503.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        resyncPostSeen &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sResync503.sessionId}/messages`)
      ) {
        return new Response(
          JSON.stringify({ error: { code: "unavailable", message: "503 history store offline" } }),
          { status: 503, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sResync503.sessionId, "-m", "drop-503", "--json"])).toBe(
      1,
    );
    const resync503Out = JSON.parse(out()) as {
      sessionId: string;
      status: string;
      error: { code: string; message: string };
    };
    expect(resync503Out.sessionId).toBe(sResync503.sessionId);
    expect(resync503Out.status).toBe("failed");
    expect(resync503Out.error.code).toBe("unavailable");
    expect(resync503Out.error.message).toContain("503 history store offline");

    // 2. `resync_required` during `watchTask`'s `skippingPhase` (`initialState` predecessor still running)
    //    breaks out of skipping and recovers the watched fatal turn.
    stdout.length = 0;
    const sSkipResync = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f20002",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sSkipResync.sessionId}/tasks`)) {
        // Predecessor turn was buffered running (`userText("pred")`), then resync_required + idle after our fatal turn!
        server.emitServerEvent(sSkipResync.sessionId, { type: "task_state", state: "running" });
        server.emit(sSkipResync.sessionId, taskBegin());
        server.emit(sSkipResync.sessionId, userText("pred"));
        server.history = [
          taskBegin(),
          userText("pred"),
          assistantText("pred ok"),
          taskEnd(),
          taskBegin(),
          userText("our-skip-resync"),
          requestBegin(),
          requestEnd("fatal", { errorCode: "rate_limited", errorMessage: "skip-phase fatal" }),
          taskEnd(),
        ];
        setTimeout(() => {
          server.emitServerEvent(sSkipResync.sessionId, { type: "resync_required" });
          server.emitServerEvent(sSkipResync.sessionId, { type: "task_state", state: "idle" });
        }, 5);
        return new Response(JSON.stringify({ sessionId: sSkipResync.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sSkipResync.sessionId, "-m", "our-skip-resync", "--json"]),
    ).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sSkipResync.sessionId,
      status: "failed",
      text: "",
      error: { code: "rate_limited", message: "skip-phase fatal" },
    });
    server.history = [];

    // 3. `hydrateLiveRunRecords` (`live.omitted > 0`) never prepends records persisted after `live.cursor`.
    stdout.length = 0;
    const steerOrd = userText(userSteeringText("ord-steer"));
    const chunk1 = assistantText("chunk-one");
    const chunk2AfterCursor = assistantText("chunk-two-after-cursor");
    const sHydrateOrder = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f20003",
      status: "running",
    });
    let hydratePostSeen = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        init?.method === "POST" &&
        url.endsWith(`/api/sessions/${sHydrateOrder.sessionId}/tasks`)
      ) {
        hydratePostSeen = true;
        const res = await baseFetch(input, init);
        server.liveRunOmitted = 1;
        server.liveRun = [steerOrd, chunk1];
        return res;
      }
      if (
        hydratePostSeen &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sHydrateOrder.sessionId}/messages`)
      ) {
        const parsed = new URL(url);
        if (parsed.searchParams.get("live") === "run") {
          return baseFetch(input, init);
        }
        // Second GET /messages (unfiltered) already includes `chunk2AfterCursor` written AFTER `live.cursor`,
        // AND SSE will now deliver `chunk2AfterCursor` + `idle`!
        queueMicrotask(() => {
          server.emit(sHydrateOrder.sessionId, chunk2AfterCursor);
          server.emit(sHydrateOrder.sessionId, taskEnd());
          sHydrateOrder.status = "idle";
          server.emitServerEvent(sHydrateOrder.sessionId, { type: "task_state", state: "idle" });
        });
        return new Response(
          JSON.stringify({
            messages: [taskBegin(), userText("first"), steerOrd, chunk1, chunk2AfterCursor],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["session", "input", sHydrateOrder.sessionId, "-m", "ord-steer", "--json"]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sHydrateOrder.sessionId,
      status: "completed",
      text: "chunk-one\nchunk-two-after-cursor",
    });
    server.liveRunOmitted = 0;
    server.liveRun = [];

    // 4. Rendered idle resync starting mid-compaction hides the internal summary (`tailCount`),
    //    and running resync continues a folded `partial_text` start without printing `"hel"` twice.
    stdout.length = 0;
    const compBegin = compactionBegin({
      reason: "context",
      mode: "summarize",
      context: 90_000,
      turns: 2,
    });
    const tBegin = taskBegin();
    const uMidPrompt = userText("mid-comp-render");
    const sMidCompRender = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f20004",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        init?.method === "POST" &&
        url.endsWith(`/api/sessions/${sMidCompRender.sessionId}/tasks`)
      ) {
        server.emitServerEvent(sMidCompRender.sessionId, { type: "task_state", state: "running" });
        server.emit(sMidCompRender.sessionId, tBegin);
        server.emit(sMidCompRender.sessionId, uMidPrompt);
        server.emit(sMidCompRender.sessionId, compBegin);
        server.history = [
          tBegin,
          uMidPrompt,
          compBegin,
          assistantText("[summary]hidden internal summary[/summary]"),
          compactionEnd({ reason: "context", mode: "summarize", status: "completed" }),
          assistantText("visible post-compaction answer"),
          taskEnd(),
        ];
        setTimeout(() => {
          server.emitServerEvent(sMidCompRender.sessionId, { type: "resync_required" });
          server.emitServerEvent(sMidCompRender.sessionId, { type: "task_state", state: "idle" });
        }, 5);
        return new Response(JSON.stringify({ sessionId: sMidCompRender.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sMidCompRender.sessionId, "-m", "mid-comp-render"])).toBe(
      0,
    );
    expect(out()).toContain("visible post-compaction answer");
    expect(out()).not.toContain("hidden internal summary");
    server.history = [];

    // Folded `partial_text` delta continuation across running `resync_required`.
    stdout.length = 0;
    const pStart = partialText("start");
    const foldedHello: AmspRecord = {
      ...pStart,
      payload: { ...pStart.payload, text: "hello" },
    };
    const sFolded = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-d2f20005",
      status: "idle",
    });
    let foldedPostSeen = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sFolded.sessionId}/tasks`)) {
        foldedPostSeen = true;
        sFolded.status = "running";
        server.emitServerEvent(sFolded.sessionId, { type: "task_state", state: "running" });
        const tB = taskBegin();
        const uFold = userText("fold-test");
        server.emit(sFolded.sessionId, tB);
        server.emit(sFolded.sessionId, uFold);
        server.emit(sFolded.sessionId, pStart);
        server.emit(sFolded.sessionId, partialText("delta", "hel"));
        server.liveRun = [tB, uFold, foldedHello];
        setTimeout(() => {
          server.emitServerEvent(sFolded.sessionId, { type: "resync_required" });
        }, 5);
        return new Response(JSON.stringify({ sessionId: sFolded.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        foldedPostSeen &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sFolded.sessionId}/messages`)
      ) {
        const res = await baseFetch(input, init);
        queueMicrotask(() => {
          server.emit(sFolded.sessionId, partialText("delta", "!"));
          server.emit(sFolded.sessionId, partialText("stop"));
          server.emit(sFolded.sessionId, assistantText("hello!"));
          server.emit(sFolded.sessionId, taskEnd());
          sFolded.status = "idle";
          server.emitServerEvent(sFolded.sessionId, { type: "task_state", state: "idle" });
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sFolded.sessionId, "-m", "fold-test"])).toBe(0);
    expect(out()).toContain("hel\n");
    expect(out()).toContain("lo!");
    expect(out()).not.toContain("helhello");
    expect(out()).not.toContain("hello!");
    server.liveRun = [];
    globalThis.fetch = baseFetch;
  });

  it("scopes parent/child duplicate approval IDs, prints failed approval POSTs, cancels transport signals, and normalizes --goal objectives", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Parent + child approvals with identical `tool_call_id` both prompt,
    //    and failed approval POST prints diagnostic.
    stdout.length = 0;
    stderr.length = 0;
    const fakeIn = new PassThrough();
    const origStdin = Object.getOwnPropertyDescriptor(process, "stdin");
    Object.defineProperty(process, "stdin", { value: fakeIn, configurable: true });
    try {
      const approvalPosts: string[] = [];
      const sDupApp = server.addSession({ sessionId: "session-2026-08-25-10-00-00-d2f20006" });
      server.hangTasks = true;
      let failNextApproval = false;
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (
          init?.method === "POST" &&
          url.includes(`/api/sessions/${sDupApp.sessionId}/approvals/`)
        ) {
          approvalPosts.push(url);
          if (failNextApproval) {
            return new Response(
              JSON.stringify({ error: { code: "internal", message: "approval store down" } }),
              { status: 500, headers: { "content-type": "application/json" } },
            );
          }
        }
        return baseFetch(input, init);
      }) as typeof globalThis.fetch;

      const dupAppRun = cli(["session", "input", sDupApp.sessionId, "-m", "dup-approval"]);
      await vi.waitFor(() => expect(sDupApp.tasks).toHaveLength(1), { interval: 5 });

      const parentTc = toolCall({
        name: "bash",
        arguments: '{"cmd":"echo 1"}',
        toolCallId: "same-id",
      });
      const childTc = withOrigin(
        toolCall({ name: "bash", arguments: '{"cmd":"echo 2"}', toolCallId: "same-id" }),
        "child-origin-1",
      ) as AmspRecord<ReturnType<typeof toolCall>["payload"]>;

      server.emitServerEvent(sDupApp.sessionId, { type: "approval_request", toolCall: parentTc });
      server.emitServerEvent(sDupApp.sessionId, {
        type: "approval_request",
        origin: ["child-origin-1"],
        toolCall: childTc,
      });
      const promptCount = () => out().split("[Y/n]").length - 1;
      await vi.waitFor(() => expect(promptCount()).toBe(1), { interval: 5 });
      fakeIn.write("y\n");
      await vi.waitFor(() => expect(approvalPosts).toHaveLength(1), { interval: 5 });
      await vi.waitFor(() => expect(promptCount()).toBe(2), { interval: 5 });
      fakeIn.write("y\n");
      await vi.waitFor(() => expect(approvalPosts).toHaveLength(2), { interval: 5 });

      // Failed approval POST (2x 500) surfaces diagnostic to stderr!
      failNextApproval = true;
      const failTc = toolCall({
        name: "bash",
        arguments: '{"cmd":"echo 3"}',
        toolCallId: "fail-id",
      });
      server.emitServerEvent(sDupApp.sessionId, { type: "approval_request", toolCall: failTc });
      await vi.waitFor(() => expect(promptCount()).toBe(3), { interval: 5 });
      fakeIn.write("y\n");
      await vi.waitFor(() => expect(out()).toContain("approval store down"), { interval: 5 });

      sDupApp.status = "idle";
      server.emitServerEvent(sDupApp.sessionId, { type: "task_state", state: "idle" });
      expect(await dupAppRun).toBe(0);
    } finally {
      server.hangTasks = false;
      fakeIn.destroy();
      if (origStdin) Object.defineProperty(process, "stdin", origStdin);
      globalThis.fetch = baseFetch;
    }

    // 2. Transport `AbortSignal` is aborted immediately on pre-POST Ctrl-C and on `--timeout`.
    stdout.length = 0;
    let prePostSignal: AbortSignal | undefined;
    const sCancelSig = server.addSession({ sessionId: "session-2026-08-25-10-00-00-d2f20007" });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sCancelSig.sessionId}/messages?live=run&tailLimit=1`)
      ) {
        prePostSignal = init?.signal ?? undefined;
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 5);
        return new Promise<Response>(() => {});
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["session", "input", sCancelSig.sessionId, "-m", "pre-cancel", "--json"]),
    ).toBe(1);
    expect(prePostSignal?.aborted).toBe(true);
    expect(sCancelSig.tasks).toHaveLength(0);

    // 3. `--timeout` aborts stalled `/goal` signal, and trimmed `/goal` objective matches padded `-m`.
    stdout.length = 0;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if ((init?.method ?? "GET") === "GET" && url.endsWith("/goal")) {
        return new Response(
          JSON.stringify({
            goal: {
              objective: "padded-goal",
              status: "complete",
              budget: 100_000,
              used: 150,
              rounds: 1,
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;
    server.onTask = () => [assistantText("padded goal done")];
    expect(await cli(["run", "--goal", "100k", "-m", "  padded-goal  ", "--json"])).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      status: "complete",
      text: "padded goal done",
    });

    // Stalled `/goal` GET has its `AbortSignal` aborted immediately when `--timeout` expires!
    stdout.length = 0;
    let goalAbortSignal: AbortSignal | undefined;
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if ((init?.method ?? "GET") === "GET" && url.endsWith("/goal")) {
          goalAbortSignal = init?.signal ?? undefined;
          return new Promise<Response>(() => {});
        }
        return baseFetch(input, init);
      }) as typeof globalThis.fetch;
      const goalTimeoutRun = cli([
        "run",
        "--goal",
        "100k",
        "-m",
        "stall-goal",
        "--timeout",
        "1",
        "--json",
      ]);
      await vi.waitFor(() => expect(goalAbortSignal).toBeDefined(), { interval: 5 });
      await vi.advanceTimersByTimeAsync(1100);
      expect(await goalTimeoutRun).toBe(0);
      expect(goalAbortSignal?.aborted).toBe(true);
    } finally {
      vi.useRealTimers();
      globalThis.fetch = baseFetch;
    }
  });

  it("protects post-reconnect queue recalls, fails ambiguous follow-up launches, bridges subscriber cursor gaps, honors page.before and returnedSteering IDs, avoids double-counting or erasing steers, and aborts on post-steer Ctrl-C", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Ctrl-C after `resync_required` before original enqueue was correlated never deletes another caller's item.
    const deletedAfterResync: string[] = [];
    const sReconnQ = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c10001",
      status: "running",
    });
    server.steerMode = "reject";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sReconnQ.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        setTimeout(() => {
          server.emitServerEvent(sReconnQ.sessionId, { type: "resync_required" });
          server.emitServerEvent(sReconnQ.sessionId, {
            type: "task_state",
            state: "running",
            queued: 1,
            pendingFollowUps: [{ id: "stranger-after-resync", text: "continue" }],
          });
          setTimeout(() => process.emit("SIGINT", "SIGINT"), 10);
        }, 5);
        return res;
      }
      const delMatch = /\/api\/sessions\/[^/]+\/follow-ups\/([^/]+)$/.exec(new URL(url).pathname);
      if (init?.method === "DELETE" && delMatch) {
        deletedAfterResync.push(decodeURIComponent(delMatch[1]!));
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sReconnQ.sessionId, "-m", "continue", "--json"])).toBe(1);
    expect(deletedAfterResync).toEqual([]);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sReconnQ.sessionId,
      status: "failed",
      error: { code: "cancel_unconfirmed" },
    });

    // 2. Two identical queued inputs (`A` and `B`) before `postCursor` fail with `ambiguous_follow_up`
    //    when `A` starts (never skipping `A`'s failure to report `B`'s success).
    stdout.length = 0;
    const sAmbLaunch = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c10002",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sAmbLaunch.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(sAmbLaunch.sessionId, {
          type: "task_state",
          state: "running",
          queued: 2,
          pendingFollowUps: [
            { id: "amb-A", text: "continue" },
            { id: "amb-B", text: "continue" },
          ],
        });
        setTimeout(() => {
          server.emitServerEvent(sAmbLaunch.sessionId, {
            type: "task_state",
            state: "idle",
            queued: 2,
            pendingFollowUps: [
              { id: "amb-A", text: "continue" },
              { id: "amb-B", text: "continue" },
            ],
          });
          server.emitServerEvent(sAmbLaunch.sessionId, {
            type: "task_state",
            state: "running",
            queued: 1,
            pendingFollowUps: [{ id: "amb-B", text: "continue" }],
          });
        }, 5);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sAmbLaunch.sessionId, "-m", "continue", "--json"])).toBe(
      1,
    );
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sAmbLaunch.sessionId,
      status: "failed",
      error: { code: "ambiguous_follow_up" },
    });

    // 3. Another subscriber connecting between enqueue broadcast and `postCursor` GET advances channel cursor;
    //    Ctrl-C probes fresh `/stream` snapshot and still recalls our uniquely identified item.
    stdout.length = 0;
    const deletedGap: string[] = [];
    const sSubGap = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c10003",
      status: "running",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sSubGap.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(sSubGap.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "sub-gap-id", text: "gap-msg" }],
        });
        // Simulate another session/subscriber advancing `server.lastEventId` without emitting to `sSubGap`!
        const otherSession = server.addSession({ status: "idle" });
        server.emitServerEvent(otherSession.sessionId, { type: "task_state", state: "idle" });
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 15);
        return res;
      }
      const delMatch = /\/api\/sessions\/[^/]+\/follow-ups\/([^/]+)$/.exec(new URL(url).pathname);
      if (init?.method === "DELETE" && delMatch) {
        deletedGap.push(decodeURIComponent(delMatch[1]!));
        return new Response(JSON.stringify({ text: "gap-msg", images: [], files: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sSubGap.sessionId, "-m", "gap-msg", "--json"])).toBe(1);
    expect(deletedGap).toEqual(["sub-gap-id"]);
    expect(JSON.parse(out())).toEqual({
      sessionId: sSubGap.sessionId,
      status: "aborted",
      text: "",
    });

    // 4. `tailLimit=1` returning `messages: []` with `page.before = "1:4"` (`earlierTurns: 1`) during an active run
    //    uses `page.before` so an older `"continue"` task's answer is never returned early.
    stdout.length = 0;
    server.steerMode = "accept";
    const sPageBefore = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c10004",
      status: "running",
    });
    let pageBeforePosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sPageBefore.sessionId}/messages`)
      ) {
        const parsed = new URL(url);
        if (!pageBeforePosted && parsed.searchParams.get("tailLimit") === "1") {
          return new Response(
            JSON.stringify({
              messages: [],
              page: {
                before: "1:4",
                earlierTurns: 1,
                units: 1,
                prior: {
                  subagentTokens: 0,
                  elapsedMs: 0,
                  apiMs: 0,
                  toolMs: 0,
                  sessionTokens: 0,
                  contextTokens: 0,
                },
              },
              live: {
                cursor: server.lastEventId,
                status: "running",
                fragments: [],
                records: [
                  { ...taskBegin(), tracePosition: { fileIndex: 1, ordinal: 4 } },
                  { ...userText("active-prompt"), tracePosition: { fileIndex: 1, ordinal: 5 } },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        if (pageBeforePosted) {
          queueMicrotask(() => {
            server.emit(sPageBefore.sessionId, userText(userSteeringText("continue")));
            server.emit(sPageBefore.sessionId, assistantText("new steered answer"));
            server.emit(sPageBefore.sessionId, taskEnd());
            sPageBefore.status = "idle";
            server.emitServerEvent(sPageBefore.sessionId, { type: "task_state", state: "idle" });
          });
          return new Response(
            JSON.stringify({
              messages: [
                { ...taskBegin(), tracePosition: { fileIndex: 1, ordinal: 0 } },
                {
                  ...userText(userSteeringText("continue")),
                  tracePosition: { fileIndex: 1, ordinal: 1 },
                },
                {
                  ...assistantText("OLD stale answer"),
                  tracePosition: { fileIndex: 1, ordinal: 2 },
                },
                { ...taskEnd(), tracePosition: { fileIndex: 1, ordinal: 3 } },
              ],
              live: {
                cursor: server.lastEventId,
                status: "running",
                fragments: [],
                records: [
                  { ...taskBegin(), tracePosition: { fileIndex: 1, ordinal: 4 } },
                  { ...userText("active-prompt"), tracePosition: { fileIndex: 1, ordinal: 5 } },
                ],
              },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
      }
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sPageBefore.sessionId}/tasks`)) {
        pageBeforePosted = true;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sPageBefore.sessionId, "-m", "continue", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sPageBefore.sessionId,
      status: "completed",
      text: "new steered answer",
    });

    // 5, 6, 7. Stale `returnedSteering` IDs do not fail a newly delivered steer; an earlier steer pending at
    //    `waitReady` and delivered before `capturePrePostAnchor` is counted once (`minSteeringCount = 2`);
    //    and a third caller's later `"continue"` steer does not erase our collected reply!
    stdout.length = 0;
    const sSteerCombo = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c10005",
      status: "running",
    });
    let comboPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        (init?.method ?? "GET") === "GET" &&
        url.endsWith(`/api/sessions/${sSteerCombo.sessionId}/stream`)
      ) {
        const res = await baseFetch(input, init);
        // Right after initial `/stream` snapshot, emit an old `returnedSteering` ID + earlier pending `"continue"`,
        // and then deliver that earlier `"continue"` BEFORE `capturePrePostAnchor` finishes!
        server.emitServerEvent(sSteerCombo.sessionId, {
          type: "task_state",
          state: "running",
          pendingSteering: [{ id: "earlier-st", text: "continue" }],
          returnedSteering: [{ id: "stale-ret-id", text: "continue" }],
        });
        server.emit(sSteerCombo.sessionId, userText(userSteeringText("continue")));
        server.emitServerEvent(sSteerCombo.sessionId, {
          type: "task_state",
          state: "running",
          pendingSteering: [],
          returnedSteering: [{ id: "stale-ret-id", text: "continue" }],
        });
        server.liveRun = [
          taskBegin(),
          userText("initial"),
          userText(userSteeringText("continue")),
          assistantText("first steer reply"),
        ];
        return res;
      }
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sSteerCombo.sessionId}/tasks`)) {
        comboPosted = true;
        return baseFetch(input, init);
      }
      if (
        comboPosted &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sSteerCombo.sessionId}/messages`)
      ) {
        const res = await baseFetch(input, init);
        queueMicrotask(() => {
          // Deliver OUR (2nd) `"continue"` -> reply -> 3rd caller's `"continue"` -> reply -> idle with stale returnedSteering!
          server.emit(sSteerCombo.sessionId, userText(userSteeringText("continue")));
          server.emit(sSteerCombo.sessionId, assistantText("our second reply"));
          server.emit(sSteerCombo.sessionId, userText(userSteeringText("continue")));
          server.emit(sSteerCombo.sessionId, assistantText("third reply"));
          server.emit(sSteerCombo.sessionId, taskEnd());
          sSteerCombo.status = "idle";
          server.emitServerEvent(sSteerCombo.sessionId, {
            type: "task_state",
            state: "idle",
            returnedSteering: [{ id: "stale-ret-id", text: "continue" }],
          });
        });
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sSteerCombo.sessionId, "-m", "continue", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sSteerCombo.sessionId,
      status: "completed",
      text: "our second reply\nthird reply",
    });
    server.liveRun = [];

    // 8. Ctrl-C during a stalled post-steer `GET /messages?live=run` dispatches `/abort` and exits 1 (`aborted`).
    stdout.length = 0;
    const sSteerInt = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c10006",
      status: "running",
    });
    let steerIntPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sSteerInt.sessionId}/tasks`)) {
        steerIntPosted = true;
        return baseFetch(input, init);
      }
      if (
        steerIntPosted &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sSteerInt.sessionId}/messages?live=run`)
      ) {
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 5);
        return new Promise<Response>(() => {});
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli([
        "session",
        "input",
        sSteerInt.sessionId,
        "-m",
        "interrupt-steer",
        "--timeout",
        "1",
        "--json",
      ]),
    ).toBe(1);
    expect(sSteerInt.aborts).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sSteerInt.sessionId,
      status: "aborted",
      text: "",
    });
    globalThis.fetch = baseFetch;
  });

  it("handles tracePosition.fileIndex shard rotation, pre-running resync 503s, side-effect-free hasBufferedIdle, direct-start pending child approvals, and child partial_text resyncs", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Shard rotation (`fileIndex: 1, ordinal: 99` -> `fileIndex: 2, ordinal: 0..3`) preserves shard 2's completed run.
    const sShard = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c20001",
      status: "idle",
    });
    let shardPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sShard.sessionId}/messages`)
      ) {
        if (!shardPosted) {
          return new Response(
            JSON.stringify({
              messages: [{ ...taskEnd(), tracePosition: { fileIndex: 1, ordinal: 99 } }],
              page: {
                earlierTurns: 5,
                units: 1,
                prior: {
                  subagentTokens: 0,
                  elapsedMs: 0,
                  apiMs: 0,
                  toolMs: 0,
                  sessionTokens: 0,
                  contextTokens: 0,
                },
              },
              live: { cursor: server.lastEventId, status: "idle", fragments: [], records: [] },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          );
        }
        return new Response(
          JSON.stringify({
            messages: [
              { ...taskEnd(), tracePosition: { fileIndex: 1, ordinal: 99 } },
              { ...taskBegin(), tracePosition: { fileIndex: 2, ordinal: 0 } },
              { ...userText("shard-2-prompt"), tracePosition: { fileIndex: 2, ordinal: 1 } },
              { ...assistantText("shard 2 reply"), tracePosition: { fileIndex: 2, ordinal: 2 } },
              { ...taskEnd(), tracePosition: { fileIndex: 2, ordinal: 3 } },
            ],
            live: { cursor: server.lastEventId, status: "idle", fragments: [], records: [] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sShard.sessionId}/tasks`)) {
        shardPosted = true;
        queueMicrotask(() => {
          server.emitServerEvent(sShard.sessionId, { type: "resync_required" });
          server.emitServerEvent(sShard.sessionId, { type: "task_state", state: "idle" });
        });
        return new Response(JSON.stringify({ sessionId: sShard.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sShard.sessionId, "-m", "shard-2-prompt", "--json"]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sShard.sessionId,
      status: "completed",
      text: "shard 2 reply",
    });

    // 2. Persistent `503` on resync `GET /messages?live=run` BEFORE the first `running` frame (`waitForTaskStart`)
    //    exits 1 (`status: "failed"`) when reconnect snapshot is `idle` instead of hanging forever.
    stdout.length = 0;
    const sPreRun503 = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c20002",
      status: "idle",
    });
    let preRunPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sPreRun503.sessionId}/tasks`)) {
        preRunPosted = true;
        queueMicrotask(() => {
          server.emitServerEvent(sPreRun503.sessionId, { type: "resync_required" });
          server.emitServerEvent(sPreRun503.sessionId, { type: "task_state", state: "idle" });
        });
        return new Response(JSON.stringify({ sessionId: sPreRun503.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        preRunPosted &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sPreRun503.sessionId}/messages`)
      ) {
        return new Response(
          JSON.stringify({ error: { code: "unavailable", message: "pre-run 503" } }),
          { status: 503, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sPreRun503.sessionId, "-m", "pre-run-503", "--json"]),
    ).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sPreRun503.sessionId,
      status: "failed",
      error: { code: "unavailable" },
    });

    // 3. `hasBufferedIdle()` does NOT clear `skipThrough` cursor when inspecting buffered frames during queued resync recovery.
    stdout.length = 0;
    const sNoDup = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-e3c20003",
      status: "running",
    });
    server.steerMode = "reject";
    let noDupPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sNoDup.sessionId}/tasks`)) {
        noDupPosted = true;
        const res = await baseFetch(input, init);
        setTimeout(() => {
          server.emitServerEvent(sNoDup.sessionId, { type: "resync_required" });
          server.emitServerEvent(sNoDup.sessionId, {
            type: "task_state",
            state: "running",
            queued: 0,
          });
        }, 5);
        return res;
      }
      if (
        noDupPosted &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sNoDup.sessionId}/messages?live=run`) &&
        !url.includes("tailLimit=1")
      ) {
        // Emit `once only` BEFORE `live.cursor` AND `idle` AFTER `live.cursor` while GET is in flight!
        const tB = taskBegin();
        const uQ = userText("q-nodup");
        const ans = assistantText("once only");
        server.emit(sNoDup.sessionId, tB);
        server.emit(sNoDup.sessionId, uQ);
        server.emit(sNoDup.sessionId, ans);
        const snapCursor = server.lastEventId;
        server.emit(sNoDup.sessionId, taskEnd());
        sNoDup.status = "idle";
        server.emitServerEvent(sNoDup.sessionId, { type: "task_state", state: "idle" });
        return new Response(
          JSON.stringify({
            messages: [],
            live: {
              cursor: snapCursor,
              status: "running",
              fragments: [],
              records: [tB, uQ, ans],
            },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sNoDup.sessionId, "-m", "q-nodup", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sNoDup.sessionId,
      status: "completed",
      text: "once only",
    });

    // 4. Direct task start on an idle parent with a pending background child approval prompts and posts the decision,
    //    AND child `partial_text` across `resync_required` never leaks onto the parent terminal!
    stdout.length = 0;
    server.steerMode = "accept";
    const fakeIn = new PassThrough();
    const origStdin = Object.getOwnPropertyDescriptor(process, "stdin");
    Object.defineProperty(process, "stdin", { value: fakeIn, configurable: true });
    try {
      const directChildApprovals: string[] = [];
      server.onApproval = (_s, id) => {
        directChildApprovals.push(id);
      };
      const sDirectChild = server.addSession({
        sessionId: "session-2026-08-25-10-00-00-e3c20004",
        status: "idle",
      });
      const preChildTc = withOrigin(
        toolCall({ name: "bash", arguments: '{"cmd":"pwd"}', toolCallId: "pre-child-tc" }),
        "bg-sub-1",
      ) as AmspRecord<ReturnType<typeof toolCall>["payload"]>;
      const childPartialStart = withOrigin(partialText("start"), "bg-sub-1") as AmspRecord<
        ReturnType<typeof partialText>["payload"]
      >;
      const childPartialFolded: AmspRecord = {
        ...childPartialStart,
        payload: { ...childPartialStart.payload, text: "SECRET_CHILD_PARTIAL" },
      };

      let directPosted = false;
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        if (
          (init?.method ?? "GET") === "GET" &&
          url.endsWith(`/api/sessions/${sDirectChild.sessionId}/stream`)
        ) {
          const res = await baseFetch(input, init);
          // Idle parent already has a background child waiting on approval before `POST /tasks`!
          server.emitServerEvent(sDirectChild.sessionId, {
            type: "approval_request",
            origin: ["bg-sub-1"],
            toolCall: preChildTc,
          });
          return res;
        }
        if (
          init?.method === "POST" &&
          url.endsWith(`/api/sessions/${sDirectChild.sessionId}/tasks`)
        ) {
          directPosted = true;
          sDirectChild.status = "running";
          server.emitServerEvent(sDirectChild.sessionId, { type: "task_state", state: "running" });
          const tB = taskBegin();
          const uP = userText("direct-with-child");
          server.emit(sDirectChild.sessionId, tB);
          server.emit(sDirectChild.sessionId, uP);
          server.emit(sDirectChild.sessionId, childPartialStart);
          server.liveRun = [tB, uP, childPartialFolded];
          setTimeout(() => {
            server.emitServerEvent(sDirectChild.sessionId, { type: "resync_required" });
          }, 15);
          return new Response(JSON.stringify({ sessionId: sDirectChild.sessionId }), {
            status: 202,
            headers: { "content-type": "application/json" },
          });
        }
        if (
          directPosted &&
          (init?.method ?? "GET") === "GET" &&
          url.includes(`/api/sessions/${sDirectChild.sessionId}/messages?live=run`)
        ) {
          const res = await baseFetch(input, init);
          queueMicrotask(() => {
            for (const m of streamedText("parent visible reply")) {
              server.emit(sDirectChild.sessionId, m);
            }
            server.emit(sDirectChild.sessionId, taskEnd());
            sDirectChild.status = "idle";
            server.emitServerEvent(sDirectChild.sessionId, { type: "task_state", state: "idle" });
          });
          return res;
        }
        return baseFetch(input, init);
      }) as typeof globalThis.fetch;

      const directPromise = cli([
        "run",
        "--session",
        sDirectChild.sessionId,
        "-m",
        "direct-with-child",
      ]);
      await vi.waitFor(() => expect(out()).toContain("[Y/n]"), { interval: 5 });
      fakeIn.write("y\n");
      await vi.waitFor(() => expect(directChildApprovals).toEqual(["pre-child-tc"]), {
        interval: 5,
      });
      expect(await directPromise).toBe(0);
      expect(out()).toContain("parent visible reply");
      expect(out()).not.toContain("SECRET_CHILD_PARTIAL");
    } finally {
      server.onApproval = null;
      server.liveRun = [];
      fakeIn.destroy();
      if (origStdin) Object.defineProperty(process, "stdin", origStdin);
      globalThis.fetch = baseFetch;
    }
  });

  it("isolates rebroadcast predecessor frames, observed-anchor resyncs, paged post-task_begin slices, withdrawn pending steers, failed anchors, idle replacement GET failures, and stalled HTTP requests", async () => {
    const baseFetch = globalThis.fetch;

    // 1. Predecessor rebroadcast `running` frame before our prompt's echo arrives must not select predecessor.
    stdout.length = 0;
    const sReb = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0401",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sReb.sessionId}/tasks`)) {
        // Predecessor started, rebroadcast `running` mid-run, failed, and went `idle` before our prompt echoed!
        server.emitServerEvent(sReb.sessionId, { type: "task_state", state: "running" });
        server.emit(sReb.sessionId, taskBegin());
        server.emit(sReb.sessionId, userText("other-caller"));
        server.emit(sReb.sessionId, requestBegin());
        server.emitServerEvent(sReb.sessionId, {
          type: "task_state",
          state: "running",
          contextWindow: 4096,
        });
        server.emit(sReb.sessionId, assistantText("predecessor output"));
        server.emit(
          sReb.sessionId,
          requestEnd("fatal", { errorCode: "network", errorMessage: "pred failed" }),
        );
        server.emit(sReb.sessionId, taskEnd());
        server.emitServerEvent(sReb.sessionId, { type: "task_state", state: "idle" });
        setTimeout(() => {
          server.emitServerEvent(sReb.sessionId, { type: "task_state", state: "running" });
          server.emit(sReb.sessionId, taskBegin());
          server.emit(sReb.sessionId, userText("my-prompt"));
          server.emit(sReb.sessionId, assistantText("my clean output"));
          server.emit(sReb.sessionId, taskEnd());
          server.emitServerEvent(sReb.sessionId, { type: "task_state", state: "idle" });
        }, 15);
        return new Response(JSON.stringify({ sessionId: sReb.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sReb.sessionId, "-m", "my-prompt", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sReb.sessionId,
      status: "completed",
      text: "my clean output",
    });

    // 2. Observed run anchor + Ctrl-C during resync GET when our failed run already completed and a
    //    same-prompt successor is running: keeps our failed verdict (exit 1) AND never aborts successor!
    stdout.length = 0;
    const sObs = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0402",
      status: "idle",
    });
    const ourBegin = taskBegin();
    const ourUser = userText("same-prompt");
    let obsPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sObs.sessionId}/tasks`)) {
        obsPosted = true;
        sObs.status = "running";
        server.emitServerEvent(sObs.sessionId, { type: "task_state", state: "running" });
        server.emit(sObs.sessionId, ourBegin);
        server.emit(sObs.sessionId, ourUser);
        setTimeout(() => {
          // Our task failed and successor started with the exact same prompt across a resync!
          server.history = [
            ourBegin,
            ourUser,
            requestEnd("fatal", { errorCode: "auth", errorMessage: "bad key" }),
            taskEnd(),
          ];
          server.liveRun = [taskBegin(), userText("same-prompt"), assistantText("successor ok")];
          server.emitServerEvent(sObs.sessionId, { type: "resync_required" });
          server.emitServerEvent(sObs.sessionId, { type: "task_state", state: "idle" });
          server.emitServerEvent(sObs.sessionId, { type: "task_state", state: "running" });
        }, 15);
        return new Response(JSON.stringify({ sessionId: sObs.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        obsPosted &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sObs.sessionId}/messages?live=run`) &&
        !url.includes("tailLimit=1")
      ) {
        process.emit("SIGINT", "SIGINT");
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sObs.sessionId, "-m", "same-prompt", "--json"])).toBe(1);
    expect(sObs.aborts).toBe(0);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sObs.sessionId,
      status: "failed",
      error: { code: "auth" },
    });
    server.history = [];
    server.liveRun = [];

    // 3. Live resync recovery marks restored input seen (no hang on next record + `idle`) AND
    //    tail-paged history starting at `user` (after `task_begin`) before a successor's `task_begin`
    //    preserves the target run.
    stdout.length = 0;
    const sLiveRestore = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0403",
      status: "idle",
    });
    let lrPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (
        init?.method === "POST" &&
        url.endsWith(`/api/sessions/${sLiveRestore.sessionId}/tasks`)
      ) {
        lrPosted = true;
        sLiveRestore.status = "running";
        server.liveRun = [taskBegin(), userText("restored-input")];
        server.emitServerEvent(sLiveRestore.sessionId, { type: "task_state", state: "running" });
        server.emitServerEvent(sLiveRestore.sessionId, { type: "resync_required" });
        return new Response(JSON.stringify({ sessionId: sLiveRestore.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (
        lrPosted &&
        (init?.method ?? "GET") === "GET" &&
        url.includes(`/api/sessions/${sLiveRestore.sessionId}/messages?live=run`) &&
        !url.includes("tailLimit=1")
      ) {
        const res = await baseFetch(input, init);
        setTimeout(() => {
          server.emit(sLiveRestore.sessionId, requestBegin());
          server.emit(sLiveRestore.sessionId, assistantText("after live restore"));
          server.emit(sLiveRestore.sessionId, taskEnd());
          sLiveRestore.status = "idle";
          server.emitServerEvent(sLiveRestore.sessionId, { type: "task_state", state: "idle" });
        }, 10);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sLiveRestore.sessionId, "-m", "restored-input", "--json"]),
    ).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sLiveRestore.sessionId,
      status: "completed",
      text: "after live restore",
    });
    server.liveRun = [];

    // Tail-paged history starting at `user` (after `task_begin`) followed by a successor `task_begin`.
    stdout.length = 0;
    const sPaged = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0404",
      status: "idle",
    });
    let pagedPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sPaged.sessionId}/tasks`)) {
        pagedPosted = true;
        server.history = [
          userText("paged-target"),
          assistantText("paged target reply"),
          taskEnd(),
          taskBegin(),
          userText("later-turn"),
          assistantText("later reply"),
          taskEnd(),
        ];
        server.emitServerEvent(sPaged.sessionId, { type: "task_state", state: "running" });
        server.emitServerEvent(sPaged.sessionId, { type: "resync_required" });
        return new Response(JSON.stringify({ sessionId: sPaged.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (pagedPosted && url.includes(`/api/sessions/${sPaged.sessionId}/messages`)) {
        return new Response(
          JSON.stringify({
            messages: server.history,
            page: { earlierTurns: 2, units: 2 },
            live: { status: "idle", cursor: "1:99", records: [], fragments: [] },
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["run", "--session", sPaged.sessionId, "-m", "paged-target", "--json"])).toBe(
      0,
    );
    expect(JSON.parse(out())).toEqual({
      sessionId: sPaged.sessionId,
      status: "completed",
      text: "paged target reply",
    });
    server.history = [];

    // 4. Failed pre-submit history GET does not mistake an older successful same-prompt run for a new failed run;
    //    and withdrawn pre-existing pending steer does not fail our delivered steer.
    stdout.length = 0;
    const sFailAnchor = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0405",
      status: "idle",
    });
    const oldSuccess = [
      taskBegin(),
      userText("repeat-me"),
      assistantText("stale historical success"),
      taskEnd(),
    ];
    server.history = [...oldSuccess];
    let faPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (!faPosted && url.includes(`/api/sessions/${sFailAnchor.sessionId}/messages`)) {
        return new Response(JSON.stringify({ error: { code: "unavailable", message: "503" } }), {
          status: 503,
          headers: { "content-type": "application/json" },
        });
      }
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sFailAnchor.sessionId}/tasks`)) {
        faPosted = true;
        server.history = [
          ...oldSuccess,
          taskBegin(),
          userText("repeat-me"),
          requestEnd("fatal", { errorCode: "rate_limited", errorMessage: "429" }),
          taskEnd(),
        ];
        server.emitServerEvent(sFailAnchor.sessionId, { type: "task_state", state: "running" });
        server.emitServerEvent(sFailAnchor.sessionId, { type: "resync_required" });
        return new Response(JSON.stringify({ sessionId: sFailAnchor.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sFailAnchor.sessionId, "-m", "repeat-me", "--json"]),
    ).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sFailAnchor.sessionId,
      status: "failed",
      text: "",
      error: { code: "rate_limited" },
    });
    server.history = [];

    // Withdrawn pre-existing pending steer (`sA` withdrawn, our `sB` delivered and answered).
    stdout.length = 0;
    const sSteerW = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0406",
      status: "running",
    });
    server.steerMode = "accept";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes(`tailLimit=1`) && url.includes(sSteerW.sessionId)) {
        // Pre-existing pending steer `sA` is broadcast right before `drainBeforePost`.
        server.emitServerEvent(sSteerW.sessionId, {
          type: "task_state",
          state: "running",
          pendingSteering: [{ id: "steer-a", text: "focus" }],
        });
      }
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sSteerW.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        // `steer-a` was withdrawn by its caller; only `steer-b` (ours) is delivered!
        setTimeout(() => {
          server.emitServerEvent(sSteerW.sessionId, {
            type: "task_state",
            state: "running",
            pendingSteering: [{ id: "steer-b", text: "focus" }],
          });
          server.emit(sSteerW.sessionId, userText(userSteeringText("focus")));
          server.emitServerEvent(sSteerW.sessionId, {
            type: "task_state",
            state: "running",
            pendingSteering: [],
          });
          server.emit(sSteerW.sessionId, assistantText("steered answer after withdrawal"));
          server.emit(sSteerW.sessionId, taskEnd());
          sSteerW.status = "idle";
          server.emitServerEvent(sSteerW.sessionId, { type: "task_state", state: "idle" });
        }, 15);
        return res;
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sSteerW.sessionId, "-m", "focus", "--json"])).toBe(0);
    expect(JSON.parse(out())).toEqual({
      sessionId: sSteerW.sessionId,
      status: "completed",
      text: "steered answer after withdrawal",
    });

    // 5. Idle replacement session with failing `GET /messages`, stalled `POST /tasks` on Ctrl-C,
    //    and stalled `DELETE /follow-ups/:id` under `--timeout` after Ctrl-C.
    stdout.length = 0;
    const sRepOrig = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0407",
      status: "idle",
    });
    const sRepTarget = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0408",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sRepOrig.sessionId}/tasks`)) {
        return new Response(JSON.stringify({ sessionId: sRepTarget.sessionId }), {
          status: 202,
          headers: { "content-type": "application/json" },
        });
      }
      if (url.includes(`/api/sessions/${sRepTarget.sessionId}/messages`)) {
        return new Response(JSON.stringify({ error: { code: "storage_down", message: "503" } }), {
          status: 503,
          headers: { "content-type": "application/json" },
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sRepOrig.sessionId, "-m", "replaced-idle", "--json"]),
    ).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sRepTarget.sessionId,
      status: "failed",
      error: { code: "storage_down" },
    });

    // Stalled `POST /tasks` exits promptly on Ctrl-C instead of trapping the foreground command.
    stdout.length = 0;
    const sStallPost = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0409",
      status: "idle",
    });
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sStallPost.sessionId}/tasks`)) {
        setTimeout(() => {
          process.emit("SIGINT", "SIGINT");
          process.emit("SIGINT", "SIGINT");
        }, 15);
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli(["run", "--session", sStallPost.sessionId, "-m", "stalled-post", "--json"]),
    ).toBe(1);
    expect(JSON.parse(out())).toEqual({
      sessionId: sStallPost.sessionId,
      status: "aborted",
      text: "",
    });

    // Stalled `DELETE /follow-ups/:id` when `--timeout` expires after Ctrl-C exits 1 (`cancel_unconfirmed`), not 0 (`running`).
    stdout.length = 0;
    const sStallDel = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0410",
      status: "running",
    });
    server.steerMode = "reject";
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sStallDel.sessionId}/tasks`)) {
        const res = await baseFetch(input, init);
        server.emitServerEvent(sStallDel.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "stall-fup-1", text: "queued-stall" }],
        });
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 15);
        return res;
      }
      if (init?.method === "DELETE" && url.includes("/follow-ups/stall-fup-1")) {
        return new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        });
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(
      await cli([
        "session",
        "input",
        sStallDel.sessionId,
        "-m",
        "queued-stall",
        "--timeout",
        "1s",
        "--json",
      ]),
    ).toBe(1);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sStallDel.sessionId,
      status: "failed",
      error: { code: "cancel_unconfirmed" },
    });

    // Failed post-submit cursor read (`503`) with duplicate follow-ups never deletes the other caller's item on Ctrl-C.
    stdout.length = 0;
    const deletedUnconf: string[] = [];
    const sUnconfCur = server.addSession({
      sessionId: "session-2026-08-25-10-00-00-c0de0411",
      status: "running",
    });
    let unconfPosted = false;
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (init?.method === "POST" && url.endsWith(`/api/sessions/${sUnconfCur.sessionId}/tasks`)) {
        unconfPosted = true;
        const res = await baseFetch(input, init);
        server.emitServerEvent(sUnconfCur.sessionId, {
          type: "task_state",
          state: "running",
          queued: 1,
          pendingFollowUps: [{ id: "other-callers-item", text: "dup-cur" }],
        });
        setTimeout(() => process.emit("SIGINT", "SIGINT"), 15);
        return res;
      }
      if (unconfPosted && url.includes(`/api/sessions/${sUnconfCur.sessionId}/messages`)) {
        return new Response(JSON.stringify({ error: { code: "unavailable", message: "503" } }), {
          status: 503,
          headers: { "content-type": "application/json" },
        });
      }
      if (init?.method === "DELETE" && url.includes("/follow-ups/")) {
        deletedUnconf.push(url);
      }
      return baseFetch(input, init);
    }) as typeof globalThis.fetch;

    expect(await cli(["session", "input", sUnconfCur.sessionId, "-m", "dup-cur", "--json"])).toBe(
      1,
    );
    expect(deletedUnconf).toEqual([]);
    expect(JSON.parse(out())).toMatchObject({
      sessionId: sUnconfCur.sessionId,
      status: "failed",
      error: { code: "cancel_unconfirmed" },
    });

    globalThis.fetch = baseFetch;
  });
});
