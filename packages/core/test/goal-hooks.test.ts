/**
 * The goal plugin's scripts, run the way the harness runs them — as Node subprocesses with
 * JSON on stdin — against a fake Trace and scratchpad: start.mjs writes GOAL.json and prints
 * the round-1 message; stop.mjs reads the round's usage off the Trace and decides.
 *
 * - A round spanning several Trace shards includes all uncached usage when checking its budget.
 * - A later round starts at its own injected input, without recounting the preceding round.
 * - Missing or foreign preceding shards preserve the available current-round usage.
 * - Unrecognized Trace names retain single-file accounting.
 * - A failed summarization request inside a `compaction_begin`..`compaction_end` span that
 *   still completed via hand-off does not abort the goal (and bills truncated summary usage),
 *   post-compaction turns in a rotated shard govern the round outcome without double-charging,
 *   and a failed, aborted, or unclosed compaction span or unclosed request in Trace-only mode
 *   stops it.
 * - On a live Session, aborting inside fallback `openNextContext` ends the goal at round 1
 *   without reviving on a later plain prompt, and an advisory Task-boundary opener failure
 *   continues the goal while the same opener failure mid-Task ends it as `aborted`.
 */
import { spawnSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  Session,
  Writer,
  assistantText,
  scriptStopHook,
  scriptUserPromptHook,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
} from "../src/index.js";
import type { AmspRecord, EnvironmentInterface, LLMInterface, LLMOutcome } from "../src/index.js";

const hooksDir = path.resolve(import.meta.dirname, "../../../plugins/goal/hooks");

let root: string;
let scratchpad: string;
let tracePath: string;
let goalFile: string;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-goal-plugin-"));
  scratchpad = path.join(root, "agents", "a1", "scratchpad", "s1");
  tracePath = path.join(root, "agents", "a1", "traces", "2026-08-29", "s1_001.jsonl");
  goalFile = path.join(scratchpad, "GOAL.json");
  await fs.mkdir(path.dirname(tracePath), { recursive: true });
});

afterEach(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

function run(
  script: string,
  input: unknown,
): { out: unknown; status: number | null; stderr: string } {
  const res = spawnSync(process.execPath, [path.join(hooksDir, script)], {
    input: JSON.stringify(input),
    encoding: "utf8",
    cwd: hooksDir,
  });
  const text = res.stdout.trim();
  return { out: text ? JSON.parse(text) : undefined, status: res.status, stderr: res.stderr };
}

const start = (prompt: string, budget = -1) =>
  run("start.mjs", {
    hook: "user_prompt",
    session_id: "s1",
    scratchpad_dir: scratchpad,
    prompt,
    budget,
  });
const stop = (extra: Record<string, unknown> = {}) =>
  run("stop.mjs", { hook: "stop", session_id: "s1", trace_path: tracePath, ...extra });

const meta = () => ({
  type: "session_meta",
  payload: { session_id: "s1", agent_state: path.join(root, "agents", "a1", "agent_state") },
});
const user = (text: string) => ({
  type: "model_msg",
  payload: { type: "text", role: "user", text },
});
// A round's protocol input the way the host records it: stamped `sender: "harness"`.
const harness = (text: string) => ({
  type: "model_msg",
  payload: { type: "text", role: "user", text, sender: "harness" },
});
const assistant = (text: string) => ({
  type: "model_msg",
  payload: { type: "text", role: "assistant", text },
});
const usage = (total: number, cacheRead = 0) => ({
  type: "event_msg",
  payload: {
    type: "token_usage",
    session: { total, cache_read: cacheRead, cache_write: 0, output: 0 },
    request: { total, cache_read: cacheRead, cache_write: 0, output: 0 },
  },
});
const requestBegin = () => ({
  type: "event_msg",
  payload: { type: "request_begin" },
});
const requestEnd = (status: string) => ({
  type: "event_msg",
  payload: { type: "request_end", status },
});
const compactionBegin = (reason = "context") => ({
  type: "event_msg",
  payload: { type: "compaction_begin", reason, mode: "summarize", context: 900, turns: 1 },
});
const compactionEnd = (status: string, extra: Record<string, unknown> = {}) => ({
  type: "event_msg",
  payload: { type: "compaction_end", reason: "context", mode: "summarize", status, ...extra },
});
const abort = () => ({ type: "event_msg", payload: { type: "abort", error_code: "user_abort" } });

async function writeTrace(records: unknown[], file = tracePath): Promise<void> {
  await fs.writeFile(file, records.map((r) => `${JSON.stringify(r)}\n`).join(""), "utf8");
}

async function readGoal(): Promise<Record<string, unknown>> {
  return JSON.parse(await fs.readFile(goalFile, "utf8")) as Record<string, unknown>;
}

async function setStatus(status: string): Promise<void> {
  const goal = await readGoal();
  await fs.writeFile(goalFile, JSON.stringify({ ...goal, status }), "utf8");
}

describe("start.mjs (the user_prompt hook)", () => {
  it("writes GOAL.json and prints the round-1 protocol message as context", async () => {
    const { out, status } = start("ship the landing page", 500);
    expect(status).toBe(0);
    expect(await readGoal()).toEqual({
      objective: "ship the landing page",
      status: "active",
      budget: 500,
      round: 1,
      tokens_used: 0,
    });
    const input = (out as { context: string }).context;
    // Plain text, no marker block: round 1 points at the user's own message instead of
    // restating the objective (the host sends this right behind it, stamped as harness).
    expect(input).toContain("sent automatically by goal mode");
    expect(input).toContain("The objective is the user message above");
    // No restatement paragraph on round 1 (the embedded file content still shows the field).
    expect(input).not.toContain("The user-provided objective");
    expect(input).not.toContain("[goal]");
    expect(input).toContain('"status": "active"');
    expect(input).toContain('"budget": 500');
  });

  it("rejects an empty prompt and treats a non-positive budget as none", async () => {
    expect(start("   ").status).not.toBe(0);
    start("obj", 0);
    expect((await readGoal()).budget).toBe(-1);
  });
});

describe("stop.mjs", () => {
  it("stays silent without a goal file, and after a goal an earlier run already ended", async () => {
    await writeTrace([meta(), user("hi"), assistant("hello"), usage(10)]);
    expect(stop().out).toBeUndefined();
    start("obj");
    // The hook's own endings carry `ended`; the model never writes it.
    await fs.writeFile(
      goalFile,
      JSON.stringify({ ...(await readGoal()), status: "aborted", ended: true }),
      "utf8",
    );
    expect(stop().out).toBeUndefined();
  });

  it("continues with the next round while the file stays active, counting the round's uncached usage", async () => {
    const { out: started } = start("obj", 1000);
    await writeTrace([
      meta(),
      usage(999),
      harness((started as { context: string }).context),
      assistant("working"),
      usage(100, 40),
      requestEnd("completed"),
      assistant("done for now"),
      usage(200, 50),
      requestEnd("completed"),
    ]);
    const { out } = stop();
    expect(out).toMatchObject({
      decision: "continue",
      output: { status: "active", round: 2, tokens_used: 210, budget: 1000 },
    });
    const input = (out as { input: string }).input;
    // Later rounds restate the objective from the file (the original message may be far
    // behind or compacted) — still plain text, no marker block.
    expect(input).toContain("sent automatically by goal mode");
    expect(input).toContain("obj");
    expect(input).toContain('"round": 2');
    expect(input).not.toContain("[goal]");
    expect(await readGoal()).toMatchObject({ status: "active", round: 2, tokens_used: 210 });
  });

  it("stops with the model's own verdict, keeping it in the file", async () => {
    const { out: started } = start("obj");
    await writeTrace([
      meta(),
      harness((started as { context: string }).context),
      assistant("all green"),
      usage(50),
    ]);
    await setStatus("complete");
    const { out } = stop();
    expect(out).toMatchObject({
      decision: "stop",
      output: { status: "complete", round: 1, tokens_used: 50 },
    });
    expect((out as { input?: string }).input).toBeUndefined();
    expect(await readGoal()).toMatchObject({ status: "complete", tokens_used: 50 });
  });

  it("a cut-off Task ends the goal as aborted: a user abort, a failed request, or the max_turns cap", async () => {
    for (const tail of [
      [abort()],
      [requestEnd("fatal")],
      [{ type: "event_msg", payload: { type: "abort", error_code: "max_turns" } }],
    ]) {
      const { out: started } = start("obj");
      await writeTrace([
        meta(),
        harness((started as { context: string }).context),
        assistant("partial"),
        usage(5),
        ...tail,
      ]);
      expect(stop().out).toMatchObject({ decision: "stop", output: { status: "aborted" } });
      expect((await readGoal()).status).toBe("aborted");
    }
  });

  it("a failed request that was retried and then completed does not count as a cutoff", async () => {
    const { out: started } = start("obj");
    await writeTrace([
      meta(),
      harness((started as { context: string }).context),
      requestEnd("retryable"),
      assistant("recovered"),
      usage(5),
      requestEnd("completed"),
    ]);
    expect(stop().out).toMatchObject({ decision: "continue", output: { round: 2 } });
  });

  it("continues when a compaction summarization request fails but compaction_end completes via hand-off, counting billed summary tokens", async () => {
    const { out: started } = start("obj", 1000);
    await writeTrace([
      meta(),
      harness((started as { context: string }).context),
      assistant("finished round work"),
      usage(80, 20),
      requestEnd("completed"),
      compactionBegin(),
      requestEnd("fatal"),
      compactionEnd("completed", {
        error_code: "rejected",
        error_message: "summary rejected",
      }),
    ]);
    expect(stop().out).toMatchObject({
      decision: "continue",
      output: { status: "active", round: 2, tokens_used: 60 },
    });
    expect(await readGoal()).toMatchObject({ status: "active", round: 2, tokens_used: 60 });

    // A recovered output_truncated summary still bills its tokens and can push the goal into wrapping_up.
    const { out: budgetStarted } = start("obj", 115);
    await writeTrace([
      meta(),
      harness((budgetStarted as { context: string }).context),
      assistant("finished round work"),
      usage(100),
      requestEnd("completed"),
      compactionBegin(),
      usage(30),
      requestEnd("fatal"),
      compactionEnd("completed", {
        error_code: "output_truncated",
        error_message: "truncated summary",
      }),
    ]);
    expect(stop().out).toMatchObject({
      decision: "continue",
      output: { status: "wrapping_up", round: 2, tokens_used: 130, budget: 115 },
    });
    expect(await readGoal()).toMatchObject({
      status: "wrapping_up",
      round: 2,
      tokens_used: 130,
      budget: 115,
    });
  });

  it("aborts in Trace-only mode when a compaction span ends fatal, aborted, or unclosed", async () => {
    for (const tail of [
      [compactionBegin(), requestEnd("fatal"), compactionEnd("fatal")],
      [
        compactionBegin(),
        requestEnd("completed"),
        compactionEnd("fatal", { error_message: "no client" }),
      ],
      [compactionBegin(), requestEnd("aborted"), compactionEnd("aborted")],
      [compactionBegin(), requestEnd("fatal")],
      [compactionBegin()],
      [compactionBegin(), requestEnd("completed")],
    ]) {
      const { out: started } = start("obj");
      await writeTrace([
        meta(),
        harness((started as { context: string }).context),
        assistant("finished round work"),
        usage(10),
        requestEnd("completed"),
        ...tail,
      ]);
      expect(stop().out).toMatchObject({ decision: "stop", output: { status: "aborted" } });
      expect(await readGoal()).toMatchObject({ status: "aborted", ended: true });
    }
  });

  it("lets post-compaction turns in a rotated shard govern the round outcome, preserves round-2 accounting, and survives single dropped Trace events", async () => {
    const dir = path.dirname(tracePath);
    const { out: started } = start("obj", 1000);
    await writeTrace(
      [
        meta(),
        harness((started as { context: string }).context),
        assistant("part 1"),
        usage(40),
        requestEnd("completed"),
        compactionBegin(),
        requestEnd("fatal"),
        compactionEnd("completed", { error_code: "rejected" }),
      ],
      path.join(dir, "s1_001.jsonl"),
    );
    tracePath = path.join(dir, "s1_002.jsonl");
    const shard2Round1 = [
      meta(),
      assistant("part 2"),
      usage(25),
      requestEnd("completed"),
      { ...requestEnd("fatal"), origin: ["sub-1"] },
    ];
    await writeTrace(shard2Round1);
    const round1Stop = stop().out as {
      decision: string;
      input: string;
      output: Record<string, unknown>;
    };
    expect(round1Stop).toMatchObject({
      decision: "continue",
      output: { status: "active", round: 2, tokens_used: 65 },
    });

    await writeTrace([
      ...shard2Round1,
      harness(round1Stop.input),
      requestBegin(),
      assistant("part 3 failed"),
      usage(10),
      requestEnd("fatal"),
    ]);
    expect(stop().out).toMatchObject({
      decision: "stop",
      output: { status: "aborted", round: 2, tokens_used: 75 },
    });
    expect(await readGoal()).toMatchObject({
      status: "aborted",
      round: 2,
      tokens_used: 75,
      ended: true,
    });

    // Trace-only fallback: dropping old shard's compaction_end resets at rotated session_meta,
    // while dropping new shard's fatal request_end leaves request_begin open and aborts.
    const { out: droppedStart } = start("obj", 1000);
    await writeTrace(
      [
        meta(),
        harness((droppedStart as { context: string }).context),
        usage(20),
        requestEnd("completed"),
        compactionBegin(),
        requestEnd("fatal"),
      ],
      path.join(dir, "s1_001.jsonl"),
    );
    await writeTrace([meta(), requestBegin(), assistant("ok"), usage(15), requestEnd("completed")]);
    expect(stop().out).toMatchObject({
      decision: "continue",
      output: { status: "active", round: 2, tokens_used: 35 },
    });

    const { out: droppedFatalStart } = start("obj", 1000);
    await writeTrace(
      [
        meta(),
        harness((droppedFatalStart as { context: string }).context),
        usage(20),
        requestEnd("completed"),
        compactionBegin(),
        compactionEnd("completed"),
      ],
      path.join(dir, "s1_001.jsonl"),
    );
    await writeTrace([meta(), requestBegin(), assistant("died mid-request"), usage(10)]);
    expect(stop().out).toMatchObject({
      decision: "stop",
      output: { status: "aborted", round: 1, tokens_used: 30 },
    });
  });

  it("runs one wrap-up round once the budget is reached, then ends as budget_limited", async () => {
    const { out: started } = start("obj", 100);
    await writeTrace([
      meta(),
      harness((started as { context: string }).context),
      assistant("spent"),
      usage(120),
    ]);
    const wrap = stop().out as {
      decision: string;
      input: string;
      reason: string;
      output: Record<string, unknown>;
    };
    expect(wrap).toMatchObject({
      decision: "continue",
      output: { status: "wrapping_up", round: 2 },
    });
    expect(wrap.input).toContain("reached its token budget");
    expect(wrap.reason).toContain("wrap-up");
    await writeTrace([meta(), harness(wrap.input), assistant("summary"), usage(10)]);
    expect(stop().out).toMatchObject({
      decision: "stop",
      output: { status: "budget_limited", round: 2, tokens_used: 130 },
    });
  });

  it("honors a truthful complete during the wrap-up round", async () => {
    const { out: started } = start("obj", 100);
    await writeTrace([meta(), harness((started as { context: string }).context), usage(120)]);
    const wrap = stop().out as { input: string };
    await writeTrace([meta(), harness(wrap.input), usage(10)]);
    await setStatus("complete");
    expect(stop().out).toMatchObject({ decision: "stop", output: { status: "complete" } });
  });

  it("a background completion notice inside the round does not reset the usage window", async () => {
    const { out: started } = start("obj", 1000);
    const notice =
      "[background_task_done]\nkind: command\nid: proc-1\nstatus: completed\n[/background_task_done]\n\nBackground command finished";
    await writeTrace([
      meta(),
      harness((started as { context: string }).context),
      assistant("working"),
      usage(100),
      requestEnd("completed"),
      // Steered into the round mid-Task: harness-stamped, but a report — not a boundary.
      harness(notice),
      assistant("absorbed the report"),
      usage(50),
      requestEnd("completed"),
    ]);
    expect(stop().out).toMatchObject({
      decision: "continue",
      output: { round: 2, tokens_used: 150 },
    });
  });

  it.each(["s1_001.jsonl", "legacy.jsonl", "other_002.jsonl", "s1_9007199254740992.jsonl"])(
    "counts available usage without a round input in %s",
    async (name) => {
      start("obj");
      tracePath = path.join(path.dirname(tracePath), name);
      await writeTrace([meta(), assistant("after compaction"), usage(30), usage(20)]);
      expect(stop().out).toMatchObject({
        decision: "continue",
        output: { round: 2, tokens_used: 50 },
      });
    },
  );

  it("counts usage across compaction shards and wraps up at the budget", async () => {
    const { out: started } = start("obj", 100);
    const dir = path.dirname(tracePath);
    await writeTrace(
      [meta(), usage(999), harness((started as { context: string }).context), usage(80, 20)],
      path.join(dir, "s1_998.jsonl"),
    );
    await writeTrace([meta(), usage(30)], path.join(dir, "s1_999.jsonl"));
    tracePath = path.join(dir, "s1_1000.jsonl");
    await writeTrace([meta(), usage(20), requestEnd("completed")]);
    const wrap = stop().out as { input: string };
    expect(wrap).toMatchObject({
      decision: "continue",
      output: { status: "wrapping_up", round: 2, tokens_used: 110 },
    });
    expect(await readGoal()).toMatchObject({ status: "wrapping_up", tokens_used: 110 });

    await writeTrace([meta(), usage(20), harness(wrap.input), usage(5)]);
    expect(stop().out).toMatchObject({
      decision: "stop",
      output: { status: "budget_limited", tokens_used: 115 },
    });
  });

  it("stops at the latest round input in a previous shard without recounting earlier usage", async () => {
    const { out: started } = start("obj", 1000);
    const firstRound = [meta(), harness((started as { context: string }).context), usage(90)];
    await writeTrace(firstRound);
    const next = stop().out as { input: string };
    await writeTrace([...firstRound, harness(next.input), usage(10)]);
    tracePath = path.join(path.dirname(tracePath), "s1_002.jsonl");
    await writeTrace([meta(), usage(20)]);
    expect(stop().out).toMatchObject({
      decision: "continue",
      output: { status: "active", round: 3, tokens_used: 120 },
    });
  });

  it.each(["missing", "foreign"])(
    "keeps available usage when the preceding shard is %s",
    async (kind) => {
      const { out: started } = start("obj", 100);
      await writeTrace([meta(), harness((started as { context: string }).context), usage(90)]);
      if (kind === "foreign") {
        await writeTrace(
          [{ type: "session_meta", payload: { session_id: "other" } }, usage(500)],
          path.join(path.dirname(tracePath), "s1_002.jsonl"),
        );
      }
      tracePath = path.join(path.dirname(tracePath), "s1_003.jsonl");
      await writeTrace([meta(), usage(20)]);
      expect(stop().out).toMatchObject({
        decision: "continue",
        output: { status: "active", tokens_used: 20 },
      });
    },
  );

  it("stops at the round cap", async () => {
    start("obj");
    await fs.writeFile(goalFile, JSON.stringify({ ...(await readGoal()), round: 100 }), "utf8");
    await writeTrace([meta(), usage(1)]);
    expect(stop().out).toMatchObject({
      decision: "stop",
      output: { status: "aborted", round: 100 },
    });
  });

  it("a file that no longer parses ends the goal as blocked and is moved aside", async () => {
    start("obj");
    await fs.writeFile(goalFile, "{ not json", "utf8");
    await writeTrace([meta(), usage(1)]);
    expect(stop().out).toMatchObject({ decision: "stop", output: { status: "blocked" } });
    await expect(fs.access(goalFile)).rejects.toThrow();
    await expect(fs.access(`${goalFile}.broken`)).resolves.toBeUndefined();
    // And the next stop is silent again.
    expect(stop().out).toBeUndefined();
  });

  it("ends the goal at round 1 when aborted inside fallback openNextContext and does not revive on a later plain prompt", async () => {
    const sessionId = "s-abort-opener";
    const sessionScratch = path.join(root, "agents", "a1", "scratchpad", sessionId);
    const tracesDir = path.join(root, "agents", "a1", "traces");
    const writer = new Writer({ tracesDir, sessionId, dateDir: "2026-08-29" });
    const ac = new AbortController();
    let call = 0;
    const llm1: LLMInterface = {
      async *streamGenerate() {
        call += 1;
        if (call === 1) {
          yield assistantText("round 1 reply");
          yield tokenUsage(
            { total: 900, cache_read: 0, cache_write: 0, output: 10 },
            { total: 900, cache_read: 0, cache_write: 0, output: 10 },
          );
          return { status: "completed" } satisfies LLMOutcome;
        }
        return {
          status: "fatal",
          errorCode: "rejected",
          errorMessage: "summary refused",
        } satisfies LLMOutcome;
      },
    };
    const plainInputs: string[] = [];
    const llm2: LLMInterface = {
      async *streamGenerate({ newMessages }) {
        for (const m of newMessages) {
          const text = (m.payload as { text?: string }).text;
          if (text) plainInputs.push(text);
        }
        yield assistantText("plain answer");
        yield tokenUsage(
          { total: 50, cache_read: 0, cache_write: 0, output: 5 },
          { total: 50, cache_read: 0, cache_write: 0, output: 5 },
        );
        return { status: "completed" } satisfies LLMOutcome;
      },
    };
    const env: EnvironmentInterface = {
      listTools: async () => [],
      executeTool: async function* ({ toolCall: tc }) {
        yield toolCallOutput({
          output: "ok",
          toolCallId: tc.payload.tool_call_id,
          status: "completed",
        });
      },
      toolPermission: () => "r",
    };
    const session = new Session({
      meta: {
        session_id: sessionId,
        provider: "custom",
        model_id: "m1",
        model_context_window: 1000,
        system_prompt: "sp",
        agent_state: path.join(root, "agents", "a1", "agent_state"),
        workspace: root,
        source: "user",
      },
      bootstrap: async () => ({ llm: llm1 }),
      openNextContext: async () => {
        ac.abort();
        return { llm: llm2 };
      },
      compaction: {
        mode: "summarize",
        maxContextLength: 500,
        maxSessionTurns: -1,
        prompt: "summarize",
      },
      environment: env,
      imagesDir: sessionScratch,
      modelHasVision: true,
      trace: writer,
      hooks: {
        userPrompt: [scriptUserPromptHook("goal", hooksDir, "start.mjs", { trigger: "host" })],
        stop: [scriptStopHook("goal", hooksDir, "stop.mjs", { timeoutS: 5 })],
      },
    });

    const started = await session.runUserPromptHook("goal", "ship feature", { budget: 2000 });
    const events: AmspRecord[] = [];
    for await (const msg of session.run(
      [userText("ship feature"), userText(started!.context!, "harness")],
      { signal: ac.signal },
    )) {
      events.push(msg);
    }

    const persisted = JSON.parse(
      await fs.readFile(path.join(sessionScratch, "GOAL.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(persisted).toMatchObject({ status: "aborted", round: 1, ended: true });

    const followUp: AmspRecord[] = [];
    for await (const msg of session.run([userText("unrelated question")])) {
      followUp.push(msg);
    }
    expect(
      followUp.some(
        (m) => m.type === "event_msg" && (m.payload as { type?: string }).type === "hook",
      ),
    ).toBe(false);
    expect(
      followUp.some(
        (m) => m.type === "model_msg" && (m.payload as { sender?: string }).sender === "harness",
      ),
    ).toBe(false);
    expect(plainInputs.at(-1)).toBe("unrelated question");
  });

  it("distinguishes advisory Task-boundary opener failure from fatal mid-Task opener failure against the same throwing opener", async () => {
    const runGoalWithThrowingOpener = async (midTask: boolean) => {
      const sessionId = midTask ? "s-midtask-opener" : "s-boundary-opener";
      const sessionScratch = path.join(root, "agents", "a1", "scratchpad", sessionId);
      const tracesDir = path.join(root, "agents", "a1", "traces");
      const writer = new Writer({ tracesDir, sessionId, dateDir: "2026-08-29" });
      const goalPath = path.join(sessionScratch, "GOAL.json");
      let turn = 0;
      const llm: LLMInterface = {
        async *streamGenerate() {
          turn += 1;
          if (midTask && turn === 1) {
            yield toolCall({ name: "noop", arguments: "{}", toolCallId: "tc1" });
            yield tokenUsage(
              { total: 900, cache_read: 0, cache_write: 0, output: 10 },
              { total: 900, cache_read: 0, cache_write: 0, output: 10 },
            );
            return { status: "completed" } satisfies LLMOutcome;
          }
          if (!midTask && turn === 1) {
            yield assistantText("round 1 done");
            yield tokenUsage(
              { total: 900, cache_read: 0, cache_write: 0, output: 10 },
              { total: 900, cache_read: 0, cache_write: 0, output: 10 },
            );
            return { status: "completed" } satisfies LLMOutcome;
          }
          if (turn === 2) {
            yield assistantText("[summary]short summary[/summary]");
            yield tokenUsage(
              { total: 50, cache_read: 0, cache_write: 0, output: 5 },
              { total: 950, cache_read: 0, cache_write: 0, output: 15 },
            );
            return { status: "completed" } satisfies LLMOutcome;
          }
          // Round 2 (only reached when advisory boundary compaction failure continued the goal):
          const current = JSON.parse(await fs.readFile(goalPath, "utf8")) as Record<
            string,
            unknown
          >;
          await fs.writeFile(goalPath, JSON.stringify({ ...current, status: "complete" }), "utf8");
          yield assistantText("round 2 complete");
          yield tokenUsage(
            { total: 40, cache_read: 0, cache_write: 0, output: 5 },
            { total: 100, cache_read: 0, cache_write: 0, output: 5 },
          );
          return { status: "completed" } satisfies LLMOutcome;
        },
      };
      const env: EnvironmentInterface = {
        listTools: async () => [],
        executeTool: async function* ({ toolCall: tc }) {
          yield toolCallOutput({
            output: "ok",
            toolCallId: tc.payload.tool_call_id,
            status: "completed",
          });
        },
        toolPermission: () => "r",
      };
      const session = new Session({
        meta: {
          session_id: sessionId,
          provider: "custom",
          model_id: "m1",
          model_context_window: 1000,
          system_prompt: "sp",
          agent_state: path.join(root, "agents", "a1", "agent_state"),
          workspace: root,
          source: "user",
        },
        bootstrap: async () => ({ llm }),
        openNextContext: async () => {
          throw new Error("no client for next context");
        },
        compaction: {
          mode: "summarize",
          maxContextLength: 500,
          maxSessionTurns: -1,
          prompt: "summarize",
        },
        environment: env,
        imagesDir: sessionScratch,
        modelHasVision: true,
        trace: writer,
        hooks: {
          userPrompt: [scriptUserPromptHook("goal", hooksDir, "start.mjs", { trigger: "host" })],
          stop: [scriptStopHook("goal", hooksDir, "stop.mjs", { timeoutS: 5 })],
        },
      });
      const started = await session.runUserPromptHook("goal", "finish work", { budget: 5000 });
      for await (const _ of session.run(
        [userText("finish work"), userText(started!.context!, "harness")],
        { approve: async () => "allow" },
      )) {
        // drain stream
      }
      return JSON.parse(await fs.readFile(goalPath, "utf8")) as Record<string, unknown>;
    };

    // Task-boundary opener failure is advisory (cutoff === null): goal continues into round 2 and completes.
    expect(await runGoalWithThrowingOpener(false)).toMatchObject({
      status: "complete",
      round: 2,
      ended: true,
    });
    // Mid-Task opener failure cuts off the Task (cutoff.kind === "compaction_failure"): goal stops at round 1 as aborted.
    expect(await runGoalWithThrowingOpener(true)).toMatchObject({
      status: "aborted",
      round: 1,
      ended: true,
    });
  });
});
