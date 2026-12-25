/**
 * Behavior tests for enhanced subagent `/tasks` rows, child details, per-child metric isolation,
 * clock-skew-safe live timing/activity tracking, measured speed distinction, narrow layouts, and
 * `openTasksView` live refresh behavior.
 *
 * Scenarios:
 * - Given running, waiting, and idle children with completed, concurrent active, approval-pending,
 *   and zero tools (plus a runtime-only child without a transcript), `/tasks` and `projectFooterAgents`
 *   show truthful tool counts and active tools without counting pending approvals or idle stray
 *   calls as active, and preserve multi-approval visibility.
 * - Given parent, sibling, and nested grandchild usage/speed/context/compaction states, child rows
 *   and details never leak parent, sibling, or grandchild totals into a child's own counts, never
 *   fabricate `ctx 0%`, mark post-compaction context stale (`~`), and distinguish real `0%` cache
 *   hit from unknown.
 * - Given resumed history vs live streaming updates (including in-place partial tool outputs and
 *   out-of-order completions under clock skew), elapsed tracks truthfully without faking replay
 *   activity ages, updates per-child live activity ages isolated from siblings, and freezes on idle.
 * - Given per-child measured model speed (`usage.speed`) and optional authoritative per-child cost
 *   data, `/tasks` distinguishes live decoding from `last` / `上次` settled speed, hides `p10`/`p95`
 *   below `n20`, omits cost by default, and formats accurate per-child costs (`$0.00`, `$0.012+`,
 *   `unpriced`/`未定价`) only for matching child IDs.
 * - Given narrow (`48x14`, `60x18`) and standard (`120x24`) viewports in EN/ZH with `color: false`
 *   and untrusted escapes, `/tasks` list and detail overlays fit every line within terminal width,
 *   strip control/bidi escapes, and keep pending approvals immediately visible.
 * - Given an open `openTasksView` while child events arrive live, passive subscription keeps live
 *   activity tracking warm without hijacking picker focus or search, entering detail / pressing
 *   Enter on info rows / returning via Back refreshes to latest state, closing unsubscribes, and
 *   approval preemption exits cleanly.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import {
  abortEvent,
  assistantText,
  compactionBegin,
  compactionEnd,
  partialText,
  partialToolCallOutput,
  requestBegin,
  requestEnd,
  sessionMeta,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MAX_SPEED_SAMPLES,
  Transcript,
  type SpeedSnapshot,
  type UsageSnapshot,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { projectFooterAgents } from "../src/footer-agents.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";
import {
  buildTaskDetailPickerOptions,
  buildTasksPickerOptions,
  collectSubagentTasks,
  openTasksView,
  type ChildCostData,
} from "../src/tasks.js";
import { fullscreenRows } from "./tui-frame.js";

const BASE_MS = Date.parse("2026-12-16T00:00:00.000Z");

function at<M extends { timestamp: string }>(offsetMs: number, msg: M): M {
  return { ...msg, timestamp: new Date(BASE_MS + offsetMs).toISOString() };
}

function makeUsage(
  req: { cache_read?: number; cache_write?: number; output?: number; total: number },
  sess: { cache_read?: number; cache_write?: number; output?: number; total: number },
) {
  return tokenUsage(
    {
      cache_read: sess.cache_read ?? 0,
      cache_write: sess.cache_write ?? 0,
      output: sess.output ?? 0,
      total: sess.total,
    },
    {
      cache_read: req.cache_read ?? 0,
      cache_write: req.cache_write ?? 0,
      output: req.output ?? 0,
      total: req.total,
    },
  );
}

/** Attaches a per-child `SpeedSnapshot` onto an existing child `Transcript` getter for testing. */
function attachChildSpeed(child: Transcript, getSpeed: () => SpeedSnapshot | undefined): void {
  const protoDesc = Object.getOwnPropertyDescriptor(Transcript.prototype, "usage")!;
  Object.defineProperty(child, "usage", {
    configurable: true,
    get(): UsageSnapshot {
      const base = protoDesc.get!.call(this) as UsageSnapshot;
      const speed = getSpeed();
      return speed !== undefined ? { ...base, speed } : base;
    },
  });
}

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  writes: string[] = [];
  private onInput?: (data: string) => void;

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void): void {
    this.onInput = onInput;
  }
  stop(): void {
    this.onInput = undefined;
  }
  async drainInput(): Promise<void> {}
  write(data: string): void {
    this.writes.push(data);
  }
  moveBy(): void {}
  hideCursor(): void {}
  showCursor(): void {}
  clearLine(): void {}
  clearFromCursor(): void {}
  clearScreen(): void {}
  setTitle(): void {}
  setProgress(): void {}
  setProgramStatus(): void {}

  send(data: string): void {
    this.onInput?.(data);
  }

  captureFrame(screen: PenguinTuiScreen): string[] {
    this.writes = [];
    screen.renderNow(true);
    return fullscreenRows(this.writes.join(""));
  }
}

const activeScreens: PenguinTuiScreen[] = [];

function trackScreen(screen: PenguinTuiScreen): PenguinTuiScreen {
  activeScreens.push(screen);
  return screen;
}

afterEach(async () => {
  while (activeScreens.length > 0) {
    await activeScreens.pop()!.dispose();
  }
});

describe("enhanced subagent /tasks rows, details, metrics, and refresh", () => {
  it("shows truthful tool counts and active tools while separating pending approvals and idle stray tools", () => {
    const tr = new Transcript({ sessionId: "sess-root" });
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child-multi", subagentId: "builder", running: true },
        { sessionId: "child-wait", subagentId: "deployer", running: true },
        { sessionId: "child-zero", subagentId: "planner", running: true },
        { sessionId: "child-notranscript", subagentId: "booting", running: true },
        { sessionId: "child-idle", subagentId: "stopped", running: false },
      ],
    });

    // Running child with 1 finished tool (450ms) + 2 concurrent executing tools.
    tr.handle(
      withOrigin(
        at(
          1000,
          toolCall({
            toolCallId: "m-1",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "src/a.ts" }),
          }),
        ),
        "child-multi",
      ),
    );
    tr.handle(
      withOrigin(
        at(1450, toolCallOutput({ toolCallId: "m-1", output: "ok", status: "completed" })),
        "child-multi",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          2000,
          toolCall({
            toolCallId: "m-2",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "src/b.ts" }),
          }),
        ),
        "child-multi",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          2500,
          toolCall({
            toolCallId: "m-3",
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "vitest run" }),
          }),
        ),
        "child-multi",
      ),
    );

    // Waiting child with 1 executing tool + 2 pending approvals (one policy-triggered).
    tr.handle(
      withOrigin(
        at(
          1000,
          toolCall({
            toolCallId: "w-exec",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "package.json" }),
          }),
        ),
        "child-wait",
      ),
    );
    const waitCall1 = withOrigin(
      at(
        2000,
        toolCall({
          toolCallId: "w-ap-1",
          name: "write_file",
          arguments: JSON.stringify({ file_path: "deploy.yml", content: "v1" }),
        }),
      ),
      "child-wait",
    );
    const waitCall2 = withOrigin(
      at(
        2100,
        toolCall({
          toolCallId: "w-ap-2",
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "rm -rf build" }),
        }),
      ),
      "child-wait",
    );
    tr.onApprovalRequest({
      type: "approval_request",
      origin: ["child-wait"],
      toolCall: waitCall1,
      reason: { kind: "policy", rule: "confirm-deploy" },
    });
    tr.onApprovalRequest({
      type: "approval_request",
      origin: ["child-wait"],
      toolCall: waitCall2,
    });

    // Running child with an observed transcript but zero tool calls.
    tr.handle(withOrigin(at(1000, userText("Plan architecture", "parent_agent")), "child-zero"));

    // Idle child with a stray unclosed tool call must report 0 active tools.
    tr.handle(
      withOrigin(
        at(
          1000,
          toolCall({
            toolCallId: "idle-stray",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "old.ts" }),
          }),
        ),
        "child-idle",
      ),
    );

    // Footer projection preserves multi-approval and multi-active-tool visibility.
    const footerEn = projectFooterAgents(tr, "en");
    expect(footerEn.find((a) => a.id === "child-multi")).toMatchObject({
      toolCount: 3,
      detail: expect.stringContaining("(+1)"),
    });
    expect(footerEn.find((a) => a.id === "child-wait")).toEqual({
      id: "child-wait",
      label: "deployer",
      detail: "waiting approval: write_file (+1)",
      toolCount: 3,
      startedAtMs: expect.any(Number),
      waiting: true,
    });

    const tasksEn = collectSubagentTasks(tr, "en", { nowMs: BASE_MS + 3000 });
    expect(tasksEn[0]!.sessionId).toBe("child-wait");
    expect(tasksEn[0]!.toolCount).toBe(3);
    expect(tasksEn[0]!.activeToolCount).toBe(1);
    expect(tasksEn[0]!.activeTools).toEqual(["read_file package.json"]);

    const multiEn = tasksEn.find((t) => t.sessionId === "child-multi")!;
    expect(multiEn.toolCount).toBe(3);
    expect(multiEn.activeToolCount).toBe(2);
    expect(multiEn.toolsSummary).toBe("2 active, 3 tools");
    expect(multiEn.action).toContain("Running exec_command");
    expect(multiEn.action).toContain("(+1)");

    const pickerEn = buildTasksPickerOptions(tasksEn, "en");
    expect(pickerEn.items[0]!.badge).toBe("waiting approval (2)");
    expect(pickerEn.items[0]!.description).toContain("Waiting approval: write_file");
    expect(pickerEn.items[0]!.detail).toContain("confirm-deploy");

    const multiDetailEn = buildTaskDetailPickerOptions(multiEn, "en");
    const toolsRow = multiDetailEn.items.find((i) => i.id === "tools")!;
    expect(toolsRow.description).toContain("2 active, 3 total");
    expect(toolsRow.detail).toContain("exec_command");
    expect(toolsRow.detail).toContain("read_file src/b.ts");
    // Recent completed tool entry includes truthful server duration.
    const recentCompleted = multiDetailEn.items.find(
      (i) => i.label === "Tool: read_file" && i.description?.includes("450ms"),
    );
    expect(recentCompleted).toBeDefined();

    // Waiting child detail places both approvals directly after status and shows 1 executing tool.
    const waitDetailEn = buildTaskDetailPickerOptions(tasksEn[0]!, "en");
    const statusIdx = waitDetailEn.items.findIndex((i) => i.id === "status");
    expect(waitDetailEn.items[statusIdx + 1]!.id).toContain("approval-");
    expect(waitDetailEn.items[statusIdx + 2]!.id).toContain("approval-");
    expect(waitDetailEn.items.find((i) => i.id === "tools")?.detail).toContain("1 active, 3 total");

    // Observed zero-tool child shows truthful "0"; runtime-only child omits Tools row.
    const zeroDetailEn = buildTaskDetailPickerOptions(
      tasksEn.find((t) => t.sessionId === "child-zero")!,
      "en",
    );
    expect(zeroDetailEn.items.find((i) => i.id === "tools")?.description).toBe("0");

    const bootingDetailEn = buildTaskDetailPickerOptions(
      tasksEn.find((t) => t.sessionId === "child-notranscript")!,
      "en",
    );
    expect(bootingDetailEn.items.find((i) => i.id === "tools")).toBeUndefined();

    // Idle child with stray open tool never shows active tools or running badge.
    const idleEn = tasksEn.find((t) => t.sessionId === "child-idle")!;
    expect(idleEn.activeToolCount).toBe(0);
    expect(idleEn.activeTools).toEqual([]);
    const idleDetailEn = buildTaskDetailPickerOptions(idleEn, "en");
    expect(idleDetailEn.items.find((i) => i.id === "tools")?.description).toBe("1 total");
    expect(idleDetailEn.items.some((i) => i.badge === "running")).toBe(false);

    // Chinese localization for counts and zero tools.
    const tasksZh = collectSubagentTasks(tr, "zh", { nowMs: BASE_MS + 3000 });
    expect(tasksZh.find((t) => t.sessionId === "child-multi")?.toolsSummary).toBe(
      "2 运行，共 3 工具",
    );
    expect(
      buildTaskDetailPickerOptions(
        tasksZh.find((t) => t.sessionId === "child-zero")!,
        "zh",
      ).items.find((i) => i.id === "tools")?.description,
    ).toBe("0 次");
  });

  it("never leaks parent, sibling, or grandchild totals as child usage and handles stale/zero context truthfully", () => {
    const tr = new Transcript({ sessionId: "sess-root" });
    tr.setContextWindow(200_000);
    // Parent accumulates heavy tokens, context, and measured model speed.
    tr.handle(at(0, requestBegin()));
    tr.handle(at(200, partialText("start", "Parent answer chunk")));
    tr.handle(
      at(
        1200,
        makeUsage(
          { cache_read: 40_000, cache_write: 10_000, output: 500, total: 50_500 },
          { cache_read: 40_000, cache_write: 10_000, output: 500, total: 50_500 },
        ),
      ),
    );
    tr.handle(at(1200, requestEnd("completed")));
    expect(tr.usage.speed?.tps).toBeGreaterThan(0);

    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child-empty-ctx", subagentId: "fresh", running: true },
        { sessionId: "child-zero-ch", subagentId: "compacted", running: true },
        { sessionId: "child-parent-of-grand", subagentId: "coordinator", running: true },
        { sessionId: "child-with-own-and-grand", subagentId: "lead", running: true },
      ],
    });

    // Child 1: has contextWindow from session_meta but NO token_usage yet -> must NOT fake ctx 0% or inherit parent.
    tr.handle(
      withOrigin(
        at(
          2000,
          sessionMeta({
            session_id: "child-empty-ctx",
            provider: "openai",
            model_id: "gpt-5",
            model_context_window: 128_000,
            system_prompt: "",
            agent_state: "/a",
            workspace: "/w",
            source: "subagent",
          }),
        ),
        "child-empty-ctx",
      ),
    );

    // Child 2: real 0% cache hit (`cache_read: 0, cache_write: 1000`) followed by completed compaction -> stale `~` context.
    tr.handle(
      withOrigin(
        at(
          2000,
          sessionMeta({
            session_id: "child-zero-ch",
            provider: "openai",
            model_id: "gpt-5",
            model_context_window: 10_000,
            system_prompt: "",
            agent_state: "/a",
            workspace: "/w",
            source: "subagent",
          }),
        ),
        "child-zero-ch",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          2500,
          makeUsage(
            { cache_read: 0, cache_write: 1000, output: 200, total: 1200 },
            { cache_read: 0, cache_write: 1000, output: 200, total: 1200 },
          ),
        ),
        "child-zero-ch",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          3000,
          compactionBegin({ reason: "context", mode: "summarize", context: 1200, turns: 1 }),
        ),
        "child-zero-ch",
      ),
    );
    tr.handle(
      withOrigin(
        at(3500, compactionEnd({ reason: "context", mode: "summarize", status: "completed" })),
        "child-zero-ch",
      ),
    );

    // Child 3 (`child-parent-of-grand`) has NO own token_usage; only its grandchild emits tokens.
    tr.handle(
      withOrigin(
        withOrigin(
          at(
            3000,
            makeUsage(
              { cache_read: 300, cache_write: 200, output: 100, total: 600 },
              { cache_read: 300, cache_write: 200, output: 100, total: 600 },
            ),
          ),
          "grand-only",
        ),
        "child-parent-of-grand",
      ),
    );

    // Child 4 (`child-with-own-and-grand`) has 1200 own tokens AND its grandchild spends 800 tokens.
    tr.handle(
      withOrigin(
        at(
          3000,
          makeUsage(
            { cache_read: 600, cache_write: 400, output: 200, total: 1200 },
            { cache_read: 600, cache_write: 400, output: 200, total: 1200 },
          ),
        ),
        "child-with-own-and-grand",
      ),
    );
    tr.handle(
      withOrigin(
        withOrigin(
          at(
            3200,
            makeUsage(
              { cache_read: 500, cache_write: 200, output: 100, total: 800 },
              { cache_read: 500, cache_write: 200, output: 100, total: 800 },
            ),
          ),
          "grand-of-lead",
        ),
        "child-with-own-and-grand",
      ),
    );

    const tasks = collectSubagentTasks(tr, "en", { nowMs: BASE_MS + 4000 });
    const fresh = tasks.find((t) => t.sessionId === "child-empty-ctx")!;
    expect(fresh.tokens).toBeUndefined();
    expect(fresh.usageSummary).toBeUndefined();
    expect(fresh.speed).toBeUndefined();
    expect(fresh.costSummary).toBeUndefined();
    expect(fresh.elapsedMs).toBeUndefined();

    const compacted = tasks.find((t) => t.sessionId === "child-zero-ch")!;
    expect(compacted.tokens?.cacheHitPercent).toBe(0);
    expect(compacted.tokens?.contextStale).toBe(true);
    expect(compacted.usageSummary).toContain("ctx ~1.2k/10k (12%)");
    expect(compacted.usageDetail).toContain("last CH 0%");
    expect(compacted.usageDetail).toContain("↑1k ↓200 R0 W1k");

    // Coordinator MUST NOT show grandchild's 600 tokens as its own in footer or /tasks.
    const coord = tasks.find((t) => t.sessionId === "child-parent-of-grand")!;
    expect(coord.tokens).toBeUndefined();
    expect(coord.usageSummary).toBeUndefined();
    const grandOnly = tasks.find((t) => t.sessionId === "grand-only")!;
    expect(grandOnly.tokens?.totalTokens).toBe(600);
    expect(grandOnly.parentSessionId).toBe("child-parent-of-grand");

    // Lead MUST show strictly its own 1.2k tokens (not 2.0k combined), noting +800 nested in detail.
    const lead = tasks.find((t) => t.sessionId === "child-with-own-and-grand")!;
    expect(lead.tokens?.totalTokens).toBe(1200);
    expect(lead.tokens?.nestedSubagentTokens).toBe(800);
    expect(lead.usageSummary).toContain("1.2k tokens");
    expect(lead.usageSummary).not.toMatch(/(?<![\d.])2(?:\.0)?k\b/);
    expect(lead.usageDetail).toContain("+800 nested");

    const footer = projectFooterAgents(tr, "en");
    expect(footer.find((a) => a.id === "child-parent-of-grand")?.tokens).toBeUndefined();
    expect(footer.find((a) => a.id === "child-with-own-and-grand")?.tokens).toBe(1200);
  });

  it("tracks clock-skew-safe elapsed and live per-child activity ages without faking replay ages or leaking across siblings", () => {
    const tr = new Transcript({ sessionId: "sess-root" });
    const SKEW_MS = 10 * 60 * 1000; // Local clock 10 minutes ahead of server timestamps.

    // History loaded before first observation: child A already spanned 15s (0..15000).
    tr.handle(withOrigin(at(0, userText("Inspect tests", "parent_agent")), "child-a"));
    tr.handle(
      withOrigin(
        at(
          15_000,
          toolCall({
            toolCallId: "a-1",
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "vitest" }),
          }),
        ),
        "child-a",
      ),
    );
    tr.handle(withOrigin(at(5_000, userText("Lint files", "parent_agent")), "child-b"));
    // Idle single-point historical child: no span -> elapsed omitted (never fakes 0s).
    tr.handle(withOrigin(at(1_000, assistantText("Brief note")), "child-single"));
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child-a", subagentId: "alpha", running: true },
        { sessionId: "child-b", subagentId: "beta", running: true },
      ],
    });

    // Initial observation on resumed state: server-proven 15s elapsed, NO fabricated lastActivityAgeMs!
    const t0 = BASE_MS + SKEW_MS;
    const initial = collectSubagentTasks(tr, "en", { nowMs: t0 });
    const a0 = initial.find((t) => t.sessionId === "child-a")!;
    expect(a0.elapsedMs).toBe(15_000);
    expect(a0.elapsedLive).toBe(true);
    expect(a0.lastActivityAgeMs).toBeUndefined();
    expect(initial.find((t) => t.sessionId === "child-single")?.elapsedMs).toBeUndefined();

    // 3s later with no new events: elapsed ticks to 18s (clock skew cancelled), activity age still omitted.
    const a1 = collectSubagentTasks(tr, "en", { nowMs: t0 + 3_000 }).find(
      (t) => t.sessionId === "child-a",
    )!;
    expect(a1.elapsedMs).toBe(18_000);
    expect(a1.lastActivityAgeMs).toBeUndefined();

    // Live in-place partial_tool_call_output delta arrives on child-a (entries.length unchanged!).
    tr.handle(
      withOrigin(
        at(
          18_000,
          partialToolCallOutput({ eventType: "start", toolCallId: "a-1", output: "running...\n" }),
        ),
        "child-a",
      ),
    );
    const a2 = collectSubagentTasks(tr, "en", { nowMs: t0 + 3_000 }).find(
      (t) => t.sessionId === "child-a",
    )!;
    expect(a2.lastActivityAgeMs).toBe(0);

    // 2.5s later, ONLY sibling child-b emits a live event -> child-a's activity age MUST stay 2.5s!
    tr.handle(withOrigin(at(20_500, partialText("start", "checking")), "child-b"));
    const at5500 = collectSubagentTasks(tr, "zh", { nowMs: t0 + 5_500 });
    const a3 = at5500.find((t) => t.sessionId === "child-a")!;
    const b3 = at5500.find((t) => t.sessionId === "child-b")!;
    expect(a3.lastActivityAgeMs).toBe(2_500);
    expect(a3.timingSummary).toContain("2.5s 前活跃");
    expect(b3.lastActivityAgeMs).toBe(0);
    expect(b3.timingSummary).toContain("刚刚活跃");

    // In-place tool completion at server t=22_500 followed by authoritative idle -> freezes elapsed at 22.5s, drops live age.
    tr.handle(
      withOrigin(
        at(22_500, toolCallOutput({ toolCallId: "a-1", output: "done", status: "completed" })),
        "child-a",
      ),
    );
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child-a", subagentId: "alpha", running: false },
        { sessionId: "child-b", subagentId: "beta", running: true },
      ],
    });
    const settledLater = collectSubagentTasks(tr, "en", { nowMs: t0 + 60_000 }).find(
      (t) => t.sessionId === "child-a",
    )!;
    expect(settledLater.status).toBe("idle");
    expect(settledLater.elapsedMs).toBe(22_500);
    expect(settledLater.elapsedLive).toBe(false);
    expect(settledLater.lastActivityAgeMs).toBeUndefined();
  });

  it("distinguishes live vs last measured model speed, hides quantiles below n20, and shows cost only for accurate per-child data", () => {
    const tr = new Transcript({ sessionId: "sess-root" });
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child-live-speed", subagentId: "streamer", running: true },
        { sessionId: "child-tool-speed", subagentId: "runner", running: true },
        { sessionId: "child-full-stats", subagentId: "veteran", running: false },
      ],
    });

    // Child 1: actively streaming assistant text with live estimated TPS.
    tr.handle(withOrigin(at(1000, partialText("start", "Writing summary")), "child-live-speed"));
    attachChildSpeed(tr.subagents.get("child-live-speed")!, () => ({
      tps: 185.4,
      tpsEstimated: true,
      ttftMs: 320,
    }));

    // Child 2: executing a tool with 5 settled samples (< n20 -> must label "last" and hide p10/p95).
    tr.handle(
      withOrigin(
        at(
          1000,
          toolCall({
            toolCallId: "sp-1",
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "cargo test" }),
          }),
        ),
        "child-tool-speed",
      ),
    );
    attachChildSpeed(tr.subagents.get("child-tool-speed")!, () => ({
      tps: 261.2,
      tpsEstimated: false,
      ttftMs: 339,
      speedTrend: [210, 240, 261.2, 290, 318],
      tpsMean: 263.84,
      tpsP10: 222,
      tpsP95: 312,
    }));

    // Child 3: idle with full n20 measured samples + estimated fallback -> shows "last ~", mean, p10, p95, n20.
    tr.handle(withOrigin(at(1000, assistantText("Done analysis.")), "child-full-stats"));
    const twentySamples = Array.from({ length: MAX_SPEED_SAMPLES }, (_, i) => 260 + i * 8);
    attachChildSpeed(tr.subagents.get("child-full-stats")!, () => ({
      tps: 94.3,
      tpsEstimated: true,
      ttftMs: 1200,
      speedTrend: twentySamples,
      tpsMean: 331,
      tpsP10: 267,
      tpsP95: 410,
    }));

    // Without explicit per-child cost map: zero cost shown anywhere.
    const noCost = collectSubagentTasks(tr, "en", { nowMs: BASE_MS + 2000 });
    expect(noCost.every((t) => t.costSummary === undefined)).toBe(true);

    const live = noCost.find((t) => t.sessionId === "child-live-speed")!;
    expect(live.speed?.isLast).toBe(false);
    expect(live.speedSummary).toBe("~185 tok/s");
    expect(live.speedDetail).toBe("~185 tok/s, TTFT 320ms");

    const runnerEn = noCost.find((t) => t.sessionId === "child-tool-speed")!;
    expect(runnerEn.speed?.isLast).toBe(true);
    expect(runnerEn.speedSummary).toBe("last 261 tok/s");
    expect(runnerEn.speedDetail).toBe("last 261 tok/s, last TTFT 339ms, μ264 (n5)");
    expect(runnerEn.speedDetail).not.toContain("p10");
    expect(runnerEn.speedDetail).not.toContain("p95");

    const veteranEn = noCost.find((t) => t.sessionId === "child-full-stats")!;
    expect(veteranEn.speed?.isLast).toBe(true);
    expect(veteranEn.speedSummary).toBe("last ~94.3 tok/s");
    expect(veteranEn.speedDetail).toBe(
      "last ~94.3 tok/s, last TTFT 1.2s, μ331 p10 267 p95 410 n20",
    );

    // Explicit authoritative per-child cost map (parent key ignored; real $0, partial +, unpriced localized).
    const childCosts = new Map<string, ChildCostData>([
      ["sess-root", { costUsd: 9.99, hasUncosted: false }],
      ["child-live-speed", { costUsd: 0.012, hasUncosted: true }],
      ["child-tool-speed", { costUsd: 0, hasUncosted: false }],
      ["child-full-stats", { costUsd: null, hasUncosted: true }],
    ]);
    const withCostZh = collectSubagentTasks(tr, "zh", {
      nowMs: BASE_MS + 2000,
      childCosts,
    });
    expect(withCostZh.find((t) => t.sessionId === "child-live-speed")?.costSummary).toBe("$0.012+");
    expect(withCostZh.find((t) => t.sessionId === "child-tool-speed")?.costSummary).toBe("$0.00");
    expect(withCostZh.find((t) => t.sessionId === "child-tool-speed")?.speedSummary).toBe(
      "上次 261 tok/s",
    );
    expect(withCostZh.find((t) => t.sessionId === "child-full-stats")?.costSummary).toBe("未定价");
    expect(withCostZh.every((t) => !t.costSummary?.includes("9.99"))).toBe(true);

    const withCostEn = collectSubagentTasks(tr, "en", {
      nowMs: BASE_MS + 2000,
      childCosts,
    });
    expect(withCostEn.find((t) => t.sessionId === "child-full-stats")?.costSummary).toBe(
      "unpriced",
    );
  });

  it("renders compactly on narrow 48x14 and 60x18 viewports in EN/ZH with NO_COLOR, sanitization, and preserved approval visibility", async () => {
    const tr = new Transcript({ sessionId: "sess-root" });
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child-narrow-wait", subagentId: "guard\x1b]0;PWN\x07\u202e", running: true },
        { sessionId: "child-narrow-run", subagentId: "worker", running: true },
      ],
    });
    const waitCall = withOrigin(
      at(
        1000,
        toolCall({
          toolCallId: "nw-1",
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "rm -rf /tmp/staging" }),
        }),
      ),
      "child-narrow-wait",
    );
    tr.onApprovalRequest({
      type: "approval_request",
      origin: ["child-narrow-wait"],
      toolCall: waitCall,
      reason: { kind: "policy", rule: "block-rm\x1b[31m\u202e" },
    });
    tr.handle(
      withOrigin(
        at(
          1000,
          toolCall({
            toolCallId: "nr-1",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "src/index.ts" }),
          }),
        ),
        "child-narrow-run",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          2000,
          makeUsage(
            { cache_read: 800, cache_write: 200, output: 100, total: 1100 },
            { cache_read: 800, cache_write: 200, output: 100, total: 1100 },
          ),
        ),
        "child-narrow-run",
      ),
    );

    for (const [locale, width, height, expectedBadge] of [
      ["en", 48, 14, "waiting approval"],
      ["zh", 60, 18, "等待审批"],
    ] as const) {
      const term = new FakeTerminal(width, height);
      const screen = trackScreen(
        createTuiScreen({ terminal: term, locale, color: false, showHardwareCursor: false }),
      );
      screen.start();

      const tasks = collectSubagentTasks(tr, locale, { nowMs: BASE_MS + 4000 });
      const listPromise = screen.openPicker(
        buildTasksPickerOptions(tasks, locale, undefined, { compact: true }),
      );
      const listLines = term.captureFrame(screen);
      expect(listLines.length).toBeLessThanOrEqual(height);
      for (const line of listLines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        expect(line).not.toMatch(/\x1b\[(?:3[0-9]|4[0-9]|9[0-9]|10[0-9])(?:;[0-9]+)*m/);
      }
      const listPlain = stripTerminalSequences(listLines.join("\n"));
      expect(listPlain).toContain("guard");
      expect(listPlain).toContain(expectedBadge);
      expect(listPlain).toContain("block-rm");
      expect(listPlain).not.toMatch(/PWN|\u202e/);
      term.send("\x1b");
      await listPromise;

      const detailPromise = screen.openPicker(
        buildTaskDetailPickerOptions(tasks[0]!, locale, undefined, { compact: true }),
      );
      const detailLines = term.captureFrame(screen);
      expect(detailLines.length).toBeLessThanOrEqual(height);
      for (const line of detailLines) {
        expect(visibleWidth(line)).toBeLessThanOrEqual(width);
        expect(line).not.toMatch(/\x1b\[(?:3[0-9]|4[0-9]|9[0-9]|10[0-9])(?:;[0-9]+)*m/);
      }
      const detailPlain = stripTerminalSequences(detailLines.join("\n"));
      expect(detailPlain).toContain(expectedBadge);
      expect(detailPlain).toContain("block-rm");
      expect(detailPlain).not.toMatch(/PWN|\u202e/);
      term.send("\x1b");
      await detailPromise;
    }
  });

  it("refreshes live state across enter-detail, Enter-on-info-row, and back-to-list in openTasksView without hijacking focus or leaking subscriptions", async () => {
    const tr = new Transcript({ sessionId: "sess-root" });
    let clockMs = BASE_MS + 10_000;

    // Warm tracker baseline before live child activity arrives.
    collectSubagentTasks(tr, "en", { nowMs: clockMs });

    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: "child-live-ui", subagentId: "builder", running: true }],
    });
    tr.handle(
      withOrigin(
        at(
          10_000,
          toolCall({
            toolCallId: "live-1",
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "pnpm test" }),
          }),
        ),
        "child-live-ui",
      ),
    );

    const term = new FakeTerminal(100, 24);
    const screen = trackScreen(
      createTuiScreen({ terminal: term, locale: "en", color: false, showHardwareCursor: false }),
    );
    screen.start();

    let current = true;
    const viewPromise = openTasksView({
      locale: "en",
      getScreen: () => screen,
      getTranscript: () => tr,
      getGeneration: () => 1,
      guardOverlayAllowed: () => true,
      nextOverlayToken: () => 1,
      isOverlayCurrent: () => current,
      nowMs: () => clockMs,
      getColumns: () => term.columns,
    });

    // 1. List is open; live child output arrives while open -> passive subscription tracks activity
    //    WITHOUT closing the picker or discarding a typed filter query.
    term.send("b");
    clockMs = BASE_MS + 14_000;
    tr.handle(
      withOrigin(
        at(
          14_000,
          partialToolCallOutput({ eventType: "start", toolCallId: "live-1", output: "passing\n" }),
        ),
        "child-live-ui",
      ),
    );
    expect(screen.hasOverlay()).toBe(true);

    // 2. Press Enter to enter detail view 2s later -> shows updated elapsed (6s) and live activity (2s ago).
    clockMs = BASE_MS + 16_000;
    term.send("\r");
    await vi.waitFor(() =>
      expect(stripTerminalSequences(term.captureFrame(screen).join("\n"))).toContain(
        "Enter refreshes",
      ),
    );
    const firstDetail = stripTerminalSequences(term.captureFrame(screen).join("\n"));
    expect(firstDetail).toContain("6s");
    expect(firstDetail).toContain("active 2s ago");

    // 3. While detail view is open, child completes its tool, emits tokens, and aborts ->
    //    pressing Enter on the selected info row refreshes the detail view in place.
    clockMs = BASE_MS + 19_000;
    tr.handle(
      withOrigin(
        at(19_000, toolCallOutput({ toolCallId: "live-1", output: "fail", status: "fatal" })),
        "child-live-ui",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          19_000,
          makeUsage(
            { cache_read: 400, cache_write: 600, output: 150, total: 1150 },
            { cache_read: 400, cache_write: 600, output: 150, total: 1150 },
          ),
        ),
        "child-live-ui",
      ),
    );
    tr.handle(withOrigin(at(19_000, abortEvent("user_abort")), "child-live-ui"));
    tr.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: "child-live-ui", subagentId: "builder", running: false }],
    });

    term.send("\r");
    await vi.waitFor(() =>
      expect(stripTerminalSequences(term.captureFrame(screen).join("\n"))).toContain("1.1k tokens"),
    );
    const refreshedDetail = stripTerminalSequences(term.captureFrame(screen).join("\n"));
    expect(refreshedDetail).toContain("idle");
    expect(refreshedDetail).toContain("9s");
    expect(refreshedDetail).toContain("Aborted: user_abort");

    // 4. Press Up once from index 0 to wrap to `<- Back to subagents` and press Enter ->
    //    returns to refreshed list showing idle + 9s + 1.1k tokens.
    term.send("\x1b[A"); // Up -> wraps to __back__
    term.send("\r");
    await vi.waitFor(() =>
      expect(stripTerminalSequences(term.captureFrame(screen).join("\n"))).toContain(
        "Subagent tasks",
      ),
    );
    const refreshedList = stripTerminalSequences(term.captureFrame(screen).join("\n"));
    expect(refreshedList).toContain("idle");
    expect(refreshedList).toContain("9s");
    expect(refreshedList).toContain("1.1k tokens");

    // 5. Close with Esc -> openTasksView resolves cleanly.
    term.send("\x1b");
    await viewPromise;
    expect(screen.hasOverlay()).toBe(false);

    // 6. Approval preemption (`isOverlayCurrent` flips false + overlay closed) exits cleanly.
    const viewPreempted = openTasksView({
      locale: "en",
      getScreen: () => screen,
      getTranscript: () => tr,
      getGeneration: () => 1,
      guardOverlayAllowed: () => true,
      nextOverlayToken: () => 2,
      isOverlayCurrent: () => current,
      nowMs: () => clockMs,
    });
    expect(screen.hasOverlay()).toBe(true);
    current = false;
    screen.closeOverlay();
    await viewPreempted;
    expect(screen.hasOverlay()).toBe(false);
  });

  it("returns from child detail to the same focused subagent on Esc, exits on Esc at the list, and never reopens when preempted in detail", async () => {
    const tr = new Transcript({ sessionId: "sess-root" });
    tr.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "child-first-1111", subagentId: "alpha", running: true },
        { sessionId: "child-second-2222", subagentId: "beta", running: true },
      ],
    });
    tr.handle(
      withOrigin(
        at(
          1000,
          toolCall({
            toolCallId: "t-alpha",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "alpha.ts" }),
          }),
        ),
        "child-first-1111",
      ),
    );
    tr.handle(
      withOrigin(
        at(
          1000,
          toolCall({
            toolCallId: "t-beta",
            name: "read_file",
            arguments: JSON.stringify({ file_path: "beta.ts" }),
          }),
        ),
        "child-second-2222",
      ),
    );

    const term = new FakeTerminal(100, 24);
    const screen = trackScreen(
      createTuiScreen({ terminal: term, locale: "en", color: false, showHardwareCursor: false }),
    );
    screen.start();

    let current = true;
    const viewPromise = openTasksView({
      locale: "en",
      getScreen: () => screen,
      getTranscript: () => tr,
      getGeneration: () => 1,
      guardOverlayAllowed: () => true,
      nextOverlayToken: () => 1,
      isOverlayCurrent: () => current,
      nowMs: () => BASE_MS + 2000,
      getColumns: () => term.columns,
    });

    // Move focus to the second subagent (`beta`) and enter its detail inspector.
    term.send("\x1b[B"); // Down -> beta
    term.send("\r");
    await vi.waitFor(() => {
      const frame = stripTerminalSequences(term.captureFrame(screen).join("\n"));
      expect(frame).toContain("Enter refreshes");
      expect(frame).toContain("child-second-2222");
    });

    // Esc in child detail returns one level to the list, still focused on `beta`.
    term.send("\x1b");
    await vi.waitFor(() =>
      expect(stripTerminalSequences(term.captureFrame(screen).join("\n"))).toContain(
        "Subagent tasks",
      ),
    );
    expect(screen.hasOverlay()).toBe(true);

    // Pressing Enter immediately re-opens `beta` (proving focus remained on the same row).
    term.send("\r");
    await vi.waitFor(() => {
      const frame = stripTerminalSequences(term.captureFrame(screen).join("\n"));
      expect(frame).toContain("Enter refreshes");
      expect(frame).toContain("child-second-2222");
    });

    // Explicit `<- Back to subagents` still returns to the list focused on `beta`.
    term.send("\x1b[A"); // Up -> wraps to __back__
    term.send("\r");
    await vi.waitFor(() =>
      expect(stripTerminalSequences(term.captureFrame(screen).join("\n"))).toContain(
        "Subagent tasks",
      ),
    );

    // Esc at the list exits `/tasks` cleanly.
    term.send("\x1b");
    await viewPromise;
    expect(screen.hasOverlay()).toBe(false);

    // Preemption (approval / generation / leave) while child detail is open exits without reopening the list.
    const preempted = openTasksView({
      locale: "en",
      getScreen: () => screen,
      getTranscript: () => tr,
      getGeneration: () => 1,
      guardOverlayAllowed: () => true,
      nextOverlayToken: () => 2,
      isOverlayCurrent: () => current,
      nowMs: () => BASE_MS + 2000,
      getColumns: () => term.columns,
    });
    term.send("\r");
    await vi.waitFor(() => {
      const frame = stripTerminalSequences(term.captureFrame(screen).join("\n"));
      expect(frame).toContain("Enter refreshes");
      expect(frame).toContain("child-first-1111");
    });
    current = false;
    screen.closeOverlay();
    await preempted;
    expect(screen.hasOverlay()).toBe(false);
  });
});
