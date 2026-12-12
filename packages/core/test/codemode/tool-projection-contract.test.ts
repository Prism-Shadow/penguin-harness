/**
 * - CodeMode lists only tools assembled for the script and respects visibility settings.
 * - Direct calls keep the model's schemas and streaming output, with no structured projection.
 * - Structured reads preserve line endings and expose only image metadata.
 * - Projected commands retain output and process handles, including background termination.
 * - Projected MCP results preserve block boundaries, enforce size limits and report errors.
 * - Recursive calls are rejected and listing a file catalog never connects an MCP server.
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { partialText, toolCall } from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/amsp/records";
import { CODEMODE_TOOL_NAME } from "../../src/codemode/catalog.js";
import { Environment } from "../../src/environment/environment.js";
import { projectMcpCallToolResult } from "../../src/environment/mcp/provider.js";
import { truncateOutputPreview } from "../../src/codemode/budget.js";
import { createRedactor } from "../../src/security/redactor.js";
import { resolveToolsWithCodemode } from "../../src/environment/tools/registry.js";
import type {
  ToolDefinitionConfig,
  ToolExecutionOutcome,
  VisionDescriberService,
} from "../../src/interfaces/index.js";
import { buildToolConfig, loadAgentState } from "../../src/state/agent-state.js";

/** Tiny valid 1x1 transparent PNG. */
const ONE_PIXEL_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
  "base64",
);

async function driveExecuteTool(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
  options?: {
    projection?: "direct" | "codemode";
    codemodeContext?: { readonly executionId: string; readonly depth: number };
  },
): Promise<{ records: AmspRecord[]; outcome: ToolExecutionOutcome; finalOutput: string }> {
  const tc = toolCall({
    toolCallId: `call_${name}_${Math.random().toString(36).slice(2, 8)}`,
    name,
    arguments: JSON.stringify(args),
  }) as AmspRecord<ToolCallPayload>;

  const gen = env.executeTool({
    toolCall: tc,
    ...(options?.projection !== undefined ? { projection: options.projection } : {}),
    ...(options?.codemodeContext !== undefined ? { codemodeContext: options.codemodeContext } : {}),
  });

  const records: AmspRecord[] = [];
  for (;;) {
    const step = await gen.next();
    if (step.done) {
      const finalMsg = records.find(
        (r) => "type" in r.payload && r.payload.type === "tool_call_output",
      );
      const finalOutput =
        finalMsg && "output" in finalMsg.payload ? String(finalMsg.payload.output) : "";
      return {
        records,
        outcome: step.value,
        finalOutput,
      };
    }
    records.push(step.value);
  }
}

describe("CodeMode tool catalog and projections", () => {
  let workspaceDir: string;
  let builtinTools: ToolDefinitionConfig[];

  beforeEach(async () => {
    workspaceDir = await mkdtemp(path.join(os.tmpdir(), "penguin-m3-test-"));
    const state = await loadAgentState({ root: workspaceDir, init: {} });
    builtinTools = buildToolConfig(state).customTools;
  });

  afterEach(async () => {
    await rm(workspaceDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });

  describe("Session catalog", () => {
    it("keeps the direct vision prompt separate from structured reads and honors visibility", async () => {
      const tools = builtinTools.map((tool): ToolDefinitionConfig => {
        if (tool.name === "write_file") return { ...tool, codemodeVisibility: "direct-only" };
        if (tool.name === "edit_file") return { ...tool, codemodeVisibility: "codemode-only" };
        return tool;
      });
      const env = new Environment({
        workspaceDir,
        toolConfig: {
          customTools: resolveToolsWithCodemode(tools, { codemode: { mode: "on" } }),
          mcpServers: [],
        },
      });
      try {
        const listed = await env.listTools();
        expect(listed.find((t) => t.name === "read_file")?.parameters).toHaveProperty(
          "properties.prompt",
        );
        expect(listed.map((t) => t.name)).not.toContain("edit_file");
        const prompt = listed.find((t) => t.name === CODEMODE_TOOL_NAME)?.description;
        expect(prompt).toContain("edit_file(");
        expect(prompt).not.toContain("write_file(");
        expect(prompt).not.toContain("run_subagent(");
        expect(prompt).not.toMatch(/\bprompt\??:/);
        const catalog = await env.ensureCodemodeCatalog();
        expect(catalog.describeTool("read_file").declaration).not.toMatch(/\bprompt\??:/);
        expect(catalog.describeTool("edit_file").declaration).toContain("planned: true");
      } finally {
        await env.dispose();
      }
    });

    it("preserves 100% byte-identical tool list when codemode.mode is off and strips local-only metadata in listTools()", async () => {
      const offTools = resolveToolsWithCodemode(builtinTools, {
        codemode: { mode: "off" },
      });
      expect(offTools).toEqual(builtinTools);
      expect(offTools.some((t) => t.name === CODEMODE_TOOL_NAME)).toBe(false);

      const onTools = resolveToolsWithCodemode(builtinTools, {
        codemode: { mode: "on" },
      });
      const env = new Environment({
        workspaceDir,
        toolConfig: {
          customTools: onTools,
          mcpServers: [],
        },
      });
      const listed = await env.listTools();
      for (const item of listed) {
        expect(Object.keys(item).sort()).toEqual(
          item.parameters ? ["description", "name", "parameters"] : ["description", "name"],
        );
      }
      await env.dispose();
    });

    it("rejects recursive codemode invocation when called in codemode projection", async () => {
      const onTools = resolveToolsWithCodemode(builtinTools, {
        codemode: { mode: "on" },
      });
      const env = new Environment({
        workspaceDir,
        toolConfig: { customTools: onTools, mcpServers: [] },
      });

      const { outcome } = await driveExecuteTool(
        env,
        CODEMODE_TOOL_NAME,
        { description: "recursive", code: "return 1;" },
        {
          projection: "codemode",
          codemodeContext: { executionId: "cm_parent", depth: 1 },
        },
      );
      expect(outcome.result?.status).toBe("fatal");
      expect(outcome.result?.error?.code).toBe("codemode_recursive_call");
      await env.dispose();
    });
  });

  describe("Built-in tool projections", () => {
    it("read_file: returns cat -n and calls visionDescriber in direct mode, but returns raw text / empty string / image metadata without visionDescriber in codemode projection", async () => {
      const textFile = path.join(workspaceDir, "hello.txt");
      const emptyFile = path.join(workspaceDir, "empty.txt");
      const imageFile = path.join(workspaceDir, "pixel.png");
      await writeFile(textFile, "alpha\r\nbeta\ngamma\r", "utf8");
      await writeFile(emptyFile, "", "utf8");
      await writeFile(imageFile, ONE_PIXEL_PNG);

      const createLLMSpy = vi.fn(() => ({
        async *streamGenerate() {
          yield partialText("delta", "A tiny pixel image.");
          return { status: "completed" as const };
        },
        abort() {},
        getContextLimit: () => 128000,
      }));
      const visionDescriber: VisionDescriberService = {
        modelId: "mock-vision-model",
        createLLM: createLLMSpy,
      };

      const env = new Environment({
        workspaceDir,
        toolConfig: { customTools: builtinTools, mcpServers: [] },
        services: { visionDescriber },
      });

      // 1. Text file: direct vs codemode
      const directText = await driveExecuteTool(env, "read_file", { file_path: "hello.txt" });
      expect(directText.finalOutput).toContain("     1\talpha");
      expect(directText.finalOutput).toContain("     2\tbeta");

      const cmText = await driveExecuteTool(
        env,
        "read_file",
        { file_path: "hello.txt" },
        { projection: "codemode" },
      );
      expect(cmText.outcome.structured).toEqual({
        kind: "text",
        content: "alpha\r\nbeta\ngamma\r",
        truncated: false,
      });

      // 2. Empty file: direct vs codemode
      const directEmpty = await driveExecuteTool(env, "read_file", { file_path: "empty.txt" });
      expect(directEmpty.finalOutput).toContain("is an empty file (0 lines)");

      const cmEmpty = await driveExecuteTool(
        env,
        "read_file",
        { file_path: "empty.txt" },
        { projection: "codemode" },
      );
      expect(cmEmpty.outcome.structured).toEqual({
        kind: "text",
        content: "",
        truncated: false,
      });

      // 3. Image file: codemode projection must NOT call visionDescriber
      const cmImage = await driveExecuteTool(
        env,
        "read_file",
        { file_path: "pixel.png" },
        { projection: "codemode" },
      );
      expect(cmImage.outcome.structured).toEqual({
        kind: "image",
        mimeType: "image/png",
      });
      expect(createLLMSpy).not.toHaveBeenCalled();

      // Direct mode on non-vision model DOES call visionDescriber
      const directImage = await driveExecuteTool(env, "read_file", { file_path: "pixel.png" });
      expect(createLLMSpy).toHaveBeenCalledTimes(1);
      expect(directImage.finalOutput).toContain("A tiny pixel image.");

      await env.dispose();
    });

    it("streams direct command output without retaining a second structured copy", async () => {
      const env = new Environment({
        workspaceDir,
        toolConfig: { customTools: builtinTools, mcpServers: [] },
      });
      try {
        const direct = await driveExecuteTool(env, "exec_command", { cmd: "echo direct_output" });
        expect(direct.finalOutput).toContain("direct_output");
        expect(direct.outcome.structured).toBeUndefined();
      } finally {
        await env.dispose();
      }
    });

    it("exec_command and input_command: return structured exited and running payloads", async () => {
      const env = new Environment({
        workspaceDir,
        toolConfig: { customTools: builtinTools, mcpServers: [] },
      });

      expect(env.getToolConfig("exec_command")?.sequential).toBe(true);

      // Fast exiting command
      const exited = await driveExecuteTool(
        env,
        "exec_command",
        {
          description: "echo test",
          cmd: "echo hello_cm",
        },
        { projection: "codemode" },
      );
      expect(exited.outcome.structured).toEqual({
        running: false,
        output: expect.stringMatching(/^hello_cm\r?\n$/),
        truncated: false,
        exit_code: 0,
        signal: null,
      });

      // Background command + input_command kill
      const bg = await driveExecuteTool(
        env,
        "exec_command",
        {
          description: "background sleep",
          cmd: 'node -e "setTimeout(() => {}, 30000)"',
          run_in_background: true,
        },
        { projection: "codemode" },
      );
      const bgStructured = bg.outcome.structured as {
        running: boolean;
        process_id: string;
      };
      expect(bgStructured.running).toBe(true);
      expect(typeof bgStructured.process_id).toBe("string");

      const killed = await driveExecuteTool(
        env,
        "input_command",
        {
          description: "kill background sleep",
          process_id: bgStructured.process_id,
          kill: true,
        },
        { projection: "codemode" },
      );
      expect(killed.outcome.structured).toMatchObject({
        running: false,
        process_id: bgStructured.process_id,
        killed: true,
      });

      await env.dispose();
    });
  });

  describe("MCP Dual Projection (projectMcpCallToolResult)", () => {
    it("prioritizes structuredContent, keeps unjoined block arrays with binary stripped, and enforces isError and 2 MiB limits", () => {
      // 1. structuredContent priority
      const withStructured = projectMcpCallToolResult(
        {
          structuredContent: { items: [1, 2, 3], ok: true },
          content: [{ type: "text", text: "ignored in structured projection" }],
        },
        "mcp__srv__tool",
      );
      expect(withStructured.status).toBe("completed");
      expect(withStructured.ok && withStructured.structured).toEqual({
        items: [1, 2, 3],
        ok: true,
      });

      // 2. Pure text blocks -> unjoined block array preserving block boundaries
      const pureText = projectMcpCallToolResult(
        {
          content: [
            { type: "text", text: "first line" },
            { type: "text", text: "second line" },
          ],
        },
        "mcp__srv__tool",
      );
      expect(pureText.status).toBe("completed");
      expect(pureText.ok && pureText.structured).toEqual([
        { type: "text", text: "first line" },
        { type: "text", text: "second line" },
      ]);

      // 3. Mixed blocks -> array of sanitized blocks without raw base64 data
      const mixed = projectMcpCallToolResult(
        {
          content: [
            { type: "text", text: "caption" },
            { type: "image", mimeType: "image/png", data: "AAAA_BASE64_DATA" },
            {
              type: "resource_link",
              uri: "file:///notes.md",
              name: "notes.md",
              mimeType: "text/markdown",
            },
            {
              type: "resource",
              resource: {
                uri: "file:///doc.pdf",
                mimeType: "application/pdf",
                blob: "BBBB_BLOB_DATA",
              },
            },
          ],
        },
        "mcp__srv__tool",
      );
      expect(mixed.status).toBe("completed");
      expect(mixed.ok && mixed.structured).toEqual([
        { type: "text", text: "caption" },
        { type: "image", mimeType: "image/png" },
        {
          type: "resource_link",
          uri: "file:///notes.md",
          name: "notes.md",
          mimeType: "text/markdown",
        },
        {
          type: "resource",
          resource: { uri: "file:///doc.pdf", mimeType: "application/pdf" },
        },
      ]);

      // 4. Empty content -> empty array
      const empty = projectMcpCallToolResult({ content: [] }, "mcp__srv__tool");
      expect(empty.status).toBe("completed");
      expect(empty.ok && empty.structured).toEqual([]);

      // 4. isError: true -> fatal status + mcp_tool_error
      const errored = projectMcpCallToolResult(
        {
          isError: true,
          content: [{ type: "text", text: "database connection refused" }],
        },
        "mcp__srv__tool",
      );
      expect(errored.status).toBe("fatal");
      expect(!errored.ok && errored.error).toEqual({
        code: "mcp_tool_error",
        message: "database connection refused",
      });

      // 5. > 2 MiB serialized -> fatal result_too_large
      const huge = projectMcpCallToolResult(
        {
          content: [],
          structuredContent: { payload: "x".repeat(2 * 1024 * 1024 + 1024) },
        },
        "mcp__srv__tool",
      );
      expect(huge.status).toBe("fatal");
      expect(!huge.ok && huge.error.code).toBe("result_too_large");
    });

    it("redacts sensitive key names in truncateOutputPreview, preserves __proto__ as an own property, and blocks HTTP image URLs without a vision model in CodeMode read_file", async () => {
      const redactor = createRedactor({ vault: {}, hostPaths: [] });
      const rawObj = JSON.parse(
        '{"api_key":"custom-token-value","password":"my-db-password","__proto__":{"polluted":true},"normal":"kept"}',
      );
      const preview = truncateOutputPreview(rawObj, { redactor });
      expect(preview.ok).toBe(true);
      if (preview.ok) {
        const out = preview.output as Record<string, unknown>;
        expect(out["api_key"]).toBe("[REDACTED]");
        expect(out["password"]).toBe("[REDACTED]");
        expect(out["normal"]).toBe("kept");
        expect(Object.prototype.hasOwnProperty.call(out, "__proto__")).toBe(true);
        expect((out as { polluted?: unknown }).polluted).toBeUndefined();
      }

      // CodeMode read_file with HTTP image URL when session model has no vision model configured
      const noVisionEnv = new Environment({
        workspaceDir,
        toolConfig: { customTools: builtinTools, mcpServers: [] },
        services: { visionDescriber: { modelId: null } },
      });
      const httpImageRes = await driveExecuteTool(
        noVisionEnv,
        "read_file",
        { file_path: "https://example.com/photo.png" },
        { projection: "codemode" },
      );
      expect(httpImageRes.outcome.result?.status).toBe("fatal");
      expect(httpImageRes.outcome.result?.error?.code).toBe("no_vision_model");
      await noVisionEnv.dispose();
    });

    it("builds the v1 CodeMode catalog without eagerly connecting pending MCP servers", async () => {
      const env = new Environment({
        workspaceDir,
        toolConfig: {
          customTools: resolveToolsWithCodemode(builtinTools, { codemode: { mode: "on" } }),
          mcpServers: [
            {
              name: "lazy-mcp",
              config: { command: process.execPath, args: ["-e", "process.exit(1)"] },
            },
          ],
        },
      });
      try {
        expect(env.pendingMcpServerNames()).toEqual(["lazy-mcp"]);
        const catalog = await env.ensureCodemodeCatalog();
        expect(catalog.entries.map((e) => e.name).sort()).toEqual([
          "edit_file",
          "read_file",
          "write_file",
        ]);
        expect(env.pendingMcpServerNames()).toEqual(["lazy-mcp"]);
      } finally {
        await env.dispose();
      }
    });
  });
});
