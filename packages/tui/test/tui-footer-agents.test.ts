/**
 * Footer active-subagent projection (`projectFooterAgents`) and nested/policy approval
 * projection and rendering (`projectApprovalRequest`, `ApprovalPanel`).
 *
 * Scenarios:
 * - Given a Transcript whose parent is idle and holds completed historical children in
 *   `transcript.subagents`, when `subagentRuntime` marks only some subagents `running: true` or
 *   `pendingApprovals` holds an active child approval, `projectFooterAgents` projects only those
 *   live entries and ignores historical children.
 * - Given concurrent `run_subagent` calls A and B followed by child frames that bind parent calls
 *   in reverse, plus untrusted escape sequences and harness-sender prompts, `projectFooterAgents`
 *   never borrows parent spawn metadata and resolves sanitized runtime labels, localized fallbacks
 *   (`Subagent xxx` / `子 Agent xxx`), and each child's own first real non-harness `user_text`.
 * - Given active subagents progressing through child user text, streaming thinking/text,
 *   in-flight tool calls, pending approvals (including grandchild approvals), and token usage,
 *   `projectFooterAgents` projects `detail`, `toolCount`, `tokens`, and `waiting` accurately
 *   in both English and Chinese without double-counting across partial-to-complete settlement.
 * - Given a nested approval with `origin: [A, B]`, `projectFooterAgents` assigns it only to `B`
 *   even when `B` is omitted from the runtime snapshot.
 * - Given repeated reads at the same transcript version and after `reset()`, `projectFooterAgents`
 *   reuses cached results on unchanged versions and invalidates cleanly on reset.
 * - Given a nested `approval_request` whose `toolCall.origin` is absent while `pending.key`,
 *   `pending.origin` (single or multi-hop), and `pending.reason` are set, `projectApprovalRequest`
 *   preserves all three without dropping metadata or fabricating a reason on normal approvals.
 * - Given nested and policy-triggered approvals rendered in `ApprovalPanel`, requesting subagent
 *   and policy rule labels render clearly in EN/ZH alongside separate model explanation and full
 *   paged commands on 60x18 CJK and compact 52x7 viewports, strip untrusted escapes/bidi/CR, and
 *   emit zero ANSI under `NO_COLOR`.
 */
import { stripTerminalSequences, visibleWidth, type Terminal } from "@earendil-works/pi-tui";
import {
  approvalDecision,
  assistantText,
  partialText,
  partialThinking,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  withOrigin,
} from "@prismshadow/penguin-core";
import { afterEach, describe, expect, it } from "vitest";
import { Transcript } from "@prismshadow/penguin-cli-runtime/transcript";
import { collectSubagentSnapshots, projectFooterAgents } from "../src/footer-agents.js";
import { projectApprovalRequest } from "../src/projection.js";
import { createTuiScreen, type PenguinTuiScreen } from "../src/screen/index.js";

class FakeTerminal implements Terminal {
  columns: number;
  rows: number;
  kittyProtocolActive = false;
  private onInput?: (data: string) => void;
  private onResize?: () => void;

  constructor(columns = 80, rows = 24) {
    this.columns = columns;
    this.rows = rows;
  }

  start(onInput: (data: string) => void, onResize?: () => void): void {
    this.onInput = onInput;
    this.onResize = onResize;
  }
  stop(): void {
    this.onInput = undefined;
    this.onResize = undefined;
  }
  async drainInput(): Promise<void> {}
  write(): void {}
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

  resize(columns: number, rows: number): void {
    this.columns = columns;
    this.rows = rows;
    this.onResize?.();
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

describe("projectFooterAgents", () => {
  it("treats subagentRuntime running:true as authoritative even when parent is idle and historical children exist", () => {
    const transcript = new Transcript();
    transcript.handle(taskBegin());
    transcript.handle(
      withOrigin(
        toolCall({
          name: "read_file",
          arguments: '{"file_path":"a.ts"}',
          toolCallId: "hist-1",
        }),
        "sess-old-001",
      ),
    );
    transcript.handle(
      withOrigin(
        toolCallOutput({ toolCallId: "hist-1", output: "ok", status: "completed" }),
        "sess-old-001",
      ),
    );
    transcript.handle(taskEnd());

    // Historical child remains in `transcript.subagents`, while runtime marks only `sess-bg-002` active.
    expect(transcript.subagents.size).toBe(1);
    transcript.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [
        { sessionId: "sess-old-001", subagentId: "subagent-old", running: false },
        { sessionId: "sess-bg-002", subagentId: "subagent-bg", running: true },
      ],
    });

    expect(transcript.status).toBe("idle");
    expect(projectFooterAgents(transcript, "en")).toEqual([
      { id: "sess-bg-002", label: "subagent-bg" },
    ]);

    // When runtime clears running subagents, historical children never reappear.
    transcript.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [{ sessionId: "sess-bg-002", subagentId: "subagent-bg", running: false }],
    });
    expect(projectFooterAgents(transcript, "en")).toEqual([]);

    // A pending approval by full ID surfaces the waiting child even when runtime says running:false,
    // and clears cleanly once resolved.
    const waitCall = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "ls" }),
      toolCallId: "wait-bg-1",
    });
    transcript.onApprovalRequest({
      type: "approval_request",
      origin: ["sess-bg-002"],
      toolCall: waitCall,
    });
    expect(projectFooterAgents(transcript, "en")).toEqual([
      {
        id: "sess-bg-002",
        label: "subagent-bg",
        detail: "waiting approval: exec_command",
        toolCount: 1,
        startedAtMs: expect.any(Number),
        waiting: true,
      },
    ]);
    transcript.handle(withOrigin(approvalDecision("allow", "wait-bg-1"), "sess-bg-002"));
    expect(projectFooterAgents(transcript, "en")).toEqual([]);
  });

  it("never borrows ambiguous concurrent run_subagent bindings and uses sanitized runtime id, localized fallback, and own non-harness user text", () => {
    const transcript = new Transcript();
    // Concurrent run_subagent calls A then B followed by A then B child frames cause Transcript's
    // heuristic binder to pair call B -> sess-rev-101 and call A -> sess-exp-202 in reverse.
    transcript.handle(
      toolCall({
        name: "run_subagent",
        arguments: JSON.stringify({
          agent_id: "alpha-parent",
          description: "Parent A description",
          prompt: "Parent A prompt",
        }),
        toolCallId: "spawn-1",
      }),
    );
    transcript.handle(
      toolCall({
        name: "run_subagent",
        arguments: JSON.stringify({
          agent_id: "beta-parent",
          description: "Parent B description",
          prompt: "Parent B prompt",
        }),
        toolCallId: "spawn-2",
      }),
    );
    transcript.handle(withOrigin(userText("internal harness note", "harness"), "sess-rev-101"));
    transcript.handle(
      withOrigin(userText("Audit\x1b]0;PWN\x07 auth middleware", "parent_agent"), "sess-rev-101"),
    );
    transcript.handle(withOrigin(thinkingMessage("scanning"), "sess-exp-202"));

    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "sess-rev-101", subagentId: "sub-1\r\n", running: true },
        { sessionId: "sess-exp-202", subagentId: null, running: true },
        { sessionId: "sess-anon-303", subagentId: null, running: true },
      ],
    });

    const en = projectFooterAgents(transcript, "en");
    expect(en).toEqual([
      {
        id: "sess-rev-101",
        label: "sub-1",
        task: "Audit auth middleware",
        detail: "Audit auth middleware",
        startedAtMs: expect.any(Number),
      },
      { id: "sess-exp-202", label: "Subagent 202", startedAtMs: expect.any(Number) },
      { id: "sess-anon-303", label: "Subagent 303" },
    ]);
    // Unknown optional fields are omitted (exactOptionalPropertyTypes).
    expect("task" in en[2]!).toBe(false);
    expect("toolCount" in en[2]!).toBe(false);
    expect("tokens" in en[2]!).toBe(false);
    expect("startedAtMs" in en[2]!).toBe(false);
    expect("waiting" in en[2]!).toBe(false);
    expect("detail" in en[2]!).toBe(false);

    const zh = projectFooterAgents(transcript, "zh");
    expect(zh[2]).toEqual({ id: "sess-anon-303", label: "子 Agent 303" });
  });

  it("tracks current tool, streaming state, token usage, toolCount without double-counting, and approval waiting", () => {
    const transcript = new Transcript();
    transcript.handle(withOrigin(userText("Verify build", "parent_agent"), "sess-a1"));
    transcript.handle(withOrigin(partialThinking("start", "checking"), "sess-a1"));
    transcript.handle(withOrigin(thinkingMessage("checking"), "sess-a1"));
    transcript.handle(withOrigin(partialText("start", "working"), "sess-a1"));
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: "sess-a1", subagentId: "sub-a1", running: true }],
    });

    // Active streaming text takes precedence over the child's user text in `detail` while keeping `task`.
    expect(projectFooterAgents(transcript, "en")).toEqual([
      {
        id: "sess-a1",
        label: "sub-a1",
        task: "Verify build",
        detail: "responding",
        startedAtMs: expect.any(Number),
      },
    ]);

    // Streaming child without a spawn description shows localized live status.
    transcript.handle(withOrigin(partialThinking("start", "pondering"), "sess-b2"));
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "sess-a1", subagentId: "sub-a1", running: true },
        { sessionId: "sess-b2", subagentId: "sub-b2", running: true },
      ],
    });
    expect(projectFooterAgents(transcript, "en")[1]).toEqual({
      id: "sess-b2",
      label: "sub-b2",
      detail: "thinking",
      startedAtMs: expect.any(Number),
    });
    expect(projectFooterAgents(transcript, "zh")[1]).toEqual({
      id: "sess-b2",
      label: "sub-b2",
      detail: "思考中",
      startedAtMs: expect.any(Number),
    });

    // Active tool call and token usage surface on `sess-a1`; settling partial text does not double-count.
    transcript.handle(withOrigin(assistantText("done planning"), "sess-a1"));
    const childTool = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ description: "Run vitest", cmd: "vitest run" }),
      toolCallId: "ct-1",
    });
    transcript.handle(withOrigin(childTool, "sess-a1"));
    transcript.handle(
      withOrigin(
        tokenUsage(
          { cache_read: 100, cache_write: 400, output: 150, total: 650 },
          { cache_read: 100, cache_write: 400, output: 150, total: 650 },
        ),
        "sess-a1",
      ),
    );

    expect(projectFooterAgents(transcript, "en")[0]).toEqual({
      id: "sess-a1",
      label: "sub-a1",
      task: "Verify build",
      detail: "exec_command Run vitest ($ vitest run)",
      toolCount: 1,
      tokens: 650,
      startedAtMs: expect.any(Number),
    });

    // Grandchild approval belongs strictly to the owning leaf (even when missing in runtime);
    // ancestor `sess-a1` stays active and not waiting.
    const nestedCall = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "rm -rf tmp" }),
      toolCallId: "gc-1",
    });
    transcript.onApprovalRequest({
      type: "approval_request",
      origin: ["sess-a1", "sess-grand-9"],
      toolCall: nestedCall,
      reason: { kind: "policy", rule: "block-rm" },
    });

    const waitingEn = projectFooterAgents(transcript, "en");
    expect(waitingEn).toHaveLength(3);
    expect(waitingEn[0]).toEqual({
      id: "sess-a1",
      label: "sub-a1",
      task: "Verify build",
      detail: "exec_command Run vitest ($ vitest run)",
      toolCount: 1,
      tokens: 650,
      startedAtMs: expect.any(Number),
    });
    expect(waitingEn[2]).toEqual({
      id: "sess-grand-9",
      label: "Subagent d-9",
      detail: "waiting approval: exec_command",
      toolCount: 1,
      startedAtMs: expect.any(Number),
      waiting: true,
    });
    const waitingZh = projectFooterAgents(transcript, "zh");
    expect(waitingZh).toHaveLength(3);
    expect(waitingZh[0]).toEqual({
      id: "sess-a1",
      label: "sub-a1",
      task: "Verify build",
      detail: "exec_command Run vitest ($ vitest run)",
      toolCount: 1,
      tokens: 650,
      startedAtMs: expect.any(Number),
    });
    expect(waitingZh[2]).toEqual({
      id: "sess-grand-9",
      label: "子 Agent d-9",
      detail: "等待审批：exec_command",
      toolCount: 1,
      startedAtMs: expect.any(Number),
      waiting: true,
    });

    // After grandchild approval resolves and `sess-a1`'s tool finishes, the grandchild clears while `toolCount` persists.
    transcript.handle(
      withOrigin(withOrigin(approvalDecision("allow", "gc-1"), "sess-grand-9"), "sess-a1"),
    );
    transcript.handle(
      withOrigin(
        toolCallOutput({ toolCallId: "ct-1", output: "ok", status: "completed" }),
        "sess-a1",
      ),
    );
    const settled = projectFooterAgents(transcript, "en")[0]!;
    expect(settled.waiting).toBeUndefined();
    expect(settled.toolCount).toBe(1);
    expect(settled.task).toBe("Verify build");
    expect(settled.detail).toBe("Verify build");
  });

  it("attributes nested approvals to the owning leaf when both runtimes exist without resurrecting or marking ancestors waiting", () => {
    const transcript = new Transcript();
    transcript.handle(
      withOrigin(userText("Coordinate workers", "parent_agent"), "sess-parent-101"),
    );
    transcript.onApprovalRequest({
      type: "approval_request",
      origin: ["sess-parent-101", "sess-leaf-202"],
      toolCall: toolCall({
        name: "exec_command",
        arguments: JSON.stringify({ cmd: "echo ok" }),
        toolCallId: "nested-leaf-1",
      }),
    });

    // Without runtime entries, only the owning leaf waits (not the first ancestor).
    expect(projectFooterAgents(transcript, "en")).toEqual([
      {
        id: "sess-leaf-202",
        label: "Subagent 202",
        detail: "waiting approval: exec_command",
        toolCount: 1,
        startedAtMs: expect.any(Number),
        waiting: true,
      },
    ]);

    // When A.running=false and B.running=true, only B waits and A must not be resurrected.
    transcript.onTaskState({
      type: "task_state",
      state: "idle",
      subagents: [
        { sessionId: "sess-parent-101", subagentId: "sub-a", running: false },
        { sessionId: "sess-leaf-202", subagentId: "sub-b", running: true },
      ],
    });
    expect(projectFooterAgents(transcript, "en")).toEqual([
      {
        id: "sess-leaf-202",
        label: "sub-b",
        detail: "waiting approval: exec_command",
        toolCount: 1,
        startedAtMs: expect.any(Number),
        waiting: true,
      },
    ]);
    expect(
      collectSubagentSnapshots(transcript).map((s) => ({
        id: s.sessionId,
        status: s.status,
        approvals: s.waitingApprovals.length,
      })),
    ).toEqual([
      { id: "sess-parent-101", status: "idle", approvals: 0 },
      { id: "sess-leaf-202", status: "waiting", approvals: 1 },
    ]);

    // When both A and B are running, A stays running and only B waits.
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "sess-parent-101", subagentId: "sub-a", running: true },
        { sessionId: "sess-leaf-202", subagentId: "sub-b", running: true },
      ],
    });
    expect(projectFooterAgents(transcript, "en")).toEqual([
      {
        id: "sess-parent-101",
        label: "sub-a",
        task: "Coordinate workers",
        detail: "Coordinate workers",
        startedAtMs: expect.any(Number),
      },
      {
        id: "sess-leaf-202",
        label: "sub-b",
        detail: "waiting approval: exec_command",
        toolCount: 1,
        startedAtMs: expect.any(Number),
        waiting: true,
      },
    ]);
    expect(
      collectSubagentSnapshots(transcript).map((s) => ({
        id: s.sessionId,
        status: s.status,
        approvals: s.waitingApprovals.length,
      })),
    ).toEqual([
      { id: "sess-parent-101", status: "running", approvals: 0 },
      { id: "sess-leaf-202", status: "waiting", approvals: 1 },
    ]);
  });

  it("caches results per transcript version and invalidates cleanly on reset", () => {
    const transcript = new Transcript();
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [{ sessionId: "sess-cache-1", subagentId: "worker-1", running: true }],
    });

    const first = projectFooterAgents(transcript, "en");
    const second = projectFooterAgents(transcript, "en");
    expect(second).toBe(first);

    transcript.reset();
    expect(projectFooterAgents(transcript, "en")).toEqual([]);
  });

  it("projects stripped task alongside live action and clock-skew-safe startedAtMs without leaking grandchild tokens", () => {
    const baseMs = Date.parse("2026-12-16T00:00:00.000Z");
    const skewNowMs = baseMs + 10 * 60 * 1000;
    const at = <M extends { timestamp: string }>(offsetMs: number, msg: M): M => ({
      ...msg,
      timestamp: new Date(baseMs + offsetMs).toISOString(),
    });

    const transcript = new Transcript();
    transcript.handle(
      withOrigin(
        at(0, userText("Caller agent: default_agent. Audit auth middleware", "parent_agent")),
        "sess-work-1",
      ),
    );
    transcript.handle(
      withOrigin(
        at(
          15_000,
          toolCall({
            name: "read_file",
            arguments: JSON.stringify({ file_path: "src/auth.ts" }),
            toolCallId: "rf-1",
          }),
        ),
        "sess-work-1",
      ),
    );
    // Child own tokens (1200) must stay isolated from nested grandchild tokens (800).
    transcript.handle(
      withOrigin(
        at(
          15_000,
          tokenUsage(
            { cache_read: 600, cache_write: 400, output: 200, total: 1200 },
            { cache_read: 600, cache_write: 400, output: 200, total: 1200 },
          ),
        ),
        "sess-work-1",
      ),
    );
    transcript.handle(
      withOrigin(
        withOrigin(
          at(
            15_200,
            tokenUsage(
              { cache_read: 500, cache_write: 200, output: 100, total: 800 },
              { cache_read: 500, cache_write: 200, output: 100, total: 800 },
            ),
          ),
          "sess-grand-2",
        ),
        "sess-work-1",
      ),
    );
    transcript.handle(
      withOrigin(
        at(1000, userText("Caller agent: default_agent.", "parent_agent")),
        "sess-empty-1",
      ),
    );
    transcript.onTaskState({
      type: "task_state",
      state: "running",
      subagents: [
        { sessionId: "sess-work-1", subagentId: "auditor", running: true },
        { sessionId: "sess-empty-1", subagentId: "preamble-only", running: true },
      ],
    });

    const agents = projectFooterAgents(transcript, "en", { nowMs: skewNowMs });
    expect(agents).toEqual([
      {
        id: "sess-work-1",
        label: "auditor",
        task: "Audit auth middleware",
        detail: "read_file src/auth.ts",
        toolCount: 1,
        tokens: 1200,
        startedAtMs: skewNowMs - 15_000,
      },
      {
        id: "sess-empty-1",
        label: "preamble-only",
        startedAtMs: skewNowMs,
      },
    ]);
    expect("task" in agents[1]!).toBe(false);
    expect("detail" in agents[1]!).toBe(false);
  });
});

describe("nested and policy-reason approval projection and rendering", () => {
  it("preserves pending.key, pending.origin (single and multi-hop), and pending.reason when tc.origin is absent", () => {
    const transcript = new Transcript();
    // Server sends `event.origin` on the approval_request envelope while `toolCall.origin` is absent.
    const nestedTc = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({
        description: "Delete temporary build files",
        cmd: "rm -rf dist && echo done",
        workdir: "packages/cli",
      }),
      toolCallId: "call-nested-1",
    });
    transcript.onApprovalRequest({
      type: "approval_request",
      origin: ["sess-parent-111", "sess-child-222"],
      toolCall: nestedTc,
      reason: { kind: "policy", rule: "confirm-destructive-rm" },
    });

    const pending = [...transcript.pendingApprovals.values()][0]!;
    const req = projectApprovalRequest(nestedTc, pending);

    expect(req.id).toBe(pending.key);
    expect(req.id).toBe("sess-parent-111/sess-child-222:call-nested-1");
    expect(req.origin).toBe("agent-111 › agent-222");
    expect(req.reason).toEqual({ kind: "policy", rule: "confirm-destructive-rm" });
    expect(req.explanation).toBe("Delete temporary build files");
    expect(req.payload).toBe("rm -rf dist && echo done");
    expect(req.summary).toBe("workdir: packages/cli");

    // Normal main-session approval omits `origin` and `reason` (never fabricates a policy reason).
    const normalTc = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "git status" }),
      toolCallId: "call-main-1",
    });
    const normalReq = projectApprovalRequest(normalTc);
    expect(normalReq.id).toBe(":call-main-1");
    expect("origin" in normalReq).toBe(false);
    expect("reason" in normalReq).toBe(false);
  });

  it("renders requesting subagent and policy rule clearly in EN/ZH with sanitization, NO_COLOR, and 60x18 / 52x7 budgets", async () => {
    const longCmd = Array.from({ length: 24 }, (_, i) => `echo "step ${i + 1}"`).join("\n");
    const req = projectApprovalRequest(
      toolCall({
        name: "exec_command",
        arguments: JSON.stringify({
          description: "Deploy release",
          cmd: longCmd,
          workdir: "packages/cli",
        }),
        toolCallId: "ap-sub-1",
      }),
      {
        key: "sess-abc123:ap-sub-1",
        toolCallId: "ap-sub-1",
        tag: "agent-123-tool-b-1",
        origin: ["sess-abc123"],
        toolCall: toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: longCmd }),
          toolCallId: "ap-sub-1",
        }),
        preview: "exec_command <- Deploy release",
        filePayload: null,
        reason: { kind: "policy", rule: "deploy-prod\x1b]0;PWN\x07\u202e\r" },
      },
    );

    // 1. Narrow 60x18 CJK viewport keeps subagent + policy headers pinned while paging to the tail.
    const colorTerm = new FakeTerminal(60, 18);
    const screen = trackScreen(
      createTuiScreen({ approvalGuardMs: 0, terminal: colorTerm, locale: "en", color: true }),
    );
    screen.start();
    const decision = screen.requestApproval(req);

    const enLines = screen.getRenderedLines(60);
    expect(enLines.length).toBeLessThanOrEqual(18);
    for (const line of enLines) expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    const enPlain = stripTerminalSequences(enLines.join("\n"));
    expect(enPlain).toContain("Run this command?");
    expect(enPlain).toContain("  Subagent: agent-123");
    expect(enPlain).toContain("  Policy rule: deploy-prod");
    expect(enPlain).toContain("  Model explanation: Deploy release");
    expect(enPlain).toContain("  Command:");
    expect(enPlain).toContain("step 1");
    expect(enPlain).not.toContain("step 24");
    expect(enPlain).not.toMatch(/PWN|\u202e|\r/);

    // Paging to End reaches step 24 + workdir while keeping Subagent and Policy rule visible.
    colorTerm.send("\x1bOF");
    const tailPlain = stripTerminalSequences(screen.getRenderedLines(60).join("\n"));
    expect(tailPlain).toContain("  Subagent: agent-123");
    expect(tailPlain).toContain("  Policy rule: deploy-prod");
    expect(tailPlain).toContain("step 24");
    expect(tailPlain).toContain("workdir: packages/cli");

    // Switching locale mid-approval updates subagent and policy labels to Chinese cleanly.
    screen.setLocale("zh");
    const zhLines = screen.getRenderedLines(60);
    expect(zhLines.length).toBeLessThanOrEqual(18);
    for (const line of zhLines) expect(visibleWidth(line)).toBeLessThanOrEqual(60);
    const zhPlain = stripTerminalSequences(zhLines.join("\n"));
    expect(zhPlain).toContain("运行此命令？");
    expect(zhPlain).toContain("  子 Agent：agent-123");
    expect(zhPlain).toContain("  命令策略规则：deploy-prod");

    colorTerm.send("n");
    expect(await decision).toEqual({
      id: "sess-abc123:ap-sub-1",
      decision: "deny",
      optionId: "deny",
    });

    // 2. NO_COLOR emits zero ANSI escapes and handles empty policy rule + compact 52x7 viewport.
    const plainTerm = new FakeTerminal(80, 24);
    const plain = trackScreen(
      createTuiScreen({ approvalGuardMs: 0, terminal: plainTerm, locale: "en", color: false }),
    );
    plain.start();
    plain.setApproval({
      id: "ap-empty-rule",
      toolName: "exec_command",
      origin: "agent-999\x1b[31m\u200b",
      reason: { kind: "policy", rule: " \x1b[32m " },
      payload: "rm -rf /tmp/a\nrm -rf /tmp/b\nrm -rf /tmp/c",
    });
    const plainOut = plain.getRenderedLines(80).join("\n");
    expect(plainOut).not.toContain("\x1b");
    expect(plainOut).not.toContain("\u200b");
    expect(plainOut).toContain("  Subagent: agent-999");
    expect(plainOut).toContain("  Policy rule requires approval");

    plainTerm.resize(52, 7);
    const compactLines = plain.getRenderedLines(52);
    expect(compactLines.length).toBeLessThanOrEqual(7);
    for (const line of compactLines) expect(visibleWidth(line)).toBeLessThanOrEqual(52);
    expect(compactLines.join("\n")).toContain("rm -rf /tmp/a");
  });
});
