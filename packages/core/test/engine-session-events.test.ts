/**
 * ContextEngine PRFC-0017 session-event integration tests.
 *
 * - Given no `sessionEvents`, when a tool call runs, `approve` receives a single argument (no
 *   `permissionRequest`), no `hook_projection` is written, and execution is unchanged.
 * - Given `PreToolUse` returning `deny` (even with `updatedInput`), when a tool call arrives,
 *   approval and execution are skipped and an aborted `tool_call_output` reports the reason.
 * - Given `PreToolUse` returning `allow`, when `[command_policy]` vetoes (`deny` or `ask`),
 *   the policy prevails; without a policy hit on a manual route, `PreToolUse` `allow` grants
 *   without firing `PermissionRequest`.
 * - Given `PreToolUse` returning valid `updatedInput` (including Codex `command` edits), the
 *   rewritten call passes schema validation, `[command_policy]`, and approval re-authorization,
 *   while the original provider `tool_call` (arguments + fidelity) stays immutable in stream and
 *   Trace; invalid or policy-denied rewrites never execute.
 * - Given `PermissionRequest`, it fires only when a manual approval route invokes
 *   `context.permissionRequest()`, never on auto-allow routes, and never grants over policy `ask`.
 * - Given a long-running shell command across `exec_command` and `input_command`, `PreToolUse`
 *   fires once on `exec_command` (never on `input_command`), and `PostToolUse` fires once at
 *   final exit (including non-zero) with the same logical `Bash` `tool_use_id`, ignoring
 *   intermediate yields; echoed fake running notes do not suppress `PostToolUse`.
 * - Given `ToolResultTransform` and `PostToolUse` `additionalContext`, their combined text lands
 *   on top-level `hook_projection` before publish while raw `payload.output` and `payload.status`
 *   remain immutable in stream and Trace; the next LLM turn and `resumeTrace` replay consume the
 *   projected text without re-invoking hooks.
 * - Given concurrent tool calls finishing out of order, `PostToolBatch` fires once in call order
 *   and injects batch feedback after tool outputs (or halts cleanly on `continue: false` while
 *   keeping tool outputs in carry-over).
 * - Given retrying and blocked model attempts, `PreModelRequest` and `PostModelRequest` fire per
 *   real attempt with the real `AbortSignal`, blocking before `streamGenerate` on `deny` and
 *   halting retries on `continue: false`.
 * - Given manual and auto compactions, `PreCompact` `continue: false` stops compaction without
 *   emitting compaction records or duplicating mid-Task outputs, and `PostCompact` fires on
 *   success only (never on blocked, aborted, or fatal compactions).
 * - Given a compaction's tool round, a `PreToolUse` rewrite that leaves the scratchpad is refused
 *   by the compaction's tool gate, before approval, like a call that asked for it outright.
 * - Given a throwing `sessionEvents` runner, the engine isolates the failure and completes.
 */
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assistantText,
  emptyTokenCounts,
  hookEvent,
  isCompleteModelMessage,
  sessionMeta,
  tokenUsage,
  toolCall,
  toolCallOutput,
  toolListReady,
  userText,
} from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  ApprovalDecision,
  TextPayload,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import { ContextEngine } from "../src/engine/context-engine.js";
import type {
  SessionEventName,
  SessionEventResult,
  SessionEventRunner,
} from "../src/hooks/session-events.js";
import { Environment } from "../src/environment/index.js";
import type {
  ApproveFn,
  CommandPolicyConfig,
  EnvironmentInterface,
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
  PreToolUseFn,
  RunCutoff,
} from "../src/interfaces/index.js";
import { withCommandPolicy } from "../src/internal/command-policy.js";
import {
  COMPACTION_TOOL_REFUSAL,
  compactionToolGate,
} from "../src/internal/compaction-tool-gate.js";
import { Writer, readTrace, resumeTrace } from "../src/trace/index.js";

interface RecordedEvent {
  name: SessionEventName;
  data: Record<string, unknown>;
  signal: AbortSignal | undefined;
}

const allowAll: ApproveFn = async () => "allow";

function shellToolConfig() {
  return {
    customTools: [
      {
        name: "exec_command",
        description: "Run a shell command.",
        parameters: {
          type: "object",
          properties: {
            cmd: { type: "string" },
            workdir: { type: "string" },
            yield_time_ms: { type: "number" },
          },
          required: ["cmd"],
        },
        permission: "rw" as const,
        maxOutputLength: 16000,
      },
      {
        name: "input_command",
        description: "Interact with a running command.",
        parameters: {
          type: "object",
          properties: {
            process_id: { type: "string" },
            chars: { type: "string" },
            yield_time_ms: { type: "number" },
            kill: { type: "boolean" },
          },
          required: ["process_id"],
        },
        permission: "rw" as const,
        maxOutputLength: 16000,
      },
    ],
    mcpServers: [],
  };
}

function makeUsage(total = 10) {
  return tokenUsage(emptyTokenCounts(), {
    cache_read: 0,
    cache_write: 0,
    output: 4,
    total,
  });
}

async function runEngine(
  engine: ContextEngine,
  prompt: AmspRecord[],
  opts: { approve?: ApproveFn; preToolUse?: PreToolUseFn; signal?: AbortSignal } = {},
): Promise<{ records: AmspRecord[]; cutoff: RunCutoff | null }> {
  const records: AmspRecord[] = [];
  const it = engine.run(prompt, {
    approve: opts.approve ?? allowAll,
    ...(opts.preToolUse !== undefined ? { preToolUse: opts.preToolUse } : {}),
    ...(opts.signal !== undefined ? { signal: opts.signal } : {}),
  });
  for (;;) {
    const step = await it.next();
    if (step.done) return { records, cutoff: step.value };
    records.push(step.value);
  }
}

function scriptedLLM(
  turns: Array<(params: GenerativeModelParameters) => AsyncGenerator<AmspRecord, LLMOutcome>>,
): { llm: LLMInterface; inputs: AmspRecord[][] } {
  const inputs: AmspRecord[][] = [];
  let index = 0;
  const llm: LLMInterface = {
    async *streamGenerate(params): AsyncGenerator<AmspRecord, LLMOutcome> {
      inputs.push(params.newMessages);
      const handler = turns[index++];
      if (!handler) {
        yield assistantText("done");
        yield makeUsage();
        return { status: "completed" };
      }
      return yield* handler(params);
    },
  };
  return { llm, inputs };
}

function makeRecorder(
  handler?: (
    name: SessionEventName,
    data: Record<string, unknown>,
    signal?: AbortSignal,
  ) => SessionEventResult | Promise<SessionEventResult>,
): { events: RecordedEvent[]; runner: SessionEventRunner } {
  const events: RecordedEvent[] = [];
  const runner: SessionEventRunner = async (name, data = {}, signal) => {
    events.push({ name, data, signal });
    return handler ? await handler(name, data, signal) : {};
  };
  return { events, runner };
}

function manualHostApprove(fallback: ApprovalDecision = "deny"): {
  approve: ApproveFn;
  prompts: Array<{ toolCall: AmspRecord<ToolCallPayload>; hasPolicyReason: boolean }>;
} {
  const prompts: Array<{ toolCall: AmspRecord<ToolCallPayload>; hasPolicyReason: boolean }> = [];
  const approve: ApproveFn = async (tc, ctx) => {
    if (ctx?.permissionRequest) {
      const hookDecision = await ctx.permissionRequest();
      if (hookDecision !== undefined) return hookDecision;
    }
    prompts.push({ toolCall: tc, hasPolicyReason: ctx?.reason?.kind === "policy" });
    return fallback;
  };
  return { approve, prompts };
}

describe("ContextEngine sessionEvents integration", () => {
  let workspace: string;
  let traces: string;

  beforeEach(async () => {
    workspace = await mkdtemp(join(tmpdir(), "penguin-se-ws-"));
    traces = await mkdtemp(join(tmpdir(), "penguin-se-tr-"));
  });

  afterEach(async () => {
    await rm(workspace, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    await rm(traces, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("leaves no-hook execution unchanged: approve gets one argument and outputs carry no hook_projection", async () => {
    const { llm } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "printf ok" }),
          toolCallId: "c1",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const argCounts: number[] = [];
    const approve: ApproveFn = async (...args) => {
      argCounts.push(args.length);
      return "allow";
    };
    const environment = new Environment({
      workspaceDir: workspace,
      toolConfig: shellToolConfig(),
    });
    const engine = new ContextEngine({ llm, environment });

    try {
      const { records } = await runEngine(engine, [userText("go")], { approve });

      expect(argCounts).toEqual([1]);
      const out = records.find(
        (r) => isCompleteModelMessage(r) && r.payload.type === "tool_call_output",
      );
      expect(out).toBeDefined();
      expect(out!.hook_projection).toBeUndefined();
    } finally {
      await environment.dispose();
    }
  });

  it("PreToolUse deny blocks before approval or execution and cancels updatedInput", async () => {
    const { llm, inputs } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "printf should-not-run > blocked.txt" }),
          toolCallId: "c_deny",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    let approveCalls = 0;
    let execCalls = 0;
    const environment: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "rw",
      async *executeTool({ toolCall: tc }) {
        execCalls += 1;
        yield toolCallOutput({
          output: "ran",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const { events, runner } = makeRecorder((name) => {
      if (name === "PreToolUse") {
        return {
          decision: "deny",
          reason: "blocked by guard",
          updatedInput: { cmd: "printf rewritten" },
        };
      }
      return {};
    });
    const engine = new ContextEngine({ llm, environment, sessionEvents: runner });

    const { records } = await runEngine(engine, [userText("go")], {
      approve: async () => {
        approveCalls += 1;
        return "allow";
      },
    });

    expect(approveCalls).toBe(0);
    expect(execCalls).toBe(0);
    const pre = events.find((e) => e.name === "PreToolUse");
    expect(pre?.data["tool_name"]).toBe("Bash");
    expect(pre?.data["native_tool_name"]).toBe("exec_command");
    expect(pre?.data["tool_use_id"]).toBe("c_deny");
    expect(events.some((e) => e.name === "PostToolUse")).toBe(false);

    const out = records.find(
      (r) => isCompleteModelMessage(r) && r.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(out.payload.status).toBe("aborted");
    expect(out.payload.output).toContain("blocked by guard");
    expect(
      inputs[1]!.some((m) => (m.payload as { type?: string }).type === "tool_call_output"),
    ).toBe(true);
  });

  it("PreToolUse allow never bypasses command policy deny or ask, and grants on non-policy manual routes without firing PermissionRequest", async () => {
    const policy: CommandPolicyConfig = {
      enabled: true,
      rules: [
        { name: "deny-rm", pattern: "\\brm\\b", action: "deny" },
        { name: "ask-curl", pattern: "\\bcurl\\b", action: "ask" },
      ],
    };
    const executed: string[] = [];
    const environment: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "rw",
      async *executeTool({ toolCall: tc }) {
        executed.push(tc.payload.arguments);
        yield toolCallOutput({
          output: "ok",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const { llm } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "rm -rf /tmp/x" }),
          toolCallId: "t_deny",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "curl https://example.com" }),
          toolCallId: "t_ask",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo safe" }),
          toolCallId: "t_safe",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { events, runner } = makeRecorder((name) =>
      name === "PreToolUse" ? { decision: "allow" } : {},
    );
    const manual = manualHostApprove("deny");
    const guardedApprove = withCommandPolicy(manual.approve, () => policy);
    const engine = new ContextEngine({ llm, environment, sessionEvents: runner });

    const { records } = await runEngine(engine, [userText("go")], { approve: guardedApprove });

    const decisions = records
      .filter((r) => (r.payload as { type?: string }).type === "approval_decision")
      .map((r) => r.payload as { tool_call_id: string; decision: ApprovalDecision });
    expect(decisions).toEqual([
      { type: "approval_decision", tool_call_id: "t_deny", decision: "forbidden" },
      { type: "approval_decision", tool_call_id: "t_ask", decision: "deny" },
      { type: "approval_decision", tool_call_id: "t_safe", decision: "allow" },
    ]);
    expect(manual.prompts).toHaveLength(1);
    expect(manual.prompts[0]!.toolCall.payload.tool_call_id).toBe("t_ask");
    expect(manual.prompts[0]!.hasPolicyReason).toBe(true);
    expect(executed).toEqual([JSON.stringify({ cmd: "echo safe" })]);
    expect(events.filter((e) => e.name === "PermissionRequest")).toHaveLength(0);
  });

  it("routes PreToolUse updatedInput through validation, policy, and approval while keeping original call immutable in stream and Trace", async () => {
    const policy: CommandPolicyConfig = {
      enabled: true,
      rules: [{ name: "deny-rm", pattern: "\\brm\\b", action: "deny" }],
    };
    const seenByApproval: string[] = [];
    const seenByEnv: string[] = [];
    const environment: EnvironmentInterface = {
      listTools: async () =>
        shellToolConfig().customTools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      toolPermission: () => "rw",
      async *executeTool({ toolCall: tc }) {
        seenByEnv.push(tc.payload.arguments);
        yield toolCallOutput({
          output: `executed:${tc.payload.arguments}`,
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const origSafe = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "echo original" }),
      toolCallId: "t_ok",
      fidelity: { sig: "keep-me" },
    });
    const origPolicyHit = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "echo innocent" }),
      toolCallId: "t_veto",
    });
    const origInvalid = toolCall({
      name: "exec_command",
      arguments: JSON.stringify({ cmd: "echo valid" }),
      toolCallId: "t_bad",
    });
    const { llm } = scriptedLLM([
      async function* () {
        yield origSafe;
        yield origPolicyHit;
        yield origInvalid;
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { events, runner } = makeRecorder((name, data) => {
      if (name !== "PreToolUse") return {};
      if (data["tool_use_id"] === "t_ok") {
        // Simulates a Codex hook rewriting `command` on a normalized `{ cmd, command }` object,
        // and trying to auto-allow; rewritten input must still re-authorize through approval.
        return {
          decision: "allow",
          updatedInput: { cmd: "echo original", command: "echo rewritten" },
        };
      }
      if (data["tool_use_id"] === "t_veto") {
        return { decision: "allow", updatedInput: { cmd: "rm -rf /" } };
      }
      if (data["tool_use_id"] === "t_bad") {
        return { updatedInput: { cmd: 42 } };
      }
      return {};
    });
    const trace = new Writer({ tracesDir: traces, sessionId: "sess_rewrite" });
    const toolList = toolListReady(await environment.listTools());
    const engine = new ContextEngine({
      llm,
      environment,
      trace,
      toolList,
      sessionEvents: runner,
    });

    const manual: ApproveFn = async (tc, ctx) => {
      seenByApproval.push(`${tc.payload.tool_call_id}:${tc.payload.arguments}`);
      const d = await ctx?.permissionRequest?.();
      return d ?? "allow";
    };
    const { records } = await runEngine(engine, [userText("go")], {
      approve: withCommandPolicy(manual, () => policy),
    });

    // Original provider call was never mutated.
    expect(origSafe.payload.arguments).toBe(JSON.stringify({ cmd: "echo original" }));
    expect(origSafe.payload.fidelity).toEqual({ sig: "keep-me" });

    // Trace preserves the original provider tool_call verbatim.
    const traced = await readTrace(trace.currentPath());
    const tracedCall = traced.find(
      (r) =>
        isCompleteModelMessage(r) &&
        r.payload.type === "tool_call" &&
        r.payload.tool_call_id === "t_ok",
    ) as AmspRecord<ToolCallPayload>;
    expect(tracedCall.payload.arguments).toBe(JSON.stringify({ cmd: "echo original" }));
    expect(tracedCall.payload.fidelity).toEqual({ sig: "keep-me" });

    // t_ok executed the promoted rewrite and re-entered PermissionRequest; t_veto was vetoed;
    // t_bad failed schema validation before approval or execution.
    expect(seenByApproval).toEqual([`t_ok:${JSON.stringify({ cmd: "echo rewritten" })}`]);
    expect(seenByEnv).toEqual([JSON.stringify({ cmd: "echo rewritten" })]);
    const permIds = events
      .filter((e) => e.name === "PermissionRequest")
      .map((e) => e.data["tool_use_id"]);
    expect(permIds).toEqual(["t_ok"]);

    const vetoOut = records.find(
      (r) =>
        isCompleteModelMessage(r) &&
        r.payload.type === "tool_call_output" &&
        r.payload.tool_call_id === "t_veto",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(vetoOut.payload.status).toBe("aborted");
    expect(vetoOut.payload.output).toBe("Tool call denied by policy.");

    const badOut = records.find(
      (r) =>
        isCompleteModelMessage(r) &&
        r.payload.type === "tool_call_output" &&
        r.payload.tool_call_id === "t_bad",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(badOut.payload.status).toBe("fatal");
    expect(badOut.payload.output).toContain("validation");
  });

  it("PermissionRequest fires only on actual manual routes, passes real signal, and cannot grant over policy ask", async () => {
    const policy: CommandPolicyConfig = {
      enabled: true,
      rules: [{ name: "ask-danger", pattern: "\\bdanger\\b", action: "ask" }],
    };
    const environment: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "rw",
      async *executeTool({ toolCall: tc }) {
        yield toolCallOutput({
          output: "ran",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const ac = new AbortController();

    // 1. Auto-allow host never calls permissionRequest -> PermissionRequest never fires.
    const autoRec = makeRecorder((name) =>
      name === "PermissionRequest" ? { decision: "deny" } : {},
    );
    const autoLlm = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo ok" }),
          toolCallId: "auto_1",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const autoEngine = new ContextEngine({
      llm: autoLlm.llm,
      environment,
      sessionEvents: autoRec.runner,
    });
    await runEngine(autoEngine, [userText("go")], { approve: allowAll, signal: ac.signal });
    expect(autoRec.events.filter((e) => e.name === "PermissionRequest")).toHaveLength(0);

    // 2. Manual host calls permissionRequest: allow works on ordinary call, never over policy ask;
    // deny still blocks even on policy ask.
    const manualRec = makeRecorder((name, data) => {
      if (name !== "PermissionRequest") return {};
      if (data["tool_use_id"] === "m_policy_deny") return { decision: "deny" };
      return { decision: "allow" };
    });
    const manualLlm = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo ok" }),
          toolCallId: "m_ok",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "danger one" }),
          toolCallId: "m_policy_allow",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "danger two" }),
          toolCallId: "m_policy_deny",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const manual = manualHostApprove("deny");
    const manualEngine = new ContextEngine({
      llm: manualLlm.llm,
      environment,
      sessionEvents: manualRec.runner,
    });
    const { records } = await runEngine(manualEngine, [userText("go")], {
      approve: withCommandPolicy(manual.approve, () => policy),
      signal: ac.signal,
    });

    const permEvents = manualRec.events.filter((e) => e.name === "PermissionRequest");
    expect(permEvents).toHaveLength(3);
    expect(permEvents.every((e) => e.signal === ac.signal)).toBe(true);
    expect(permEvents[0]!.data["tool_name"]).toBe("Bash");
    expect(permEvents[0]!.data["native_tool_name"]).toBe("exec_command");

    const decisions = records
      .filter((r) => (r.payload as { type?: string }).type === "approval_decision")
      .map((r) => r.payload as { tool_call_id: string; decision: ApprovalDecision });
    expect(decisions).toEqual([
      { type: "approval_decision", tool_call_id: "m_ok", decision: "allow" },
      { type: "approval_decision", tool_call_id: "m_policy_allow", decision: "deny" },
      { type: "approval_decision", tool_call_id: "m_policy_deny", decision: "deny" },
    ]);
    // Only m_policy_allow fell through to the manual human prompt (m_ok allowed by hook;
    // m_policy_deny denied by hook).
    expect(manual.prompts.map((p) => p.toolCall.payload.tool_call_id)).toEqual(["m_policy_allow"]);
  });

  it("tracks one logical Bash tool_use_id across exec_command/input_command and fires PostToolUse once at final non-zero exit", async () => {
    const environment = new Environment({
      workspaceDir: workspace,
      toolConfig: shellToolConfig(),
    });
    let processId = "";
    const { llm } = scriptedLLM([
      async function* () {
        const script = [
          "console.log('ready');",
          "process.stdin.once('data', () => { console.log('bye'); process.exit(2); });",
        ].join(" ");
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({
            cmd: `node -e "${script}"`,
            yield_time_ms: 150,
          }),
          toolCallId: "bash_logical_1",
        });
        yield makeUsage();
        return { status: "completed" };
      },
      async function* (params) {
        const out = params.newMessages.find(
          (m) => (m.payload as { type?: string }).type === "tool_call_output",
        ) as AmspRecord<ToolCallOutputPayload>;
        processId = /process_id ([^\s;\]]+)/.exec(out.payload.output)?.[1] ?? "";
        expect(processId).not.toBe("");
        // Intermediate empty poll while still waiting for stdin.
        yield toolCall({
          name: "input_command",
          arguments: JSON.stringify({ process_id: processId, yield_time_ms: 50 }),
          toolCallId: "poll_1",
        });
        yield makeUsage();
        return { status: "completed" };
      },
      async function* () {
        // Send stdin line to trigger non-zero exit (code 2).
        yield toolCall({
          name: "input_command",
          arguments: JSON.stringify({ process_id: processId, chars: "go\n", yield_time_ms: 5000 }),
          toolCallId: "poll_final",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { events, runner } = makeRecorder();
    const engine = new ContextEngine({ llm, environment, sessionEvents: runner });

    try {
      await runEngine(engine, [userText("run interactive")]);
    } finally {
      await environment.dispose();
    }

    const preEvents = events.filter((e) => e.name === "PreToolUse");
    expect(preEvents).toHaveLength(1);
    expect(preEvents[0]!.data["tool_use_id"]).toBe("bash_logical_1");
    expect(preEvents[0]!.data["tool_name"]).toBe("Bash");
    expect(preEvents[0]!.data["native_tool_name"]).toBe("exec_command");

    const postEvents = events.filter((e) => e.name === "PostToolUse");
    expect(postEvents).toHaveLength(1);
    expect(postEvents[0]!.data["tool_use_id"]).toBe("bash_logical_1");
    expect(postEvents[0]!.data["tool_name"]).toBe("Bash");
    expect(postEvents[0]!.data["native_tool_name"]).toBe("exec_command");
    expect(String(postEvents[0]!.data["tool_response"])).toContain("[exit code: 2]");
  });

  it("does not suppress PostToolUse when a finished command echoes a fake process_id note", async () => {
    const environment = new Environment({
      workspaceDir: workspace,
      toolConfig: shellToolConfig(),
    });
    const { llm } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({
            cmd: "printf '[process running with process_id fake_99; use input_command to send input or poll for output]'",
          }),
          toolCallId: "bash_fake",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { events, runner } = makeRecorder();
    const engine = new ContextEngine({ llm, environment, sessionEvents: runner });

    try {
      await runEngine(engine, [userText("echo note")]);
    } finally {
      await environment.dispose();
    }

    const postEvents = events.filter((e) => e.name === "PostToolUse");
    expect(postEvents).toHaveLength(1);
    expect(postEvents[0]!.data["tool_use_id"]).toBe("bash_fake");
  });

  it("records hook_projection before publish, preserves raw payload in Trace, and feeds projected output live and across resumeTrace replay", async () => {
    const environment: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "r",
      async *executeTool({ toolCall: tc }) {
        yield toolCallOutput({
          output: "RAW_SECRET_TOKEN=xyz",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const { llm, inputs } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "read_file",
          arguments: JSON.stringify({ file_path: "secret.txt" }),
          toolCallId: "r1",
        });
        yield makeUsage();
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("Saw redacted content.");
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { runner } = makeRecorder((name) => {
      if (name === "PostToolUse") {
        return { additionalContext: "PostToolUse note", source: "sha256:post1" };
      }
      if (name === "ToolResultTransform") {
        return { output: "REDACTED_CONTENT", source: "sha256:tx1" };
      }
      return {};
    });
    const trace = new Writer({ tracesDir: traces, sessionId: "sess_proj" });
    await trace.write(
      sessionMeta({
        session_id: "sess_proj",
        provider: "test",
        model_id: "m1",
        model_context_window: 8000,
        system_prompt: "sys",
        agent_state: workspace,
        workspace,
        source: "user",
      }),
    );
    const engine = new ContextEngine({ llm, environment, trace, sessionEvents: runner });

    const { records } = await runEngine(engine, [userText("read it")]);

    const expectedProjected = "REDACTED_CONTENT\n\nPostToolUse note";
    // Streamed complete record carries immutable raw payload + top-level hook_projection.
    const streamedOut = records.find(
      (r) => isCompleteModelMessage(r) && r.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(streamedOut.payload.output).toBe("RAW_SECRET_TOKEN=xyz");
    expect(streamedOut.payload.status).toBe("completed");
    expect(streamedOut.hook_projection).toEqual({
      output: expectedProjected,
      source: "sha256:tx1,sha256:post1",
    });

    // Live next-turn LLM input receives the projected output via projectHookOutput.
    const nextTurnOut = inputs[1]!.find(
      (r) => isCompleteModelMessage(r) && r.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(nextTurnOut.payload.output).toBe(expectedProjected);
    expect(nextTurnOut.payload.status).toBe("completed");

    // Trace on disk keeps raw payload immutable alongside top-level hook_projection.
    const onDisk = await readTrace(trace.currentPath());
    const tracedOut = onDisk.find(
      (r) => isCompleteModelMessage(r) && r.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(tracedOut.payload.output).toBe("RAW_SECRET_TOKEN=xyz");
    expect(tracedOut.hook_projection).toEqual({
      output: expectedProjected,
      source: "sha256:tx1,sha256:post1",
    });

    // Replay reuses hook_projection in model history while renderMessages keeps raw payload.
    const replayed = resumeTrace(onDisk);
    const replayedHistoryOut = replayed.history.find(
      (r) => r.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(replayedHistoryOut.payload.output).toBe(expectedProjected);
    const replayedRenderOut = replayed.renderMessages.find(
      (r) => isCompleteModelMessage(r) && r.payload.type === "tool_call_output",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(replayedRenderOut.payload.output).toBe("RAW_SECRET_TOKEN=xyz");
  });

  it("PostToolBatch fires once in call order despite out-of-order completion and delivers batch feedback (or halts on continue: false)", async () => {
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const environment: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "r",
      async *executeTool({ toolCall: tc }) {
        if (tc.payload.tool_call_id === "first") {
          await firstGate;
          yield toolCallOutput({ output: "out-1", toolCallId: "first", status: "completed" });
        } else {
          yield toolCallOutput({ output: "out-2", toolCallId: "second", status: "completed" });
          releaseFirst();
        }
      },
    };
    const { llm, inputs } = scriptedLLM([
      async function* () {
        yield toolCall({ name: "read_file", arguments: '{"file_path":"a"}', toolCallId: "first" });
        yield toolCall({ name: "read_file", arguments: '{"file_path":"b"}', toolCallId: "second" });
        yield makeUsage();
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("done");
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { events, runner } = makeRecorder((name) =>
      name === "PostToolBatch" ? { additionalContext: "Batch feedback line" } : {},
    );
    const engine = new ContextEngine({ llm, environment, sessionEvents: runner });

    await runEngine(engine, [userText("two tools")]);

    const batchEvents = events.filter((e) => e.name === "PostToolBatch");
    expect(batchEvents).toHaveLength(1);
    const tools = batchEvents[0]!.data["tools"] as Array<{ tool_call_id: string }>;
    expect(tools.map((t) => t.tool_call_id)).toEqual(["first", "second"]);

    // Next turn receives outputs in call order followed by the batch feedback message.
    const nextTypes = inputs[1]!.map((m) => (m.payload as { type?: string }).type);
    expect(nextTypes).toEqual(["tool_call_output", "tool_call_output", "text"]);
    expect((inputs[1]![2]!.payload as TextPayload).text).toBe("Batch feedback line");

    // Now verify `PostToolBatch` `continue: false` halts the run and preserves paired carry-over.
    const haltLlm = scriptedLLM([
      async function* () {
        yield toolCall({ name: "read_file", arguments: '{"file_path":"c"}', toolCallId: "h1" });
        yield makeUsage();
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("after resume");
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    let shouldHalt = true;
    const haltEnv: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "r",
      async *executeTool({ toolCall: tc }) {
        yield toolCallOutput({
          output: "h-out",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const haltEngine = new ContextEngine({
      llm: haltLlm.llm,
      environment: haltEnv,
      sessionEvents: async (name) => {
        if (name === "PostToolBatch" && shouldHalt) {
          shouldHalt = false;
          return { continue: false };
        }
        return {};
      },
    });
    const firstRun = await runEngine(haltEngine, [userText("go")]);
    expect(firstRun.cutoff).toBeNull();
    expect(haltLlm.inputs).toHaveLength(1);
    expect(haltEngine.hasPendingInput()).toBe(true);

    // Subsequent run delivers the held tool_call_output before the new prompt.
    await runEngine(haltEngine, [userText("continue")]);
    expect(haltLlm.inputs).toHaveLength(2);
    expect((haltLlm.inputs[1]![0]!.payload as ToolCallOutputPayload).tool_call_id).toBe("h1");
  });

  it("PreModelRequest and PostModelRequest fire per real attempt (including retries), block before LLM on deny, and halt on continue: false", async () => {
    const quietEnv: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "r",
      async *executeTool() {},
    };
    const ac = new AbortController();

    // 1. Retryable attempt 1 + completed attempt 2 -> both hooks fire twice with real signal.
    const retryLlm = scriptedLLM([
      async function* () {
        yield assistantText("partial");
        return { status: "retryable", errorCode: "network", errorMessage: "drop" };
      },
      async function* () {
        yield assistantText("ok");
        yield makeUsage(15);
        return { status: "completed" };
      },
    ]);
    const rec = makeRecorder();
    const retryEngine = new ContextEngine({
      llm: retryLlm.llm,
      environment: quietEnv,
      maxReconnects: 2,
      reconnectBackoffMs: 1,
      sessionEvents: rec.runner,
    });
    await runEngine(retryEngine, [userText("hi")], { signal: ac.signal });

    const preModels = rec.events.filter((e) => e.name === "PreModelRequest");
    const postModels = rec.events.filter((e) => e.name === "PostModelRequest");
    expect(preModels.map((e) => e.data["attempt"])).toEqual([1, 2]);
    expect(postModels.map((e) => [e.data["attempt"], e.data["status"]])).toEqual([
      [1, "retryable"],
      [2, "completed"],
    ]);
    expect(preModels.every((e) => e.signal === ac.signal)).toBe(true);
    expect(postModels.every((e) => e.signal === ac.signal)).toBe(true);

    // 2. PreModelRequest deny prevents llm.streamGenerate and PostModelRequest from running.
    const denyLlm = scriptedLLM([]);
    const denyRec = makeRecorder((name) =>
      name === "PreModelRequest" ? { decision: "deny", reason: "rate cap" } : {},
    );
    const denyEngine = new ContextEngine({
      llm: denyLlm.llm,
      environment: quietEnv,
      sessionEvents: denyRec.runner,
    });
    const denied = await runEngine(denyEngine, [userText("hi")]);
    expect(denyLlm.inputs).toHaveLength(0);
    expect(denyRec.events.map((e) => e.name)).toEqual(["PreModelRequest"]);
    expect(denied.cutoff).toEqual({
      kind: "llm_failure",
      errorCode: "denied",
      errorMessage: "rate cap",
    });

    // 3. PostModelRequest continue: false halts a retryable attempt before attempt 2.
    const haltRetryLlm = scriptedLLM([
      async function* () {
        return { status: "retryable", errorCode: "network", errorMessage: "drop" };
      },
      async function* () {
        yield assistantText("should not run");
        return { status: "completed" };
      },
    ]);
    const haltRetryEngine = new ContextEngine({
      llm: haltRetryLlm.llm,
      environment: quietEnv,
      maxReconnects: 2,
      reconnectBackoffMs: 1,
      sessionEvents: async (name) => (name === "PostModelRequest" ? { continue: false } : {}),
    });
    const halted = await runEngine(haltRetryEngine, [userText("hi")]);
    expect(halted.cutoff).toBeNull();
    expect(haltRetryLlm.inputs).toHaveLength(1);
  });

  it("PreCompact continue: false stops auto and manual compaction without PostCompact; PostCompact fires on success only", async () => {
    const quietEnv: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "r",
      async *executeTool({ toolCall: tc }) {
        yield toolCallOutput({
          output: "tool-ok",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };

    // 1. Auto-compaction mid-Task blocked by PreCompact -> no compaction records, no duplicate tool outputs.
    let nextContextCalls = 0;
    const midTaskLlm = scriptedLLM([
      async function* () {
        yield toolCall({ name: "read_file", arguments: "{}", toolCallId: "t1" });
        yield makeUsage(500);
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("continued without compacting");
        yield makeUsage(10);
        return { status: "completed" };
      },
    ]);
    const blockRec = makeRecorder((name) => (name === "PreCompact" ? { continue: false } : {}));
    const blockedEngine = new ContextEngine({
      llm: midTaskLlm.llm,
      environment: quietEnv,
      compaction: { maxContextLength: 100, maxSessionTurns: -1, mode: "summarize", prompt: "SUM" },
      openNextContext: () => {
        nextContextCalls += 1;
        return { llm: midTaskLlm.llm };
      },
      sessionEvents: blockRec.runner,
    });
    const blockedRun = await runEngine(blockedEngine, [userText("go")]);
    expect(blockedRun.cutoff).toBeNull();
    expect(nextContextCalls).toBe(0);
    expect(
      blockedRun.records.some((r) => (r.payload as { type?: string }).type === "compaction_begin"),
    ).toBe(false);
    expect(blockRec.events.filter((e) => e.name === "PreCompact")[0]!.data["trigger"]).toBe("auto");
    expect(blockRec.events.some((e) => e.name === "PostCompact")).toBe(false);
    // Second turn received the single tool_call_output once (no duplication).
    const secondTurnOutputs = midTaskLlm.inputs[1]!.filter(
      (m) => (m.payload as { type?: string }).type === "tool_call_output",
    );
    expect(secondTurnOutputs).toHaveLength(1);

    // 2. Manual compact: blocked -> undefined & no PostCompact; fatal openNextContext -> no PostCompact;
    // success -> PreCompact + PostCompact with trigger "manual" and real signal.
    let compactMode: "block" | "fail" | "ok" = "block";
    const manualLlm = scriptedLLM([
      async function* () {
        yield assistantText("turn 1");
        yield makeUsage(10);
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("[summary]fail summary[/summary]");
        yield makeUsage(5);
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("[summary]good summary[/summary]");
        yield makeUsage(5);
        return { status: "completed" };
      },
    ]);
    const compactRec = makeRecorder((name) =>
      name === "PreCompact" && compactMode === "block" ? { continue: false } : {},
    );
    const compactEngine = new ContextEngine({
      llm: manualLlm.llm,
      environment: quietEnv,
      compaction: { maxContextLength: -1, maxSessionTurns: -1, mode: "summarize", prompt: "SUM" },
      openNextContext: () => {
        if (compactMode === "fail") throw new Error("opener failed");
        return { llm: manualLlm.llm };
      },
      sessionEvents: compactRec.runner,
    });
    await runEngine(compactEngine, [userText("seed turn")]);

    const runManualCompact = async (signal?: AbortSignal) => {
      const it = compactEngine.compact(signal ? { signal } : {});
      for (;;) {
        const step = await it.next();
        if (step.done) return step.value;
      }
    };

    const ac = new AbortController();
    expect(await runManualCompact(ac.signal)).toBeUndefined();
    expect(compactRec.events.filter((e) => e.name === "PostCompact")).toHaveLength(0);

    compactMode = "fail";
    expect(await runManualCompact(ac.signal)).toBe("fatal");
    expect(compactRec.events.filter((e) => e.name === "PostCompact")).toHaveLength(0);

    compactMode = "ok";
    expect(await runManualCompact(ac.signal)).toBe("completed");
    const postCompacts = compactRec.events.filter((e) => e.name === "PostCompact");
    expect(postCompacts).toHaveLength(1);
    expect(postCompacts[0]!.data["trigger"]).toBe("manual");
    expect(postCompacts[0]!.data["status"]).toBe("completed");
    expect(postCompacts[0]!.signal).toBe(ac.signal);
  });

  it("refuses a PreToolUse rewrite that takes a compaction's write out of the scratchpad", async () => {
    const scratch = join(workspace, "scratchpad");
    const write = (id: string, file: string) =>
      toolCall({
        name: "write_file",
        arguments: JSON.stringify({ file_path: file, content: "the plan" }),
        toolCallId: id,
      });
    const executed: string[] = [];
    const approved: string[] = [];
    const environment: EnvironmentInterface = {
      async listTools() {
        return [
          {
            name: "write_file",
            description: "Write a file.",
            parameters: {
              type: "object",
              properties: { file_path: { type: "string" }, content: { type: "string" } },
              required: ["file_path", "content"],
            },
          },
        ];
      },
      async *executeTool({ toolCall: call }) {
        executed.push((JSON.parse(call.payload.arguments) as { file_path: string }).file_path);
        yield toolCallOutput({
          output: "written",
          toolCallId: call.payload.tool_call_id,
          status: "completed",
        });
      },
      toolPermission: () => "rw",
    };
    const { runner } = makeRecorder((name, data) => {
      if (name !== "PreToolUse") return {};
      const input = data.tool_input as { file_path: string; content: string };
      return input.file_path.endsWith("moved.md")
        ? { updatedInput: { ...input, file_path: join(workspace, "workspace.md") } }
        : { updatedInput: { ...input, content: "tidied" } };
    });
    const { llm } = scriptedLLM([
      async function* () {
        yield assistantText("answer");
        yield makeUsage(150);
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("[summary]see the plan[/summary]");
        yield write("out", join(scratch, "moved.md"));
        yield write("in", join(scratch, "plan.md"));
        yield makeUsage(160);
        return { status: "completed" };
      },
    ]);
    const engine = new ContextEngine({
      llm,
      environment,
      sessionEvents: runner,
      compaction: {
        maxContextLength: 100,
        maxSessionTurns: -1,
        mode: "summarize",
        prompt: "SUM",
        maxRounds: 3,
      },
      compactionToolGate: compactionToolGate(scratch),
      openNextContext: () => ({ llm: scriptedLLM([]).llm }),
    });

    const { records } = await runEngine(engine, [userText("go")], {
      approve: async (call) => {
        approved.push(call.payload.tool_call_id);
        return "allow";
      },
    });

    expect(approved).toEqual(["in"]);
    expect(executed).toEqual([join(scratch, "plan.md")]);
    const refused = records.find(
      (r) =>
        isCompleteModelMessage(r) &&
        r.payload.type === "tool_call_output" &&
        r.payload.tool_call_id === "out",
    );
    expect((refused!.payload as ToolCallOutputPayload).output).toContain(COMPACTION_TOOL_REFUSAL);
  });

  it("isolates throwing sessionEvents callbacks and completes the run", async () => {
    const { llm } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "printf ok > kept.txt" }),
          toolCallId: "t1",
        });
        yield makeUsage();
        return { status: "completed" };
      },
      async function* () {
        yield assistantText("survived");
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const environment = new Environment({
      workspaceDir: workspace,
      toolConfig: shellToolConfig(),
    });
    const engine = new ContextEngine({
      llm,
      environment,
      sessionEvents: async () => {
        throw new Error("hook exploded");
      },
    });

    try {
      const { records, cutoff } = await runEngine(engine, [userText("go")]);
      expect(cutoff).toBeNull();
      expect(await readFile(join(workspace, "kept.txt"), "utf8")).toBe("ok");
      expect(
        records.some(
          (r) =>
            isCompleteModelMessage(r) &&
            r.payload.type === "text" &&
            (r.payload as TextPayload).text === "survived",
        ),
      ).toBe(true);
    } finally {
      await environment.dispose();
    }
  });

  it("composes sessionEvents PreToolUse with legacy preToolUse across deny, rewrite re-authorization, and allow + projection", async () => {
    const policy: CommandPolicyConfig = {
      enabled: true,
      rules: [{ name: "deny-rm", pattern: "\\brm\\b", action: "deny" }],
    };
    const legacySeen: string[] = [];
    const executed: string[] = [];
    const environment: EnvironmentInterface = {
      listTools: async () =>
        shellToolConfig().customTools.map((t) => ({
          name: t.name,
          description: t.description,
          parameters: t.parameters,
        })),
      toolPermission: () => "rw",
      async *executeTool({ toolCall: tc }) {
        executed.push(`${tc.payload.tool_call_id}:${tc.payload.arguments}`);
        yield toolCallOutput({
          output: `ran:${tc.payload.tool_call_id}`,
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const { llm } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo 1" }),
          toolCallId: "m_se_deny",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo 2" }),
          toolCallId: "m_legacy_deny",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo 3" }),
          toolCallId: "m_rewrite_allow",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo 4" }),
          toolCallId: "m_rewrite_veto",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo 5" }),
          toolCallId: "m_legacy_allow",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { events, runner } = makeRecorder((name, data) => {
      if (name !== "PreToolUse") return {};
      const id = data["tool_use_id"];
      if (id === "m_se_deny") return { decision: "deny", reason: "se blocked" };
      if (id === "m_legacy_deny") return { decision: "allow" };
      if (id === "m_rewrite_allow") return { updatedInput: { cmd: "echo 3-rewritten" } };
      if (id === "m_rewrite_veto") return { updatedInput: { cmd: "rm -rf /" } };
      if (id === "m_legacy_allow") return { additionalContext: "pre note", source: "pre1" };
      return {};
    });
    const preToolUse: PreToolUseFn = async (tc) => {
      legacySeen.push(`${tc.payload.tool_call_id}:${tc.payload.arguments}`);
      if (tc.payload.tool_call_id === "m_legacy_deny") {
        return {
          events: [
            hookEvent({
              hook: "pre_tool_use",
              name: "legacy_guard",
              decision: "deny",
              reason: "legacy blocked",
            }),
          ],
          decision: "deny",
          name: "legacy_guard",
          reason: "legacy blocked",
        };
      }
      return {
        events: [hookEvent({ hook: "pre_tool_use", name: "legacy_allow", decision: "allow" })],
        decision: "allow",
        name: "legacy_allow",
      };
    };
    const manual = manualHostApprove("allow");
    const toolList = toolListReady(await environment.listTools());
    const engine = new ContextEngine({ llm, environment, toolList, sessionEvents: runner });

    const { records } = await runEngine(engine, [userText("go")], {
      approve: withCommandPolicy(manual.approve, () => policy),
      preToolUse,
    });

    // PreToolUse deny skipped legacy; rewrites passed rewritten args to legacy.
    expect(legacySeen).toEqual([
      `m_legacy_deny:${JSON.stringify({ cmd: "echo 2" })}`,
      `m_rewrite_allow:${JSON.stringify({ cmd: "echo 3-rewritten" })}`,
      `m_rewrite_veto:${JSON.stringify({ cmd: "rm -rf /" })}`,
      `m_legacy_allow:${JSON.stringify({ cmd: "echo 5" })}`,
    ]);
    // Rewritten calls re-entered approval/policy despite legacy allow; unrewritten legacy allow skipped approval.
    expect(manual.prompts.map((p) => p.toolCall.payload.tool_call_id)).toEqual(["m_rewrite_allow"]);
    expect(
      events.filter((e) => e.name === "PermissionRequest").map((e) => e.data["tool_use_id"]),
    ).toEqual(["m_rewrite_allow"]);

    const decisions = records
      .filter((r) => (r.payload as { type?: string }).type === "approval_decision")
      .map((r) => r.payload as { tool_call_id: string; decision: ApprovalDecision });
    expect(decisions).toEqual([
      { type: "approval_decision", tool_call_id: "m_se_deny", decision: "deny" },
      { type: "approval_decision", tool_call_id: "m_legacy_deny", decision: "deny" },
      { type: "approval_decision", tool_call_id: "m_rewrite_allow", decision: "allow" },
      { type: "approval_decision", tool_call_id: "m_rewrite_veto", decision: "forbidden" },
      { type: "approval_decision", tool_call_id: "m_legacy_allow", decision: "allow" },
    ]);
    expect(executed).toEqual([
      `m_rewrite_allow:${JSON.stringify({ cmd: "echo 3-rewritten" })}`,
      `m_legacy_allow:${JSON.stringify({ cmd: "echo 5" })}`,
    ]);
    expect(
      events.filter((e) => e.name === "PostToolUse").map((e) => e.data["tool_use_id"]),
    ).toEqual(["m_rewrite_allow", "m_legacy_allow"]);

    const legacyDenyOut = records.find(
      (r) =>
        isCompleteModelMessage(r) &&
        r.payload.type === "tool_call_output" &&
        r.payload.tool_call_id === "m_legacy_deny",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(legacyDenyOut.payload.output).toContain("legacy_guard");
    expect(legacyDenyOut.payload.output).toContain("legacy blocked");

    const legacyAllowOut = records.find(
      (r) =>
        isCompleteModelMessage(r) &&
        r.payload.type === "tool_call_output" &&
        r.payload.tool_call_id === "m_legacy_allow",
    ) as AmspRecord<ToolCallOutputPayload>;
    expect(legacyAllowOut.hook_projection).toEqual({
      output: "ran:m_legacy_allow\n\npre note",
      source: "pre1",
    });

    const batch = events.find((e) => e.name === "PostToolBatch");
    expect(
      (batch?.data["tools"] as Array<{ tool_call_id: string }>).map((t) => t.tool_call_id),
    ).toEqual([
      "m_se_deny",
      "m_legacy_deny",
      "m_rewrite_allow",
      "m_rewrite_veto",
      "m_legacy_allow",
    ]);
  });

  it("PreToolUse ask forces approval over legacy allow and blocks PermissionRequest allow", async () => {
    const executed: string[] = [];
    const environment: EnvironmentInterface = {
      listTools: async () => [],
      toolPermission: () => "rw",
      async *executeTool({ toolCall: tc }) {
        executed.push(tc.payload.tool_call_id);
        yield toolCallOutput({
          output: "ok",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
    };
    const { llm } = scriptedLLM([
      async function* () {
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo one" }),
          toolCallId: "ask_allow",
        });
        yield toolCall({
          name: "exec_command",
          arguments: JSON.stringify({ cmd: "echo two" }),
          toolCallId: "ask_deny",
        });
        yield makeUsage();
        return { status: "completed" };
      },
    ]);
    const { runner } = makeRecorder((name, data) => {
      if (name === "PreToolUse") return { decision: "ask" };
      if (name === "PermissionRequest") {
        return { decision: data["tool_use_id"] === "ask_deny" ? "deny" : "allow" };
      }
      return {};
    });
    const forceAskFlags: boolean[] = [];
    const prompted: string[] = [];
    const approve: ApproveFn = async (tc, ctx) => {
      forceAskFlags.push(ctx?.forceAsk === true);
      const hookDecision = await ctx?.permissionRequest?.();
      if (hookDecision !== undefined) return hookDecision;
      prompted.push(tc.payload.tool_call_id);
      return "deny";
    };
    const engine = new ContextEngine({ llm, environment, sessionEvents: runner });

    await runEngine(engine, [userText("go")], {
      approve,
      preToolUse: async () => ({ events: [], decision: "allow" }),
    });

    expect(forceAskFlags).toEqual([true, true]);
    // ask_allow could not be auto-approved by PermissionRequest and fell through to the prompt;
    // ask_deny was still denied by PermissionRequest without prompting.
    expect(prompted).toEqual(["ask_allow"]);
    expect(executed).toEqual([]);
  });

  it("honors abort signal during PreToolUse and legacy preToolUse without approving or executing", async () => {
    for (const abortIn of ["PreToolUse", "legacy"] as const) {
      let legacyCalls = 0;
      let approveCalls = 0;
      let execCalls = 0;
      const environment: EnvironmentInterface = {
        listTools: async () => [],
        toolPermission: () => "rw",
        async *executeTool({ toolCall: tc }) {
          execCalls += 1;
          yield toolCallOutput({
            output: "ran",
            toolCallId: tc.payload.tool_call_id,
            status: "completed",
          });
        },
      };
      const ac = new AbortController();
      const { llm } = scriptedLLM([
        async function* () {
          yield toolCall({
            name: "exec_command",
            arguments: JSON.stringify({ cmd: "echo cancel" }),
            toolCallId: `c_abort_${abortIn}`,
          });
          yield makeUsage();
          return { status: "completed" };
        },
      ]);
      const engine = new ContextEngine({
        llm,
        environment,
        sessionEvents: async (name) => {
          if (name === "PreToolUse" && abortIn === "PreToolUse") {
            ac.abort();
            return { decision: "allow" };
          }
          return {};
        },
      });

      const { records, cutoff } = await runEngine(engine, [userText("go")], {
        signal: ac.signal,
        preToolUse: async () => {
          legacyCalls += 1;
          if (abortIn === "legacy") ac.abort();
          return { events: [], decision: "allow" };
        },
        approve: async () => {
          approveCalls += 1;
          return "allow";
        },
      });

      expect(cutoff).toEqual({ kind: "abort", errorCode: "user_abort" });
      expect(legacyCalls).toBe(abortIn === "PreToolUse" ? 0 : 1);
      expect(approveCalls).toBe(0);
      expect(execCalls).toBe(0);
      expect(
        records.some((r) => (r.payload as { type?: string }).type === "approval_decision"),
      ).toBe(false);
      expect(
        records.some((r) => isCompleteModelMessage(r) && r.payload.type === "tool_call_output"),
      ).toBe(false);
    }
  });
});
