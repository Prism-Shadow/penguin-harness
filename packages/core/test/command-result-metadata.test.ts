/**
 * Structured command result metadata in `@prismshadow/penguin-core`, usable independently of
 * `cli-runtime` and TUI.
 *
 * - Given `exec_command` exiting 0 cleanly, emits structured `command` metadata (`exit_code: 0`,
 *   `signal: null`, `background: false`, exact UTF-8 `raw_output_bytes`) without altering model-visible output.
 * - Given `exec_command` printing literal `[exit code: 1]` or `[terminated by signal SIGTERM]` to
 *   stdout and exiting 0, structured `command` still reports `exit_code: 0, signal: null`.
 * - Given `exec_command` exiting non-zero with no output, reports exact `exit_code` and
 *   `raw_output_bytes: 0` (excluding synthetic notes and `[no output]`).
 * - Given `exec_command` producing multi-byte UTF-8 output larger than `maxOutputLength`, truncates
 *   model-visible output while `command.raw_output_bytes` keeps the full pre-truncation byte count.
 * - Given `exec_command` terminated by a POSIX signal, emits `exit_code: null` and the exact `signal` name.
 * - Given `exec_command` launched with `run_in_background`, promoted past yield, or detached via
 *   `detachToolCall`, emits `background: true`, `process_id`, and no fabricated `exit_code`.
 * - Given `input_command` polling, completing on exit, and terminating via `kill: true` (running
 *   and already-exited), emits accurate `background`, `process_id`, `exit_code`/`signal`, and per-call bytes.
 * - Given `Environment.listBackgroundCommands()`, exposes `rawOutputBytes` while running and
 *   `exitCode`/`signal`/`endedAt` once exited.
 * - Given non-command tools (`read_file`/`write_file`) and `mergeRecordsToUniMessage`, omits `command`
 *   on non-command tools and never sends `command` metadata to the LLM payload.
 * - Given `commandMetaForExit` and `resultForExit` called directly, returns structured command facts
 *   for null, zero, non-zero, and signaled exits.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  Environment,
  commandMetaForExit,
  isModelMessage,
  mergeRecordsToUniMessage,
  resultForExit,
  toolCall,
  toolCallOutput,
  type AmspRecord,
  type ToolCallOutputPayload,
  type ToolConfig,
  type ToolDefinitionConfig,
} from "../src/index.js";

function execTool(overrides: Partial<ToolDefinitionConfig> = {}): ToolDefinitionConfig {
  return {
    name: "exec_command",
    description: "Run a shell command.",
    parameters: {
      type: "object",
      properties: {
        cmd: { type: "string" },
        workdir: { type: "string" },
        yield_time_ms: { type: "number" },
        run_in_background: { type: "boolean" },
      },
      required: ["cmd"],
    },
    permission: "rw",
    maxOutputLength: 16000,
    ...overrides,
  };
}

function inputTool(overrides: Partial<ToolDefinitionConfig> = {}): ToolDefinitionConfig {
  return {
    name: "input_command",
    description: "Interact with a running command session.",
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
    permission: "rw",
    maxOutputLength: 16000,
    ...overrides,
  };
}

function writeTool(): ToolDefinitionConfig {
  return {
    name: "write_file",
    description: "Write a file.",
    parameters: {
      type: "object",
      properties: {
        file_path: { type: "string" },
        content: { type: "string" },
      },
      required: ["file_path", "content"],
    },
    permission: "rw",
    maxOutputLength: 16000,
  };
}

async function runTool(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
  opts: { toolCallId?: string; signal?: AbortSignal } = {},
): Promise<ToolCallOutputPayload> {
  let finalRecord: AmspRecord | null = null;
  for await (const msg of env.executeTool({
    toolCall: toolCall({
      name,
      arguments: JSON.stringify(args),
      toolCallId: opts.toolCallId ?? `call_${name}`,
    }),
    ...(opts.signal ? { signal: opts.signal } : {}),
  })) {
    if (isModelMessage(msg) && msg.payload.type === "tool_call_output") {
      finalRecord = msg;
    }
  }
  expect(finalRecord).not.toBeNull();
  return finalRecord!.payload as ToolCallOutputPayload;
}

async function waitFor(predicate: () => boolean, timeoutMs = 3000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error("waitFor timed out");
    await new Promise((r) => setTimeout(r, 20));
  }
}

describe("core structured command result metadata", () => {
  let tmp: string;
  let env: Environment;

  beforeEach(async () => {
    tmp = await mkdtemp(path.join(tmpdir(), "penguin-cmd-meta-"));
    const config: ToolConfig = {
      customTools: [execTool(), inputTool(), writeTool()],
      mcpServers: [],
    };
    // Pin HOME to the clean temp directory so login-shell profiles never pollute stdout/stderr bytes.
    env = new Environment({ workspaceDir: tmp, toolConfig: config, vault: { HOME: tmp } });
  });

  afterEach(async () => {
    await env.dispose();
    await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  it("emits structured exit_code 0 and exact UTF-8 raw_output_bytes without changing output text", async () => {
    const res = await runTool(env, "exec_command", { cmd: "printf 'hi\\n'" });
    expect(res.status).toBe("completed");
    expect(res.output).toBe("hi\n");
    expect(res.command).toEqual({
      exit_code: 0,
      signal: null,
      background: false,
      raw_output_bytes: 3,
    });
  });

  it("reports exit_code 0 even when stdout literally prints [exit code: 1] or signal markers", async () => {
    const fakeExit = await runTool(env, "exec_command", { cmd: "printf '[exit code: 1]'" });
    expect(fakeExit.output).toBe("[exit code: 1]");
    expect(fakeExit.command).toEqual({
      exit_code: 0,
      signal: null,
      background: false,
      raw_output_bytes: Buffer.byteLength("[exit code: 1]", "utf8"),
    });

    const fakeSig = await runTool(env, "exec_command", {
      cmd: "printf '[terminated by signal SIGTERM]'",
    });
    expect(fakeSig.command).toEqual({
      exit_code: 0,
      signal: null,
      background: false,
      raw_output_bytes: Buffer.byteLength("[terminated by signal SIGTERM]", "utf8"),
    });
  });

  it("emits non-zero exit_code and raw_output_bytes 0 when a command writes nothing", async () => {
    const silentZero = await runTool(env, "exec_command", { cmd: "true" });
    expect(silentZero.output).toBe("[no output]");
    expect(silentZero.command).toEqual({
      exit_code: 0,
      signal: null,
      background: false,
      raw_output_bytes: 0,
    });

    const silentOne = await runTool(env, "exec_command", { cmd: "exit 1" });
    expect(silentOne.status).toBe("completed");
    expect(silentOne.output).toBe("[exit code: 1]");
    expect(silentOne.command).toEqual({
      exit_code: 1,
      signal: null,
      background: false,
      raw_output_bytes: 0,
    });
  });

  it("preserves exact pre-truncation UTF-8 raw_output_bytes when Environment truncates long multi-byte output", async () => {
    const cappedEnv = new Environment({
      workspaceDir: tmp,
      toolConfig: { customTools: [execTool({ maxOutputLength: 120 })], mcpServers: [] },
      vault: { HOME: tmp },
    });
    try {
      // 400 CJK characters = 400 UTF-16 chars, 1200 UTF-8 bytes; exceeds maxOutputLength 120.
      const res = await runTool(cappedEnv, "exec_command", {
        cmd: `node -e "process.stdout.write('汉'.repeat(400))"`,
      });
      expect(res.status).toBe("completed");
      expect(res.output).toContain("[output truncated:");
      expect(res.command).toEqual({
        exit_code: 0,
        signal: null,
        background: false,
        raw_output_bytes: 1200,
      });
    } finally {
      await cappedEnv.dispose();
    }
  });

  it.skipIf(process.platform === "win32")(
    "emits structured signal name and null exit_code when terminated by a POSIX signal",
    async () => {
      const res = await runTool(env, "exec_command", { cmd: "kill -TERM $$" });
      expect(res.status).toBe("completed");
      expect(res.output).toContain("[terminated by signal SIGTERM]");
      expect(res.command).toEqual({
        exit_code: null,
        signal: "SIGTERM",
        background: false,
        raw_output_bytes: 0,
      });
    },
  );

  it("emits background metadata with process_id and no fake exit_code for background, yield, and detach", async () => {
    const bgLaunch = await runTool(env, "exec_command", {
      cmd: "sleep 30",
      run_in_background: true,
    });
    expect(bgLaunch.command?.background).toBe(true);
    expect(bgLaunch.command?.process_id).toMatch(/^proc-/);
    expect(bgLaunch.command?.exit_code).toBeUndefined();
    expect(bgLaunch.command?.signal).toBeUndefined();
    expect(bgLaunch.command?.raw_output_bytes).toBe(0);

    const yielded = await runTool(env, "exec_command", {
      cmd: "printf 'boot'; sleep 30",
      yield_time_ms: 150,
    });
    expect(yielded.command?.background).toBe(true);
    expect(yielded.command?.process_id).toMatch(/^proc-/);
    expect(yielded.command?.exit_code).toBeUndefined();
    expect(yielded.command?.raw_output_bytes).toBe(4);

    // User-triggered detach during foreground collection also records background: true.
    let detachedPayload: ToolCallOutputPayload | null = null;
    const gen = env.executeTool({
      toolCall: toolCall({
        name: "exec_command",
        arguments: JSON.stringify({ cmd: "printf 'live'; sleep 30", yield_time_ms: 5000 }),
        toolCallId: "call_detach_me",
      }),
    });
    for await (const msg of gen) {
      if (
        isModelMessage(msg) &&
        msg.payload.type === "partial_tool_call_output" &&
        msg.payload.event_type === "delta" &&
        msg.payload.output.includes("live")
      ) {
        expect(env.detachToolCall("call_detach_me")).toBe("detached");
      }
      if (isModelMessage(msg) && msg.payload.type === "tool_call_output") {
        detachedPayload = msg.payload;
      }
    }
    expect(detachedPayload?.command?.background).toBe(true);
    expect(detachedPayload?.command?.process_id).toMatch(/^proc-/);
    expect(detachedPayload?.command?.exit_code).toBeUndefined();
    expect(detachedPayload?.command?.raw_output_bytes).toBe(4);
  });

  it("emits accurate command metadata across input_command poll, exit, and kill paths", async () => {
    const started = await runTool(env, "exec_command", {
      cmd: "read line; printf 'got:%s' \"$line\"",
      yield_time_ms: 150,
    });
    const processId = started.command!.process_id!;

    const stillRunning = await runTool(env, "input_command", {
      process_id: processId,
      chars: "",
      yield_time_ms: 80,
    });
    expect(stillRunning.command).toEqual({
      background: true,
      process_id: processId,
      raw_output_bytes: 0,
    });

    const finished = await runTool(env, "input_command", {
      process_id: processId,
      chars: "ok\n",
      yield_time_ms: 2000,
    });
    expect(finished.output).toBe("got:ok");
    expect(finished.command).toEqual({
      exit_code: 0,
      signal: null,
      background: false,
      process_id: processId,
      raw_output_bytes: 6,
    });

    // Kill an already-exited run_in_background session: completion report already drained the 4
    // bytes, while listBackgroundCommands reports total rawOutputBytes and kill preserves exit_code.
    const bgShort = await runTool(env, "exec_command", {
      cmd: "printf 'done'; exit 3",
      run_in_background: true,
    });
    const shortId = bgShort.command!.process_id!;
    await waitFor(() => {
      const info = env.listBackgroundCommands().find((p) => p.processId === shortId);
      return info !== undefined && !info.running;
    });

    const listed = env.listBackgroundCommands().find((p) => p.processId === shortId)!;
    expect(listed.exitCode).toBe(3);
    expect(listed.signal).toBeNull();
    expect(listed.rawOutputBytes).toBe(4);
    expect(typeof listed.endedAt).toBe("number");

    const killedExited = await runTool(env, "input_command", {
      process_id: shortId,
      kill: true,
    });
    expect(killedExited.command).toEqual({
      exit_code: 3,
      signal: null,
      background: false,
      process_id: shortId,
      raw_output_bytes: 0,
    });

    // Yielded background session (no background-done report draining it): kill drains unread bytes.
    const yieldedExit = await runTool(env, "exec_command", {
      cmd: "sleep 0.45; printf 'tail'; exit 5",
      yield_time_ms: 250,
    });
    expect(yieldedExit.command?.background).toBe(true);
    const yieldedId = yieldedExit.command!.process_id!;
    await waitFor(() => {
      const info = env.listBackgroundCommands().find((p) => p.processId === yieldedId);
      return info !== undefined && !info.running;
    });
    const killedYielded = await runTool(env, "input_command", {
      process_id: yieldedId,
      kill: true,
    });
    expect(killedYielded.output).toContain("tail");
    expect(killedYielded.command).toEqual({
      exit_code: 5,
      signal: null,
      background: false,
      process_id: yieldedId,
      raw_output_bytes: 4,
    });

    // Kill a still-running background session -> background: false without fabricating an exit_code.
    const bgRunning = await runTool(env, "exec_command", {
      cmd: "sleep 30",
      run_in_background: true,
    });
    const runId = bgRunning.command!.process_id!;
    const killedRunning = await runTool(env, "input_command", {
      process_id: runId,
      kill: true,
    });
    expect(killedRunning.command).toEqual({
      background: false,
      process_id: runId,
      raw_output_bytes: 0,
    });
  });

  it("omits command metadata on non-command tools and keeps it out of model-visible LLM payloads", async () => {
    const fileRes = await runTool(env, "write_file", {
      file_path: "hello.txt",
      content: "hello\n",
    });
    expect(fileRes.status).toBe("completed");
    expect("command" in fileRes).toBe(false);

    const unknownRes = await runTool(env, "no_such_tool", {});
    expect(unknownRes.status).toBe("fatal");
    expect("command" in unknownRes).toBe(false);

    const record = toolCallOutput({
      output: "ok",
      toolCallId: "call_llm_1",
      status: "completed",
      command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 2 },
    });
    const uni = mergeRecordsToUniMessage([record]);
    expect(uni.content_items).toEqual([
      {
        type: "tool_result.done",
        text: "ok",
        tool_call_id: "call_llm_1",
      },
    ]);
  });

  it("exposes commandMetaForExit and resultForExit helpers independently", () => {
    expect(commandMetaForExit(null)).toEqual({
      exit_code: null,
      signal: null,
      background: false,
    });
    expect(resultForExit({ code: 0, signal: null }, { rawOutputBytes: 12 })).toEqual({
      status: "completed",
      command: { exit_code: 0, signal: null, background: false, raw_output_bytes: 12 },
    });
    expect(
      resultForExit({ code: 2, signal: null }, { processId: "proc-1", rawOutputBytes: 0 }),
    ).toEqual({
      status: "completed",
      note: "[exit code: 2]",
      command: {
        exit_code: 2,
        signal: null,
        background: false,
        process_id: "proc-1",
        raw_output_bytes: 0,
      },
    });
    expect(resultForExit({ code: null, signal: "SIGKILL" })).toEqual({
      status: "completed",
      note: "[terminated by signal SIGKILL]",
      command: { exit_code: null, signal: "SIGKILL", background: false },
    });
  });
});
