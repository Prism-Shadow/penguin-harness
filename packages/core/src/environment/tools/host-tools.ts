/**
 * Host Tools Provider & Guard registry — allows hosting processes and external plugins
 * to contribute dynamic, session-aware BuiltinTool instances and execution security guards
 * to every Environment without coupling core to domain packages.
 *
 * The registry maps are stored on a process-wide `globalThis[Symbol.for(...)]` singleton
 * so that bundled code plugins (which carry their own compiled copy of this module) write
 * into the exact same registry that the host Environment reads at runtime.
 */
import type { ToolPermission } from "../../interfaces/index.js";
import type { BuiltinTool } from "./types.js";

export interface HostToolContext {
  projectId?: string;
  agentId?: string;
  sessionId?: string;
  workspaceDir: string;
}

export type HostToolsProvider = (ctx: HostToolContext) => ReadonlyArray<BuiltinTool>;

export interface HostToolGuardInput {
  toolName: string;
  permission?: ToolPermission;
  args: Record<string, unknown>;
  context: HostToolContext;
}

export type HostToolGuardDecision =
  | { allow: true }
  | { allow: false; reason: string; code?: string };

export type HostToolGuard = (
  input: HostToolGuardInput,
) => HostToolGuardDecision | Promise<HostToolGuardDecision>;

const HOST_TOOLS_REGISTRY_SYMBOL = Symbol.for("@prismshadow/penguin-core/host-tools-registry/v1");

interface HostToolsRegistry {
  providers: Map<string, HostToolsProvider>;
  guards: Map<string, HostToolGuard>;
}

function getRegistry(): HostToolsRegistry {
  const g = globalThis as Record<symbol, unknown>;
  const existing = g[HOST_TOOLS_REGISTRY_SYMBOL] as HostToolsRegistry | undefined;
  if (existing && existing.providers instanceof Map && existing.guards instanceof Map) {
    return existing;
  }
  const created: HostToolsRegistry = {
    providers: new Map<string, HostToolsProvider>(),
    guards: new Map<string, HostToolGuard>(),
  };
  g[HOST_TOOLS_REGISTRY_SYMBOL] = created;
  return created;
}

/**
 * Registers a host tools provider under a unique `id`. Re-registering the same `id`
 * replaces the previous provider. Returns an idempotent unregister callback.
 */
export function registerHostToolsProvider(id: string, provider: HostToolsProvider): () => void {
  const { providers } = getRegistry();
  providers.set(id, provider);
  return () => {
    const current = getRegistry().providers;
    if (current.get(id) === provider) {
      current.delete(id);
    }
  };
}

/**
 * Registers a host tool execution guard under a unique `id`. Re-registering the same `id`
 * replaces the previous guard. Guards run before ANY builtin, host, or MCP tool executes.
 * Returns an idempotent unregister callback.
 */
export function registerHostToolGuard(id: string, guard: HostToolGuard): () => void {
  const { guards } = getRegistry();
  guards.set(id, guard);
  return () => {
    const current = getRegistry().guards;
    if (current.get(id) === guard) {
      current.delete(id);
    }
  };
}

/**
 * Evaluates all registered host tool guards before executing a tool.
 * Short-circuits on the first `{ allow: false }` decision. Fails CLOSED if a guard throws
 * so unexpected errors can never bypass a registered security boundary.
 */
export async function evaluateRegisteredHostToolGuards(
  input: HostToolGuardInput,
): Promise<HostToolGuardDecision> {
  for (const [id, guard] of getRegistry().guards.entries()) {
    try {
      const verdict = await guard(input);
      if (verdict && verdict.allow === false) {
        return {
          allow: false,
          reason:
            typeof verdict.reason === "string" && verdict.reason.trim() !== ""
              ? verdict.reason
              : `Blocked by host tool guard "${id}".`,
          ...(verdict.code ? { code: verdict.code } : {}),
        };
      }
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[penguin] host tool guard "${id}" failed closed: ${detail}\n`);
      return {
        allow: false,
        code: "host_tool_guard_error",
        reason: "工具安全守卫检查异常，已按安全默认拦截本次执行。",
      };
    }
  }
  return { allow: true };
}

/**
 * Resolves all currently registered host tools for a given session/workspace context.
 * Earlier providers win on name collisions; throwing providers are isolated so core
 * tool execution remains unaffected.
 */
export function resolveRegisteredHostTools(ctx: HostToolContext): Map<string, BuiltinTool> {
  const resolved = new Map<string, BuiltinTool>();
  for (const [id, provider] of getRegistry().providers.entries()) {
    let tools: ReadonlyArray<BuiltinTool>;
    try {
      tools = provider(ctx);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      process.stderr.write(`[penguin] host tools provider "${id}" failed: ${detail}\n`);
      continue;
    }
    for (const tool of tools) {
      if (!tool || typeof tool.name !== "string" || tool.name.length === 0) continue;
      if (!resolved.has(tool.name)) {
        resolved.set(tool.name, tool);
      }
    }
  }
  return resolved;
}
