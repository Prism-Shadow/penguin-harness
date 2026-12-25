/**
 * Incomplete / cut-off tool execution lifecycles across `loadHistory`, `handleReplay`,
 * `task_end`, `onTaskState({ state: "idle" })`, and `endTask`.
 *
 * - Given inactive `loadHistory` (`activeRun: false`) containing a tool call with `start`/`delta`/
 *   `stop` and `task_end` (or no `task_end`) and missing `tool_call_output`, stops all live timers
 *   immediately (still inactive 60s later) and marks the result `aborted` with `elapsedMs: null`.
 * - Given `handleReplay` with an incomplete tool call followed by `onTaskState({ state: "idle" })`,
 *   closes the dangling tool without fabricating elapsed time or success while leaving previously
 *   settled tools intact.
 * - Given `loadHistory(..., { activeRun: true, tail: 3 })` whose tail cutoff omits `tool_call`
 *   (`outputOnly: true`, `callComplete: false`), preserves live metrics during the active run and
 *   closes the `outputOnly` tool cleanly on `endTask()` or `onTaskState({ state: "idle" })`.
 * - Given `loadHistory(..., { activeRun: true })` containing a closed earlier turn (`task_end` with
 *   a missing `tool_call_output`) followed by an active in-flight tool, closes only the earlier
 *   turn's dangling tool while preserving the active run's live timer.
 * - Given nested child and grandchild dangling tools, closes them on inactive `loadHistory` and
 *   stopped `task_state: idle`, while keeping an explicitly running background subagent alive until
 *   it leaves `subagents`.
 */
import { describe, expect, it } from "vitest";
import {
  partialToolCallOutput,
  taskBegin,
  taskEnd,
  toolCall,
  toolCallOutput,
  withOrigin,
} from "@prismshadow/penguin-core";

import { Transcript } from "../src/transcript/index.js";

function at<M extends { timestamp: string }>(ts: string, msg: M): M {
  return { ...msg, timestamp: ts };
}

describe("tool-incomplete — dangling timers on inactive or closed tasks", () => {
  it("closes incomplete history tool calls with missing tool_call_output when activeRun is false", () => {
    let mono = 1_000;
    const tr = new Transcript({ now: () => mono });

    tr.loadHistory(
      [
        at(
          "2026-12-16T00:00:00.100Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 20"}', toolCallId: "t1" }),
        ),
        at(
          "2026-12-16T00:00:00.200Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "t1" }),
        ),
        at(
          "2026-12-16T00:00:00.300Z",
          partialToolCallOutput({ eventType: "delta", output: "hello", toolCallId: "t1" }),
        ),
        at(
          "2026-12-16T00:00:00.450Z",
          partialToolCallOutput({ eventType: "stop", toolCallId: "t1" }),
        ),
        at("2026-12-16T00:00:00.500Z", taskEnd()),
      ],
      { activeRun: false },
    );

    // 60 seconds later: must not stay running, must not fake elapsed or success.
    mono += 60_000;
    expect(tr.hasLiveToolMetrics()).toBe(false);
    expect(tr.findToolCall("t1")?.outputComplete).toBe(true);
    expect(tr.findToolCall("t1")?.outputStatus).toBe("aborted");
    expect(tr.findToolCall("t1")?.executionDurationMs).toBeUndefined();
    expect(tr.getToolMetrics("t1")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });

    // Also closes truncated history without a trailing task_end when activeRun is false.
    tr.loadHistory(
      [
        at(
          "2026-12-16T00:01:00.100Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 20"}', toolCallId: "t2" }),
        ),
        at(
          "2026-12-16T00:01:00.200Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "t2" }),
        ),
        at(
          "2026-12-16T00:01:00.300Z",
          partialToolCallOutput({ eventType: "delta", output: "partial", toolCallId: "t2" }),
        ),
      ],
      { activeRun: false },
    );
    mono += 60_000;
    expect(tr.hasLiveToolMetrics()).toBe(false);
    expect(tr.getToolMetrics("t2")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });
  });

  it("stops dangling replayed tools on onTaskState idle while keeping already-settled tools untouched", () => {
    let mono = 5_000;
    const tr = new Transcript({ now: () => mono });

    tr.handleReplay([
      at(
        "2026-12-16T00:00:00.000Z",
        toolCall({ name: "exec_command", arguments: '{"cmd":"echo ok"}', toolCallId: "done1" }),
      ),
      at(
        "2026-12-16T00:00:00.100Z",
        partialToolCallOutput({ eventType: "start", toolCallId: "done1" }),
      ),
      at(
        "2026-12-16T00:00:00.600Z",
        toolCallOutput({
          output: "ok\n",
          toolCallId: "done1",
          status: "completed",
          command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 3 },
        }),
      ),
      at(
        "2026-12-16T00:00:01.000Z",
        toolCall({
          name: "exec_command",
          arguments: '{"cmd":"sleep 20"}',
          toolCallId: "dangling1",
        }),
      ),
      at(
        "2026-12-16T00:00:01.200Z",
        partialToolCallOutput({ eventType: "start", toolCallId: "dangling1" }),
      ),
      at(
        "2026-12-16T00:00:01.300Z",
        partialToolCallOutput({ eventType: "delta", output: "hello", toolCallId: "dangling1" }),
      ),
      at(
        "2026-12-16T00:00:01.450Z",
        partialToolCallOutput({ eventType: "stop", toolCallId: "dangling1" }),
      ),
    ]);

    expect(tr.hasLiveToolMetrics()).toBe(true);

    tr.onTaskState({ type: "task_state", state: "idle" });
    mono += 60_000;

    expect(tr.hasLiveToolMetrics()).toBe(false);
    expect(tr.getToolMetrics("dangling1")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });
    expect(tr.getToolMetrics("done1")).toMatchObject({
      phase: "exited",
      isLive: false,
      elapsedMs: 500,
      command: { exitCode: 0, signal: null, background: false, rawOutputBytes: 3 },
    });
  });

  it("closes tail-truncated outputOnly tool calls on endTask and onTaskState idle while preserving activeRun", () => {
    let mono = 10_000;
    const records = [
      at(
        "2026-12-16T00:00:00.100Z",
        toolCall({ name: "exec_command", arguments: '{"cmd":"sleep 20"}', toolCallId: "tail1" }),
      ),
      at(
        "2026-12-16T00:00:00.200Z",
        partialToolCallOutput({ eventType: "start", toolCallId: "tail1" }),
      ),
      at(
        "2026-12-16T00:00:00.300Z",
        partialToolCallOutput({ eventType: "delta", output: "hello", toolCallId: "tail1" }),
      ),
      at(
        "2026-12-16T00:00:00.450Z",
        partialToolCallOutput({ eventType: "stop", toolCallId: "tail1" }),
      ),
    ];

    // tail: 3 omits the initial toolCall -> entry is outputOnly: true, callComplete: false.
    const tr = new Transcript({ now: () => mono });
    tr.loadHistory(records, { activeRun: true, tail: 3 });

    const entry = tr.findToolCall("tail1")!;
    expect(entry.outputOnly).toBe(true);
    expect(entry.callComplete).toBe(false);
    expect(tr.hasLiveToolMetrics()).toBe(true);
    expect(tr.getToolMetrics("tail1")?.isLive).toBe(true);

    tr.endTask();
    mono += 60_000;
    expect(tr.hasLiveToolMetrics()).toBe(false);
    expect(entry.outputComplete).toBe(true);
    expect(entry.outputStatus).toBe("aborted");
    expect(entry.executionDurationMs).toBeUndefined();
    expect(tr.getToolMetrics("tail1")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
      lastOutputAgeMs: null,
      rateBytesPerSec: null,
    });

    // Same tail-truncated outputOnly entry closed via onTaskState idle.
    const trIdle = new Transcript({ now: () => mono });
    trIdle.loadHistory(records, { activeRun: true, tail: 3 });
    expect(trIdle.hasLiveToolMetrics()).toBe(true);
    trIdle.onTaskState({ type: "task_state", state: "idle" });
    mono += 60_000;
    expect(trIdle.hasLiveToolMetrics()).toBe(false);
    expect(trIdle.getToolMetrics("tail1")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
    });
  });

  it("closes an earlier task_end dangling tool while preserving a newer activeRun tool", () => {
    let mono = 20_000;
    const tr = new Transcript({ now: () => mono });

    tr.loadHistory(
      [
        at("2026-12-16T00:00:00.000Z", taskBegin()),
        at(
          "2026-12-16T00:00:00.100Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"old"}', toolCallId: "old_cut" }),
        ),
        at(
          "2026-12-16T00:00:00.200Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "old_cut" }),
        ),
        at("2026-12-16T00:00:00.500Z", taskEnd()),
        at("2026-12-16T00:01:00.000Z", taskBegin()),
        at(
          "2026-12-16T00:01:00.100Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"live"}', toolCallId: "cur_run" }),
        ),
        at(
          "2026-12-16T00:01:00.200Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "cur_run" }),
        ),
        at(
          "2026-12-16T00:01:02.200Z",
          partialToolCallOutput({ eventType: "delta", output: "tick", toolCallId: "cur_run" }),
        ),
      ],
      { activeRun: true },
    );

    expect(tr.getToolMetrics("old_cut")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
    });
    expect(tr.getToolMetrics("cur_run")).toMatchObject({
      phase: "running",
      isLive: true,
      elapsedMs: 2_000,
    });
    expect(tr.hasLiveToolMetrics()).toBe(true);

    mono += 1_000;
    expect(tr.getToolMetrics("cur_run")?.elapsedMs).toBe(3_000);

    // Even if the earlier crashed turn omitted task_end, a subsequent task_begin closes its dangling tool.
    const trNoEnd = new Transcript({ now: () => mono });
    trNoEnd.loadHistory(
      [
        at("2026-12-16T00:00:00.000Z", taskBegin()),
        at(
          "2026-12-16T00:00:00.100Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"crashed"}', toolCallId: "crash1" }),
        ),
        at(
          "2026-12-16T00:00:00.200Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "crash1" }),
        ),
        at("2026-12-16T00:01:00.000Z", taskBegin()),
        at(
          "2026-12-16T00:01:00.100Z",
          toolCall({ name: "exec_command", arguments: '{"cmd":"live2"}', toolCallId: "live2" }),
        ),
        at(
          "2026-12-16T00:01:00.200Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "live2" }),
        ),
      ],
      { activeRun: true },
    );
    expect(trNoEnd.getToolMetrics("crash1")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
    });
    expect(trNoEnd.getToolMetrics("live2")?.isLive).toBe(true);
    expect(trNoEnd.hasLiveToolMetrics()).toBe(true);
  });

  it("closes nested child and grandchild dangling tools on inactive history and stopped idle, preserving running background subagents", () => {
    let mono = 30_000;
    const tr = new Transcript({ now: () => mono });

    // Inactive history with dangling parent run_subagent, child tool, and grandchild tool.
    tr.loadHistory(
      [
        at(
          "2026-12-16T00:00:00.000Z",
          toolCall({ name: "run_subagent", arguments: '{"prompt":"work"}', toolCallId: "p_sub" }),
        ),
        at(
          "2026-12-16T00:00:00.100Z",
          partialToolCallOutput({ eventType: "start", toolCallId: "p_sub" }),
        ),
        withOrigin(
          at(
            "2026-12-16T00:00:00.200Z",
            toolCall({ name: "exec_command", arguments: '{"cmd":"child"}', toolCallId: "c_tool" }),
          ),
          "child-1",
        ),
        withOrigin(
          at(
            "2026-12-16T00:00:00.300Z",
            partialToolCallOutput({ eventType: "start", output: "x", toolCallId: "c_tool" }),
          ),
          "child-1",
        ),
        withOrigin(
          withOrigin(
            at(
              "2026-12-16T00:00:00.400Z",
              partialToolCallOutput({ eventType: "start", output: "y", toolCallId: "g_tool" }),
            ),
            "grand-1",
          ),
          "child-1",
        ),
      ],
      { activeRun: false },
    );

    mono += 60_000;
    expect(tr.hasLiveToolMetrics()).toBe(false);
    expect(tr.getToolMetrics("p_sub")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
      subagent: { running: false, activeToolCount: 0, lastActivityAgeMs: null },
    });
    expect(tr.getToolMetrics("c_tool", { origin: ["child-1"] })).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
    });
    expect(tr.getToolMetrics("g_tool", { origin: ["child-1", "grand-1"] })).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
    });

    // Main goes idle while a background subagent is explicitly running: main's dangling tool closes,
    // background subagent stays live until task_state reports it stopped.
    tr.reset();
    tr.handle(
      toolCall({ name: "exec_command", arguments: '{"cmd":"main"}', toolCallId: "m_hang" }),
    );
    tr.handle(partialToolCallOutput({ eventType: "start", toolCallId: "m_hang" }));
    tr.handle(
      withOrigin(
        toolCall({ name: "exec_command", arguments: '{"cmd":"bg"}', toolCallId: "bg_c" }),
        "sub-live",
      ),
    );
    tr.handle(
      withOrigin(
        partialToolCallOutput({ eventType: "start", output: "ok", toolCallId: "bg_c" }),
        "sub-live",
      ),
    );

    tr.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: "sub-live", subagentId: "sub-live", running: true }],
    });
    expect(tr.getToolMetrics("m_hang")).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
    });
    expect(tr.getToolMetrics("bg_c", { origin: ["sub-live"] })?.isLive).toBe(true);
    expect(tr.hasLiveToolMetrics()).toBe(true);

    // Once sub-live stops, its dangling tool closes too.
    tr.onTaskState({ type: "task_state", state: "idle", subagents: [] });
    mono += 60_000;
    expect(tr.hasLiveToolMetrics()).toBe(false);
    expect(tr.getToolMetrics("bg_c", { origin: ["sub-live"] })).toMatchObject({
      phase: "aborted",
      isLive: false,
      elapsedMs: null,
    });
  });
});
