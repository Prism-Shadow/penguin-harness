import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assistantText,
  partialText,
  toolCall,
  userText,
  withOrigin,
} from "@prismshadow/amsp/records";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/amsp/records";
import {
  CODEMODE_TOOL_NAME,
  buildCodemodeToolCatalog,
  describeCodemodeTool,
  formatUnknownToolError,
  searchCodemodeCatalog,
  suggestSimilarToolNames,
} from "../../src/codemode/catalog.js";
import { Environment } from "../../src/environment/environment.js";
import { projectMcpCallToolResult } from "../../src/environment/mcp/provider.js";
import { truncateOutputPreview } from "../../src/codemode/budget.js";
import { createRedactor } from "../../src/security/redactor.js";
import { createCodemodeToolDefinition } from "../../src/environment/tools/codemode.js";
import { resolveToolsWithCodemode } from "../../src/environment/tools/registry.js";
import type {
  SubagentHandle,
  SubagentRunner,
  ToolDefinitionConfig,
  ToolExecutionOutcome,
  VisionDescriberService,
} from "../../src/interfaces/index.js";
import {
  buildToolConfig,
  loadAgentState,
  selectBuiltinToolsForModel,
} from "../../src/state/agent-state.js";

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

describe("PRFC-0044 M3: Tool Catalog, Discovery Helpers & Dual Projection Contract", () => {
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

  describe("Catalog filtering, discovery helpers, and Levenshtein Top-3 diagnostics", () => {
    it("declares the read_file prompt argument only for models that need a vision description", () => {
      const textCatalog = buildCodemodeToolCatalog(selectBuiltinToolsForModel(builtinTools, false));
      const visionCatalog = buildCodemodeToolCatalog(
        selectBuiltinToolsForModel(builtinTools, true),
      );
      expect(textCatalog.describeTool("read_file").declaration).toMatch(/\bprompt\??:/);
      expect(visionCatalog.describeTool("read_file").declaration).not.toMatch(/\bprompt\??:/);
    });

    it("filters out codemode, direct-only, codemodeExcluded, and subagent tools at max depth", () => {
      const tools: ToolDefinitionConfig[] = [
        ...builtinTools,
        createCodemodeToolDefinition(builtinTools),
        {
          name: "direct_only_tool",
          description: "Direct only",
          codemodeVisibility: "direct-only",
        },
        {
          name: "excluded_tool",
          description: "Excluded",
          codemodeExcluded: true,
        },
        {
          name: "codemode_only_tool",
          description: "Only in codemode catalog",
          codemodeVisibility: "codemode-only",
          parameters: { type: "object", properties: { q: { type: "string" } } },
        },
      ];

      const normalCatalog = buildCodemodeToolCatalog(tools);
      expect(normalCatalog.byName.has(CODEMODE_TOOL_NAME)).toBe(false);
      expect(normalCatalog.byName.has("direct_only_tool")).toBe(false);
      expect(normalCatalog.byName.has("excluded_tool")).toBe(false);
      expect(normalCatalog.byName.has("codemode_only_tool")).toBe(true);
      expect(normalCatalog.byName.has("run_subagent")).toBe(true);
      expect(normalCatalog.byName.has("input_subagent")).toBe(true);

      // At max subagent depth, run_subagent and input_subagent are removed
      const maxDepthCatalog = buildCodemodeToolCatalog(tools, {
        atMaxSubagentDepth: true,
      });
      expect(maxDepthCatalog.byName.has("run_subagent")).toBe(false);
      expect(maxDepthCatalog.byName.has("input_subagent")).toBe(false);
    });

    it("supports ALL_TOOLS, searchCodemodeCatalog, describeCodemodeTool (including omitted tools), and Levenshtein Top-3 suggestions", () => {
      const tools: ToolDefinitionConfig[] = [
        ...builtinTools,
        {
          name: "mcp__github__search_issues",
          description: "Search GitHub issues by repository and label",
          guidance: "Prefer narrow queries with repo:owner/name",
          parameters: {
            type: "object",
            properties: { query: { type: "string" } },
            required: ["query"],
          },
        },
      ];
      // Force small inline prompt budget so some tools are omitted from inline .d.ts
      const catalog = buildCodemodeToolCatalog(tools, {
        dtsOptions: { maxInlineTokens: 250 },
      });

      expect(catalog.ALL_TOOLS.length).toBe(catalog.entries.length);
      expect(Object.isFrozen(catalog.ALL_TOOLS)).toBe(true);

      // searchCodemodeCatalog finds matching tools deterministically
      const searchHits = searchCodemodeCatalog(catalog, "github issues");
      expect(searchHits.length).toBeGreaterThan(0);
      expect(searchHits[0]?.name).toBe("mcp__github__search_issues");

      // describeCodemodeTool works even for tools omitted from inline .d.ts
      expect(catalog.compiledDts.omittedToolNames.length).toBeGreaterThan(0);
      const omittedName = catalog.compiledDts.omittedToolNames[0]!;
      const described = describeCodemodeTool(catalog, omittedName);
      expect(described.name).toBe(omittedName);
      expect(described.declaration).toContain(omittedName);
      expect(described.truncated).toBe(false);

      // Levenshtein Top-3 suggestions on unknown tool
      const candidateNames = catalog.entries.map((e) => e.name);
      const suggestions = suggestSimilarToolNames(candidateNames, "read_fil");
      expect(suggestions[0]).toBe("read_file");
      expect(suggestions.length).toBeLessThanOrEqual(3);

      const errText = formatUnknownToolError(candidateNames, "read_fil");
      expect(errText).toContain('Unknown tool "read_fil"');
      expect(errText).toContain("read_file");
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
      const codemodeDef = onTools.find((t) => t.name === CODEMODE_TOOL_NAME);
      expect(codemodeDef).toBeDefined();
      expect(codemodeDef?.permission).toBe("r");
      expect(codemodeDef?.timeoutMs).toBe(-1);
      expect(codemodeDef?.maxOutputLength).toBe(-1);
      expect(codemodeDef?.codemodeExcluded).toBe(true);
      expect(codemodeDef?.description).toContain("declare const tools:");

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

  describe("7 Built-in Tools Dual Projection", () => {
    it("read_file: returns cat -n and calls visionDescriber in direct mode, but returns raw text / empty string / image metadata without visionDescriber in codemode projection", async () => {
      const textFile = path.join(workspaceDir, "hello.txt");
      const emptyFile = path.join(workspaceDir, "empty.txt");
      const imageFile = path.join(workspaceDir, "pixel.png");
      await writeFile(textFile, "alpha\nbeta\ngamma\n", "utf8");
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
        content: "alpha\nbeta\ngamma\n",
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

    it("write_file and edit_file: mark sequential: true and return structured metadata", async () => {
      const env = new Environment({
        workspaceDir,
        toolConfig: { customTools: builtinTools, mcpServers: [] },
      });

      expect(env.getToolConfig("write_file")?.sequential).toBe(true);
      expect(env.getToolConfig("edit_file")?.sequential).toBe(true);

      // write_file (create)
      const created = await driveExecuteTool(
        env,
        "write_file",
        { file_path: "notes.txt", content: "line 1\nline 2\n" },
        { projection: "codemode" },
      );
      expect(created.outcome.structured).toEqual({
        file_path: "notes.txt",
        action: "created",
        bytes: 14,
        lines: 2,
      });

      // edit_file (replace)
      const edited = await driveExecuteTool(
        env,
        "edit_file",
        {
          file_path: "notes.txt",
          old_string: "line 2",
          new_string: "line two updated",
        },
        { projection: "codemode" },
      );
      expect(edited.outcome.structured).toMatchObject({
        file_path: "notes.txt",
        replaced: 1,
      });
      expect((edited.outcome.structured as { diff?: string }).diff).toContain("line two updated");

      await env.dispose();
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
          cmd: "node -e \"process.stdout.write('hello_cm')\"",
        },
        { projection: "codemode" },
      );
      expect(exited.outcome.structured).toEqual({
        running: false,
        output: "hello_cm",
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

    it("run_subagent and input_subagent: return structured completed and running payloads", async () => {
      const mockRunner: SubagentRunner = {
        async spawn() {
          let round = 0;
          const handle: SubagentHandle = {
            sessionId: "session-2026-12-02-17-00-00-abcd1234",
            async *run() {
              round += 1;
              yield withOrigin(
                assistantText(`Subagent finished round ${round}`),
                "session-2026-12-02-17-00-00-abcd1234",
              );
              return null;
            },
            steer() {
              return false;
            },
            dispose() {},
          };
          return handle;
        },
      };

      const env = new Environment({
        workspaceDir,
        toolConfig: { customTools: builtinTools, mcpServers: [] },
        services: { subagentRunner: mockRunner },
      });

      // Foreground completed run_subagent
      const fg = await driveExecuteTool(
        env,
        "run_subagent",
        {
          description: "run child",
          prompt: "do subtask",
        },
        { projection: "codemode" },
      );
      expect(fg.outcome.structured).toMatchObject({
        running: false,
        status: "completed",
        summary: "Subagent finished round 1",
      });

      // Background run_subagent + input_subagent poll/follow-up
      const bg = await driveExecuteTool(
        env,
        "run_subagent",
        {
          description: "run child in bg",
          prompt: "do bg subtask",
          run_in_background: true,
        },
        { projection: "codemode" },
      );
      const bgData = bg.outcome.structured as {
        running: boolean;
        subagent_id: string;
        session_id: string;
      };
      expect(bgData.subagent_id).toBe("abcd1234");
      expect(bgData.session_id).toBe("session-2026-12-02-17-00-00-abcd1234");

      const followUp = await driveExecuteTool(
        env,
        "input_subagent",
        {
          description: "follow up child",
          subagent_id: "abcd1234",
          prompt: "next round",
        },
        { projection: "codemode" },
      );
      expect(followUp.outcome.structured).toMatchObject({
        subagent_id: "abcd1234",
        session_id: "session-2026-12-02-17-00-00-abcd1234",
        running: false,
        status: "completed",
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
