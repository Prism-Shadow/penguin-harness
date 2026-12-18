/**
 * - An Agent reads three manifests with a single model tool call and feeds back only its result.
 * - The same script accepts a package subset and reports a Session approval denial for one read.
 * - File contents and staged diffs containing named secrets are redacted in the execution log.
 * - A stale tool call after CodeMode is turned off receives a result without admitting a run.
 * - Serialized input reaches the exact UTF-8 byte boundary without creating a run above it.
 * - An edit computed from a read and a new file are reviewed together before either changes disk.
 * - Rejecting an entire plan or changing one target before approval leaves other files untouched.
 * - Turning CodeMode off while a file plan is waiting discards the batch even if it is approved.
 * - A diff exposes edits past the direct tool's display limit and preserves line-ending changes.
 * - A script failure after staging leaves the filesystem untouched and asks for no review.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type AmspRecord, userText } from "@prismshadow/amsp/records";
import { CODEMODE_FILE_PLAN_NAME, type CodemodeFilePlanPreview } from "@prismshadow/amsp";
import { parse, stringify } from "yaml";
import { createAgent } from "../../src/agent.js";
import { CodemodeWorkerPool } from "../../src/codemode/pool.js";
import { MAX_INPUT_BYTES } from "../../src/codemode/protocol.js";
import type { MCPServerConfig } from "../../src/interfaces/environment.js";
import type { ApproveFn } from "../../src/interfaces/shared.js";
import {
  DEFAULT_PROJECT_ID,
  saveProjectConfig,
  systemConfigPath,
  tracesDir,
} from "../../src/state/index.js";

const repository = path.resolve(import.meta.dirname, "../../../..");
const packages = ["core", "cli", "desktop"];
const code = `
const packages = input.packages ?? ["core", "cli", "desktop"];
if (!Array.isArray(packages) || !packages.every(pkg => typeof pkg === "string" && /^[a-z0-9-]+$/.test(pkg))) {
  throw new Error("Expected package directory names in input.packages");
}
const results = await Promise.allSettled(packages.map(async (pkg) => {
  const file = await tools.read_file({ file_path: "packages/" + pkg + "/package.json" });
  if (file.kind !== "text" || file.truncated) return { pkg, issue: "incomplete_read" };
  const manifest = JSON.parse(file.content);
  return { pkg, node: manifest.engines?.node ?? null };
}));
return results.map((result, i) => {
  if (result.status === "fulfilled") return result.value;
  if (result.reason instanceof SyntaxError) return { pkg: packages[i], issue: "invalid_manifest" };
  return { pkg: packages[i], issue: result.reason?.code ?? "read_failed" };
});`;
const model = {
  provider: "fixture",
  model_id: "fixture-model",
  vision: false,
  context_window: 128_000,
};

let root: string;
let pool: CodemodeWorkerPool;

beforeEach(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-codemode-session-"));
  pool = new CodemodeWorkerPool({ maxWarmWorkers: 0 });
  if (process.env.PENGUIN_TEST_CODEMODE_ASSETS) {
    pool.setAssetsDir(process.env.PENGUIN_TEST_CODEMODE_ASSETS);
  }
  await saveProjectConfig(root, DEFAULT_PROJECT_ID, {
    default_model: { provider: model.provider, model_id: model.model_id },
    providers: { fixture: { base_url: "https://provider.example/v1", client_type: "openai-chat" } },
    models: [model],
  });
});

afterEach(async () => {
  vi.unstubAllGlobals();
  await pool.dispose();
  if (process.env.PENGUIN_TEST_CODEMODE_ASSETS) pool.setAssetsDir(null);
  await fs.rm(root, { recursive: true, force: true });
});

function providerReply(call?: { id: string; name: string; arguments: string }): Response {
  const frames = call
    ? [
        {
          delta: {
            role: "assistant",
            tool_calls: [
              {
                index: 0,
                id: call.id,
                type: "function",
                function: { name: call.name, arguments: call.arguments },
              },
            ],
          },
          finish_reason: null,
        },
        { delta: {}, finish_reason: "tool_calls" },
      ]
    : [
        { delta: { role: "assistant", content: "Done." }, finish_reason: null },
        { delta: {}, finish_reason: "stop" },
      ];
  const header = {
    id: "chat-fixture",
    model: model.model_id,
    object: "chat.completion.chunk",
    created: 1,
  };
  const chunks = frames.map((choice) => ({
    ...header,
    choices: [{ index: 0, ...choice }],
  }));
  const usage = {
    ...header,
    choices: [],
    usage: { prompt_tokens: 64, completion_tokens: 32, total_tokens: 96 },
  };
  return new Response(
    [...chunks, usage].map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join("") +
      "data: [DONE]\n\n",
    {
      headers: { "Content-Type": "text/event-stream" },
    },
  );
}

async function runBatch(
  options: {
    input?: unknown;
    script?: string;
    offBeforeCall?: boolean;
    offBeforeApply?: boolean;
    workspaceDir?: string;
    command?: string;
    followupCommands?: string[];
    approve?: ApproveFn;
    mcpServers?: MCPServerConfig[];
  } = {},
) {
  const agent = await createAgent({ root, assembly: { codemodePool: pool } });
  const configPath = systemConfigPath(root, agent.state.projectId, agent.state.agentId);
  const config = parse(await fs.readFile(configPath, "utf8"));
  if (options.mcpServers) {
    config.tools = { ...config.tools, mcpServers: options.mcpServers };
  }
  const setMode = async (mode: "on" | "off") => {
    config.codemode = { mode };
    await fs.writeFile(configPath, stringify(config));
  };
  await setMode("on");
  const fetchModel = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
    providerReply(),
  );
  vi.stubGlobal("fetch", fetchModel);
  const session = await agent.createSession({
    workspaceDir: options.workspaceDir ?? repository,
    apiKey: "test-key",
    thinkingLevel: "none",
  });
  const records: AmspRecord[] = [];
  const followups: AmspRecord[][] = [];
  try {
    const commands = [options.command, ...(options.followupCommands ?? [])];
    for (const [index, command] of commands.entries()) {
      fetchModel.mockImplementationOnce(async () => {
        if (options.offBeforeCall) await setMode("off");
        return providerReply({
          id: index === 0 ? "cm-fixture" : `cm-followup-${index}`,
          name: command ? "exec_command" : "codemode",
          arguments: command
            ? JSON.stringify({ cmd: command, yield_time_ms: 7000 })
            : JSON.stringify({
                description: "Read Node requirements",
                code: options.script ?? code,
                input: options.input,
              }),
        });
      });
      const turn = index === 0 ? records : [];
      for await (const record of session.run([userText("Read the Node requirements.")], {
        approve: async (call, context) => {
          const decision = options.approve ? await options.approve(call, context) : "allow";
          if (options.offBeforeApply && context?.codemode?.phase === "review") await setMode("off");
          return decision;
        },
        signal: AbortSignal.timeout(command ? 12_000 : 5_000),
      }))
        turn.push(record);
      if (index !== 0) followups.push(turn);
    }
  } finally {
    session.dispose();
  }
  const payloads = records.flatMap(({ payload }) => ("type" in payload ? [payload] : []));
  const calls = payloads.filter((payload) => payload.type === "tool_call");
  const outputs = payloads.filter((payload) => payload.type === "tool_call_output");
  expect(calls).toHaveLength(1);
  expect(outputs).toHaveLength(1);
  expect(outputs[0]!.tool_call_id).toBe(calls[0]!.tool_call_id);
  const output = outputs[0]!.output;
  const traceRoot = tracesDir(root, agent.state.projectId, agent.state.agentId);
  const traceFiles = (await fs.readdir(traceRoot, { recursive: true })).filter((file) =>
    file.endsWith(".jsonl"),
  );
  const trace = (
    await Promise.all(traceFiles.map((file) => fs.readFile(path.join(traceRoot, file), "utf8")))
  ).join("\n");
  return {
    payloads,
    output,
    result: JSON.parse(options.command ? output.split("\n")[0]! : output),
    fetchModel,
    followups,
    trace,
  };
}

const filePlanScript = `
const existing = await tools.read_file({file_path: "existing.txt"});
await tools.edit_file({file_path: "existing.txt", old_string: existing.content.trim(), new_string: "new"});
await tools.write_file({file_path: "nested/created.txt", content: "created\\n"});
return "ready";`;

it("redacts file text before encoding read, write and review previews", async () => {
  await fs.writeFile(
    path.join(root, "settings.json"),
    JSON.stringify({ password: "private-demo-value", version: 123 }),
  );
  const { trace, result } = await runBatch({
    workspaceDir: root,
    script: `const file = await tools.read_file({file_path: "settings.json"});
      await tools.write_file({file_path: "copy.json", content: file.content});
      return JSON.parse(file.content).version;`,
  });
  expect(result.output).toBe(123);
  expect(result.files_applied).toBe(1);
  const calls = trace
    .split("\n")
    .filter((line) => line.includes('"type":"tool_call"') && line.includes('"redacted":true'));
  expect(calls).toHaveLength(3);
  for (const call of calls) {
    expect(call).not.toContain("private-demo-value");
    expect(call).toContain("[REDACTED]");
    expect(call).toContain("version");
  }
});

it("shows the changed tail of a long line before accepting its rewrite", async () => {
  const prefix = "x".repeat(2_001);
  await fs.writeFile(path.join(root, "long.txt"), `${prefix}old\r\n`);
  const reviews: CodemodeFilePlanPreview[] = [];
  await runBatch({
    workspaceDir: root,
    script: `await tools.write_file({ file_path: "long.txt", content: ${JSON.stringify(`${prefix}new\n`)} });`,
    approve: async (call, context) => {
      if (context?.codemode?.phase === "review") reviews.push(JSON.parse(call.payload.arguments));
      return "allow";
    },
  });
  expect(reviews[0]?.changes[0]?.diff).toContain(`-${prefix}old\\u000d\n+${prefix}new`);
});

it.each([
  { action: "approve", status: "completed", existing: "new\n" },
  { action: "deny", status: "fatal", existing: "old\n", error: "approval_denied" },
  { action: "external edit", status: "fatal", existing: "outside\n", error: "plan_stale" },
  { action: "disable", status: "fatal", existing: "old\n", error: "codemode_disabled" },
] as const)(
  "handles $action only after the whole file plan is visible",
  async ({ action, status, existing, ...failure }) => {
    const workspaceDir = path.join(root, "workspace");
    await fs.mkdir(workspaceDir);
    const target = path.join(workspaceDir, "existing.txt");
    await fs.writeFile(target, "old\n");
    const created = path.join(workspaceDir, "nested", "created.txt");
    const reviews: CodemodeFilePlanPreview[] = [];
    const run = await runBatch({
      workspaceDir,
      script: filePlanScript,
      offBeforeApply: action === "disable",
      approve: async (call, context) => {
        if (context?.codemode?.phase !== "review") return "allow";
        expect(call.payload.name).toBe(CODEMODE_FILE_PLAN_NAME);
        reviews.push(JSON.parse(call.payload.arguments));
        expect(await fs.readFile(target, "utf8")).toBe("old\n");
        await expect(fs.stat(path.dirname(created))).rejects.toMatchObject({ code: "ENOENT" });
        if (action === "external edit") await fs.writeFile(target, "outside\n");
        return action === "deny" ? "deny" : "allow";
      },
    });
    expect(reviews).toHaveLength(1);
    expect(reviews[0]!.changes).toMatchObject([
      {
        path: expect.stringContaining("existing.txt"),
        action: "edit",
        diff: expect.stringContaining("-old\n+new"),
      },
      {
        path: expect.stringContaining("created.txt"),
        action: "create",
        diff: expect.stringContaining("+created"),
      },
    ]);
    expect(run.result.status).toBe(status);
    expect(await fs.readFile(target, "utf8")).toBe(existing);
    if (status === "completed") {
      expect(run.result).toMatchObject({ files_applied: 2, output: "ready" });
      expect(await fs.readFile(created, "utf8")).toBe("created\n");
    } else {
      expect(run.result.error.code).toBe(failure.error);
      await expect(fs.stat(path.dirname(created))).rejects.toMatchObject({ code: "ENOENT" });
    }
  },
);

it("discards staged changes when the script fails before review", async () => {
  const approve = vi.fn<ApproveFn>().mockResolvedValue("allow");
  const run = await runBatch({
    workspaceDir: root,
    script:
      'await tools.write_file({file_path: "new.txt", content: "staged"}); throw new Error("failed after staging");',
    approve,
  });
  expect(run.result.error.code).toBe("script_error");
  expect(approve.mock.calls.map(([, context]) => context?.codemode?.phase)).toEqual([
    undefined,
    "prepare_write",
  ]);
  await expect(fs.stat(path.join(root, "new.txt"))).rejects.toMatchObject({ code: "ENOENT" });
});

async function readExpected(names: string[]) {
  return Promise.all(
    names.map(async (pkg) => {
      const raw = await fs.readFile(path.join(repository, "packages", pkg, "package.json"), "utf8");
      return { pkg, raw, node: JSON.parse(raw).engines?.node ?? null };
    }),
  );
}

it("reads three real manifests and feeds a single paired result to the model and Trace", async () => {
  const approved: string[] = [];
  const batch = await runBatch({
    approve: async (call, context) => {
      if (context?.codemode) approved.push(JSON.parse(call.payload.arguments).file_path);
      return "allow";
    },
  });
  const expected = await readExpected(packages);
  expect(batch.result.output).toEqual(expected.map(({ pkg, node }) => ({ pkg, node })));
  expect(approved.sort()).toEqual(packages.map((pkg) => `packages/${pkg}/package.json`).sort());
  const begin = batch.payloads.find((payload) => payload.type === "codemode_begin");
  const end = batch.payloads.find((payload) => payload.type === "codemode_end");
  expect(begin?.execution_id).toBe(batch.result.execution_id);
  expect(end).toMatchObject({
    execution_id: batch.result.execution_id,
    call_count: 3,
    status: "completed",
  });
  expect(batch.trace).toContain('"type":"codemode_end"');
  expect(batch.fetchModel.mock.calls.map(([url]) => String(url))).toEqual([
    "https://provider.example/v1/chat/completions",
    "https://provider.example/v1/chat/completions",
  ]);
  const [first, second] = batch.fetchModel.mock.calls;
  const toolNames = JSON.parse(String(first![1]?.body)).tools.map(
    (tool: { function: { name: string } }) => tool.function.name,
  );
  expect(toolNames).toEqual(expect.arrayContaining(["read_file", "codemode"]));
  const messages = JSON.parse(String(second![1]?.body)).messages as Array<{
    role: string;
    content: unknown;
  }>;
  const results = messages.filter(({ role }) => role === "tool");
  expect(results).toHaveLength(1);
  expect(JSON.stringify(results)).toContain(JSON.stringify(batch.output));
  for (const { raw } of expected) {
    expect(batch.trace).not.toContain(JSON.stringify(raw));
    expect(JSON.stringify(results)).not.toContain(JSON.stringify(raw));
  }
});

it("reports a denied read while returning the result for the selected allowed package", async () => {
  const batch = await runBatch({
    input: { packages: ["cli", "core"] },
    approve: async (call, context) =>
      context?.codemode &&
      JSON.parse(call.payload.arguments).file_path === "packages/core/package.json"
        ? "deny"
        : "allow",
  });
  const [cli] = await readExpected(["cli"]);
  expect(batch.result.output).toEqual([
    { pkg: "cli", node: cli!.node },
    { pkg: "core", issue: "approval_denied" },
  ]);
});

it("returns a paired disabled result when configuration changes after tools are listed", async () => {
  const batch = await runBatch({ offBeforeCall: true });
  expect(batch.result).toMatchObject({ status: "fatal", error: { code: "codemode_disabled" } });
  expect(batch.result).not.toHaveProperty("execution_id");
  expect(
    batch.payloads.some(({ type }) => type === "codemode_begin" || type === "codemode_end"),
  ).toBe(false);
});

it.each([-1, 0, 1])(
  "uses serialized UTF-8 bytes at the input limit plus %i",
  async (difference) => {
    const overhead = Buffer.byteLength(JSON.stringify({ value: "" }));
    const bytes = MAX_INPUT_BYTES - overhead + difference;
    const value = "汉".repeat(Math.floor(bytes / 3)) + "a".repeat(bytes % 3);
    const batch = await runBatch({ input: { value }, script: "return input.value.length;" });
    if (difference <= 0) {
      expect(batch.result).toMatchObject({ status: "completed", output: value.length });
    } else {
      expect(batch.result).toMatchObject({ status: "fatal", error: { code: "invalid_arguments" } });
      expect(batch.result).not.toHaveProperty("execution_id");
      expect(batch.payloads.some(({ type }) => type === "codemode_begin")).toBe(false);
    }
  },
);

it("keeps MCP tools outside the v1 CodeMode catalog and rejects non-enumerable toJSON() properties", async () => {
  const fixturePath = path.resolve(import.meta.dirname, "../fixtures/mcp-stdio-server.mjs");
  const mcpServers: MCPServerConfig[] = [
    {
      name: "fx",
      config: { command: process.execPath, args: [fixturePath] },
    },
  ];

  const cmBatch = await runBatch({
    mcpServers,
    script: `
      const matches = searchTools("echo");
      let unknownToolError = null;
      try {
        await tools["mcp__fx__echo"]({ text: "hello-mcp" });
      } catch (err) {
        unknownToolError = err && typeof err.message === "string" ? err.message : String(err);
      }
      return {
        allToolNames: ALL_TOOLS.map((t) => t.name).sort(),
        matchCount: matches.length,
        hasMcpError: typeof unknownToolError === "string" && unknownToolError.includes("mcp__fx__echo"),
      };
    `,
  });
  expect(cmBatch.result).toMatchObject({
    status: "completed",
    output: {
      allToolNames: ["edit_file", "read_file", "write_file"],
      matchCount: 0,
      hasMcpError: true,
    },
  });

  const badToJson = await runBatch({
    script: `
      const obj = {};
      Object.defineProperty(obj, "toJSON", { value: () => undefined });
      return obj;
    `,
  });
  expect(badToJson.result).toMatchObject({
    status: "fatal",
    error: { code: "invalid_result" },
  });
});
