/**
 * - An Agent reads three manifests with a single model tool call and feeds back only its result.
 * - The same script accepts a package subset and reports a Session approval denial for one read.
 * - A stale tool call after CodeMode is turned off receives a result without admitting a run.
 * - Serialized input reaches the exact UTF-8 byte boundary without creating a run above it.
 * - An edit computed from a read and a new file are reviewed together before either changes disk.
 * - Rejecting an entire plan or changing one target before approval leaves other files untouched.
 * - Turning CodeMode off while a file plan is waiting discards the batch even if it is approved.
 * - A diff exposes edits past the direct tool's display limit and preserves line-ending changes.
 * - A script failure after staging leaves the filesystem untouched and asks for no review.
 * - An approved foreground command runs the manifest script in its own Session through a one-use lease.
 * - In one Session, the built-in tool and the CLI agree on successful and denied reads.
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
import { resolveShell } from "../../src/environment/tools/command/shell.js";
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

it("binds a foreground submission to the original Session and rejects reuse", async () => {
  const commandScript = path.join(root, "codemode-client.cjs");
  await fs.writeFile(
    commandScript,
    `
const [port, token] = process.env.PENGUIN_CODEMODE_LEASE.split(":");
const invoke = async () => (await fetch("http://127.0.0.1:" + port + "/codemode", {
  method: "POST",
  headers: { authorization: "Bearer " + token },
  body: JSON.stringify({ code: ${JSON.stringify(code)} }),
})).json();
(async () => {
  const result = await invoke();
  console.log(JSON.stringify({ result, replay: (await invoke()).error.code }));
})().catch(err => { console.error(err); process.exitCode = 1; });
`,
  );
  const isPowerShell = ["powershell", "pwsh"].includes(resolveShell().name);
  const prefix = isPowerShell ? "& " : "";
  const command = `${prefix}"${process.execPath.replaceAll("\\", "/")}" "${commandScript.replaceAll("\\", "/")}"`;
  const batch = await runBatch({ command });
  const expected = await readExpected(packages);
  expect(batch.result).toMatchObject({
    result: { status: "completed", output: expected.map(({ pkg, node }) => ({ pkg, node })) },
    replay: "codemode_lease_invalid",
  });
  expect(batch.payloads.find(({ type }) => type === "codemode_begin")).toMatchObject({
    entrypoint: "cli",
    parent_tool_call_id: "cm-fixture",
  });
  expect(batch.fetchModel).toHaveBeenCalledTimes(2);
});

const packagedCli = process.env.PENGUIN_TEST_CODEMODE_CLI;
it.runIf(packagedCli !== undefined)(
  "preserves partial results and exit codes across the built-in and CLI entries in one Session",
  async () => {
    const script = path.join(root, "requirements.js");
    const input = path.join(root, "packages.json");
    const runner = path.join(root, "invoke.cjs");
    await fs.writeFile(script, code);
    await fs.writeFile(input, JSON.stringify({ packages }));
    await fs.writeFile(
      runner,
      `
const { spawnSync } = require("node:child_process");
const args = {
  file: ["--file", ${JSON.stringify(script)}, "--input-file", ${JSON.stringify(input)}],
  stdin: ["-", "--input-json", ${JSON.stringify(JSON.stringify({ packages }))}],
  invalid: ["-", "--input-json", "[]"],
};
const result = spawnSync(process.execPath, [${JSON.stringify(packagedCli)}, "codemode", ...args[process.argv[2]], "--json"], {
  input: ${JSON.stringify(code)},
  encoding: "utf8",
});
console.log(JSON.stringify({ status: result.status, stdout: result.stdout, stderr: result.stderr }));
`,
    );
    const isPowerShell = ["powershell", "pwsh"].includes(resolveShell().name);
    const quote = (file: string) => `"${file.replaceAll("\\", "/")}"`;
    const launch = `${isPowerShell ? "& " : ""}${quote(process.execPath)} ${quote(runner)}`;
    const batch = await runBatch({
      followupCommands: ["file", "stdin", "invalid"].map((entry) => `${launch} ${entry}`),
      approve: async (call) =>
        call.payload.name === "read_file" &&
        JSON.parse(call.payload.arguments).file_path === "packages/desktop/package.json"
          ? "deny"
          : "allow",
    });
    expect(batch.result).toMatchObject({ status: "completed", output_truncated: false });
    expect(batch.result.output).toHaveLength(3);
    expect(batch.result.output[2]).toEqual({ pkg: "desktop", issue: "approval_denied" });
    for (const [index, turn] of batch.followups.entries()) {
      const payloads = turn.flatMap(({ payload }) => ("type" in payload ? [payload] : []));
      const output = payloads.find((payload) => payload.type === "tool_call_output");
      if (output?.type !== "tool_call_output") throw new Error("Expected a CLI result");
      const processResult = JSON.parse(output.output.split("\n")[0]!);
      if (index === 2) {
        expect(processResult).toMatchObject({ status: 2, stdout: "" });
        expect(payloads.some(({ type }) => type === "codemode_begin")).toBe(false);
      } else {
        expect(processResult.status).toBe(0);
        expect(JSON.parse(processResult.stdout)).toMatchObject({
          status: batch.result.status,
          output: batch.result.output,
          output_truncated: batch.result.output_truncated,
        });
        expect(payloads.find(({ type }) => type === "codemode_begin")).toMatchObject({
          entrypoint: "cli",
          parent_tool_call_id: `cm-followup-${index + 1}`,
        });
      }
    }
    expect(batch.fetchModel).toHaveBeenCalledTimes(8);
  },
);
it.runIf(packagedCli !== undefined).each(["file", "stdin"] as const)(
  "uses the built CLI to run the manifest script from %s in the originating Session",
  async (source) => {
    const script = path.join(root, "requirements.js");
    const input = path.join(root, "packages.json");
    await fs.writeFile(script, code);
    await fs.writeFile(input, JSON.stringify({ packages }));
    const isPowerShell = ["powershell", "pwsh"].includes(resolveShell().name);
    const quote = (file: string) => `"${file.replaceAll("\\", "/")}"`;
    const launch = `${isPowerShell ? "& " : ""}${quote(process.execPath)} ${quote(packagedCli!)} codemode`;
    const command =
      source === "file"
        ? `${launch} --file ${quote(script)} --input-file ${quote(input)} --json`
        : isPowerShell
          ? `Get-Content -Raw -Encoding utf8 -LiteralPath ${quote(script)} | ${launch} - --json`
          : `${launch} - --json < ${quote(script)}`;
    const batch = await runBatch({ command });
    const expected = await readExpected(packages);
    expect(batch.result).toMatchObject({
      status: "completed",
      output: expected.map(({ pkg, node }) => ({ pkg, node })),
      output_truncated: false,
    });
    expect(batch.payloads.find(({ type }) => type === "codemode_begin")).toMatchObject({
      entrypoint: "cli",
      parent_tool_call_id: "cm-fixture",
    });
    expect(batch.fetchModel).toHaveBeenCalledTimes(2);
  },
);

const filePlanScript = `
const existing = await tools.read_file({file_path: "existing.txt"});
await tools.edit_file({file_path: "existing.txt", old_string: existing.content.trim(), new_string: "new"});
await tools.write_file({file_path: "nested/created.txt", content: "created\\n"});
return "ready";`;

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

it("orchestrates on-demand MCP tools across CodeMode and the foreground /mcp CLI lease without polluting static UniConfig.tools", async () => {
  const fixturePath = path.resolve(import.meta.dirname, "../fixtures/mcp-stdio-server.mjs");
  const mcpServers: MCPServerConfig[] = [
    {
      name: "fx",
      exposure: "on-demand",
      description: "On-demand test fixture server",
      config: { command: process.execPath, args: [fixturePath] },
    },
  ];

  // 1. CodeMode entry point: warms on-demand MCP server and returns unified block/structured result
  const cmBatch = await runBatch({
    mcpServers,
    script: `
      const matches = searchTools("echo");
      const echoed = await tools["mcp__fx__echo"]({ text: "hello-mcp" });
      const pic = await tools["mcp__fx__pic"]({});
      return {
        topMatch: matches[0]?.name ?? null,
        echoed,
        pic,
      };
    `,
  });
  expect(cmBatch.result).toMatchObject({
    status: "completed",
    output: {
      topMatch: "mcp__fx__echo",
      echoed: [{ type: "text", text: "echo: hello-mcp" }],
      pic: [
        { type: "text", text: "a tiny image" },
        { type: "image", mimeType: "image/png", byteLength: 70 },
      ],
    },
  });
  const firstReqBody = JSON.parse(String(cmBatch.fetchModel.mock.calls[0]![1]?.body));
  const staticToolNames = firstReqBody.tools.map(
    (t: { function: { name: string } }) => t.function.name,
  );
  expect(staticToolNames.some((n: string) => n.startsWith("mcp__fx__"))).toBe(false);

  // 2. CLI entry point (/mcp lease inside foreground exec_command): servers, search, schema, call + approval denial
  const mcpClientScript = path.join(root, "mcp-client.cjs");
  await fs.writeFile(
    mcpClientScript,
    `
const [port, token] = process.env.PENGUIN_MCP_LEASE.split(":");
const callBridge = async (body) => (await fetch("http://127.0.0.1:" + port + "/mcp", {
  method: "POST",
  headers: { authorization: "Bearer " + token, "content-type": "application/json" },
  body: JSON.stringify(body),
})).json();
(async () => {
  const serversBefore = await callBridge({ action: "servers" });
  const search = await callBridge({ action: "search", query: "echo", server: "fx" });
  const schema = await callBridge({ action: "schema", server: "fx", tool: "echo" });
  const allowedCall = await callBridge({ action: "call", server: "fx", tool: "echo", args: { text: "from-cli" } });
  const deniedCall = await callBridge({ action: "call", server: "fx", tool: "echo", args: { text: "deny-me" } });
  console.log(JSON.stringify({
    initialStatus: serversBefore.data[0]?.status,
    matchedTool: search.data[0]?.tool,
    schemaTool: schema.data?.tool,
    allowedCall,
    deniedCode: deniedCall.error?.code,
  }));
})().catch(err => { console.error(err); process.exitCode = 1; });
`,
  );
  const isPowerShell = ["powershell", "pwsh"].includes(resolveShell().name);
  const prefix = isPowerShell ? "& " : "";
  const command = `${prefix}"${process.execPath.replaceAll("\\", "/")}" "${mcpClientScript.replaceAll("\\", "/")}"`;
  const cliBatch = await runBatch({
    mcpServers,
    command,
    approve: async (call) => {
      if (call.payload.name === "mcp__fx__echo" && call.payload.arguments.includes("deny-me")) {
        return "deny";
      }
      return "allow";
    },
  });
  expect(cliBatch.result).toMatchObject({
    initialStatus: "pending",
    matchedTool: "echo",
    schemaTool: "echo",
    allowedCall: {
      ok: true,
      data: [{ type: "text", text: "echo: from-cli" }],
      text: "echo: from-cli",
    },
    deniedCode: "approval_denied",
  });

  // 3. Rejects non-enumerable toJSON() and accessor properties in QuickJS with invalid_result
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
