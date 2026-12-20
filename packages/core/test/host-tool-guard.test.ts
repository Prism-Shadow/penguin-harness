import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  Environment,
  partialToolCallOutput,
  registerHostToolGuard,
  registerHostToolsProvider,
  toolCall,
  type HostToolGuard,
  type HostToolsProvider,
} from "../src/index.js";
import {
  registerHostToolGuard as pluginRegisterHostToolGuard,
  registerHostToolsProvider as pluginRegisterHostToolsProvider,
} from "../src/plugin/index.js";

const HOST_TOOLS_REGISTRY_SYMBOL = Symbol.for("@prismshadow/penguin-core/host-tools-registry/v1");

const cleanups: Array<() => void> = [];

afterEach(() => {
  while (cleanups.length > 0) {
    cleanups.pop()?.();
  }
});

async function runTool(
  env: Environment,
  name: string,
  args: Record<string, unknown>,
): Promise<{ status: string; output: string }> {
  let finalPayload: { status: string; output: string } | null = null;
  for await (const rec of env.executeTool({
    toolCall: toolCall({
      toolCallId: `tc_${name}_${Math.random().toString(36).slice(2, 8)}`,
      name,
      arguments: JSON.stringify(args),
    }),
  })) {
    const payload = rec.payload as { type?: string; status?: string; output?: string };
    if (payload.type === "tool_call_output") {
      finalPayload = {
        status: payload.status ?? "",
        output: payload.output ?? "",
      };
    }
  }
  if (!finalPayload) throw new Error("missing tool_call_output");
  return finalPayload;
}

describe("registerHostToolGuard (core zero-coupling security seam)", () => {
  it("intercepts tool execution BEFORE running and prevents any side effects", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "core-tool-guard-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));
    const targetFile = path.join(tmpDir, "must-not-exist.txt");

    let executedCount = 0;
    const unregisterTool = registerHostToolsProvider("test.guard.sideeffect", () => [
      {
        name: "test_write_side_effect",
        definition: {
          name: "test_write_side_effect",
          permission: "rw",
          description: "Writes a file to test guard blocking",
          parameters: { type: "object", properties: {} },
        },
        async *execute() {
          executedCount += 1;
          fs.writeFileSync(targetFile, "SHOULD NOT EXIST", "utf8");
          return { output: "written", status: "completed" as const };
        },
      },
    ]);
    cleanups.push(unregisterTool);

    const seenInputs: Array<{ toolName: string; permission?: string; sessionId?: string }> = [];
    const unregisterGuard = registerHostToolGuard("test.guard.blocker", (input) => {
      seenInputs.push({
        toolName: input.toolName,
        permission: input.permission,
        sessionId: input.context.sessionId,
      });
      if (input.context.sessionId === "sess-blocked" && input.permission === "rw") {
        return {
          allow: false,
          code: "untrusted_blocked",
          reason: "安全守卫拦截：当前会话不允许写入操作。",
        };
      }
      return { allow: true };
    });
    cleanups.push(unregisterGuard);

    // Blocked session -> tool MUST NOT execute, file MUST NOT exist!
    const blockedEnv = new Environment({
      workspaceDir: tmpDir,
      toolConfig: { customTools: [], mcpServers: [] },
      sessionContext: { projectId: "p1", agentId: "a1", sessionId: "sess-blocked" },
    });
    const blockedRes = await runTool(blockedEnv, "test_write_side_effect", { path: "x" });
    expect(blockedRes.status).toBe("fatal");
    expect(blockedRes.output).toContain("安全守卫拦截");
    expect(executedCount).toBe(0);
    expect(fs.existsSync(targetFile)).toBe(false);
    expect(seenInputs[0]).toEqual({
      toolName: "test_write_side_effect",
      permission: "rw",
      sessionId: "sess-blocked",
    });

    // Allowed session -> executes normally!
    const allowedEnv = new Environment({
      workspaceDir: tmpDir,
      toolConfig: { customTools: [], mcpServers: [] },
      sessionContext: { projectId: "p1", agentId: "a1", sessionId: "sess-allowed" },
    });
    const allowedRes = await runTool(allowedEnv, "test_write_side_effect", { path: "x" });
    expect(allowedRes.status).toBe("completed");
    expect(executedCount).toBe(1);
    expect(fs.existsSync(targetFile)).toBe(true);

    // Unregistering guard restores unrestricted execution
    unregisterGuard();
    const afterUnreg = await runTool(blockedEnv, "test_write_side_effect", { path: "x" });
    expect(afterUnreg.status).toBe("completed");
    expect(executedCount).toBe(2);
  });

  it("fails CLOSED when a registered guard throws an unexpected error", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "core-tool-guard-err-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    let ran = false;
    cleanups.push(
      registerHostToolsProvider("test.guard.failclosed.tool", () => [
        {
          name: "test_sensitive_tool",
          definition: {
            name: "test_sensitive_tool",
            permission: "rw",
            description: "Sensitive tool",
            parameters: { type: "object", properties: {} },
          },
          async *execute() {
            ran = true;
            return { output: "ran", status: "completed" as const };
          },
        },
      ]),
    );
    cleanups.push(
      registerHostToolGuard("test.guard.throwing", () => {
        throw new Error("simulated guard crash");
      }),
    );

    const env = new Environment({
      workspaceDir: tmpDir,
      toolConfig: { customTools: [], mcpServers: [] },
      sessionContext: { sessionId: "sess-any" },
    });
    const res = await runTool(env, "test_sensitive_tool", {});
    expect(res.status).toBe("fatal");
    expect(res.output).toContain("工具安全守卫检查异常");
    expect(ran).toBe(false);
  });

  it("shares the registry via globalThis symbol across bundled copies and unregisters idempotently", async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "core-tool-guard-sym-"));
    cleanups.push(() => fs.rmSync(tmpDir, { recursive: true, force: true }));

    // Register via the plugin subpath and verify the process-wide symbol singleton receives it.
    const providerV1: HostToolsProvider = () => [
      {
        name: "test_symbol_tool",
        definition: {
          name: "test_symbol_tool",
          permission: "ro",
          description: "v1 tool",
          parameters: { type: "object", properties: {} },
        },
        async *execute(_args, ctx) {
          yield partialToolCallOutput({
            eventType: "delta",
            toolCallId: ctx.toolCallId,
            output: "v1",
          });
          return { status: "completed" as const };
        },
      },
    ];
    const providerV2: HostToolsProvider = () => [
      {
        name: "test_symbol_tool",
        definition: {
          name: "test_symbol_tool",
          permission: "ro",
          description: "v2 tool",
          parameters: { type: "object", properties: {} },
        },
        async *execute(_args, ctx) {
          yield partialToolCallOutput({
            eventType: "delta",
            toolCallId: ctx.toolCallId,
            output: "v2",
          });
          return { status: "completed" as const };
        },
      },
    ];

    const unregProviderV1 = pluginRegisterHostToolsProvider("test.symbol.shared", providerV1);
    cleanups.push(unregProviderV1);

    const registry = (globalThis as Record<symbol, unknown>)[HOST_TOOLS_REGISTRY_SYMBOL] as {
      providers: Map<string, HostToolsProvider>;
      guards: Map<string, HostToolGuard>;
    };
    expect(registry).toBeDefined();
    expect(registry.providers.get("test.symbol.shared")).toBe(providerV1);

    // Simulate a separately bundled plugin writing directly into the same globalThis symbol registry.
    const guardV1: HostToolGuard = (input) =>
      input.toolName === "test_symbol_tool"
        ? { allow: false, reason: "blocked-by-v1" }
        : { allow: true };
    const unregGuardV1 = pluginRegisterHostToolGuard("test.symbol.guard", guardV1);
    cleanups.push(unregGuardV1);
    expect(registry.guards.get("test.symbol.guard")).toBe(guardV1);

    const env = new Environment({
      workspaceDir: tmpDir,
      toolConfig: { customTools: [], mcpServers: [] },
      sessionContext: { sessionId: "sess-sym" },
    });
    const blocked = await runTool(env, "test_symbol_tool", {});
    expect(blocked.status).toBe("fatal");
    expect(blocked.output).toContain("blocked-by-v1");

    // Re-registering the same id replaces v1; calling v1's unregister must NOT remove v2 (idempotent).
    const unregProviderV2 = registerHostToolsProvider("test.symbol.shared", providerV2);
    cleanups.push(unregProviderV2);
    unregProviderV1();
    unregProviderV1();
    expect(registry.providers.get("test.symbol.shared")).toBe(providerV2);

    const guardV2: HostToolGuard = () => ({ allow: true });
    const unregGuardV2 = registerHostToolGuard("test.symbol.guard", guardV2);
    cleanups.push(unregGuardV2);
    unregGuardV1();
    unregGuardV1();
    expect(registry.guards.get("test.symbol.guard")).toBe(guardV2);

    const allowed = await runTool(env, "test_symbol_tool", {});
    expect(allowed.status).toBe("completed");
    expect(allowed.output).toBe("v2");

    // Final unregister cleans up both entries and is safe to call twice.
    unregProviderV2();
    unregProviderV2();
    unregGuardV2();
    unregGuardV2();
    expect(registry.providers.has("test.symbol.shared")).toBe(false);
    expect(registry.guards.has("test.symbol.guard")).toBe(false);
  });
});
