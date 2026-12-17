/**
 * codemode — built-in session tool orchestration entry point (PRFC-0044 §1, §2, §3.4, §5.3).
 *
 * Exposes `codemode({ description, code, input })` to the LLM when `codemode.mode === "on"`.
 * - Outer permission is `"r"` (read-only); inner `tools.*` calls go through the Session's
 *   approval gate with their own tool permissions (`r` / `rw`) and hooks.
 * - `timeoutMs: -1` and `maxOutputLength: -1` disable Environment's default 120s / 16,000-char
 *   wrappers so the shared CodeMode executor governs the 300s dual-clock and 10,000-token
 *   valid-JSON preview budgets.
 * - `codemodeExcluded: true` prevents `codemode` from appearing inside its own `tools.*` catalog.
 */
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { EnvironmentServices, ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import { CODEMODE_TOOL_NAME, type CodemodeToolCatalog } from "../../codemode/catalog.js";
import type { CodemodeResult } from "../../codemode/protocol.js";

export { CODEMODE_TOOL_NAME };

/** Parameters JSON Schema for the built-in `codemode` tool. */
export const CODEMODE_PARAMETERS_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    description: {
      type: "string",
      description:
        "Required, and emit it first, before the other arguments: it is shown to the user while the call runs. One short sentence describing what this script is doing and why, written in the user's language.",
    },
    code: {
      type: "string",
      description:
        "JavaScript source body to execute in the isolated QuickJS-WASM sandbox. Supports top-level await and return; must return a finite JSON-serializable value (or omit return for null).",
    },
    input: {
      type: "object",
      description:
        "Optional read-only JSON object bound to the global `input` inside the sandbox (defaults to `{}`).",
      additionalProperties: true,
    },
  },
  required: ["description", "code"],
  additionalProperties: false,
};

const CODEMODE_DESCRIPTION_HEADER =
  "Execute a JavaScript orchestration script in an isolated QuickJS-WASM sandbox with direct access " +
  'to this Session\'s enabled file tools (`tools.<name>(args)` or `tools["<name>"](args)`) and read-only `input`. ' +
  "Await every edit_file/write_file call; staged changes are reviewed as one diff before writing. " +
  "read_file reads current disk. Top-level `await` and `return` are supported; return a finite JSON value.";

export function buildCodemodeToolDescription(catalog: CodemodeToolCatalog): string {
  const discoveryNote =
    catalog.compiledDts.omittedToolNames.length > 0
      ? " Use `ALL_TOOLS`, `searchTools(query, limit?)`, and `describeTool(name)` to discover omitted tools."
      : "";
  return `${CODEMODE_DESCRIPTION_HEADER}${discoveryNote}\n\n\`\`\`ts\n${catalog.compiledDts.dts}\n\`\`\``;
}

/** Environment adds the declarations after assembling the enabled tools. */
export function createCodemodeToolDefinition(
  overrides?: ToolDefinitionConfig,
): ToolDefinitionConfig {
  return {
    ...overrides,
    name: CODEMODE_TOOL_NAME,
    description: CODEMODE_DESCRIPTION_HEADER,
    parameters: overrides?.parameters ?? CODEMODE_PARAMETERS_SCHEMA,
    permission: overrides?.permission ?? "r",
    timeoutMs: overrides?.timeoutMs ?? -1,
    maxOutputLength: overrides?.maxOutputLength ?? -1,
    call_description: overrides?.call_description ?? true,
    codemodeExcluded: true,
  };
}

export interface CodemodeToolExecutorService {
  readonly dataRoot?: string;
  readMode(): Promise<"off" | "on">;
  execute(
    request: { code: unknown; input?: unknown },
    context: ToolExecutionContext,
  ): AsyncGenerator<AmspRecord, CodemodeResult, void>;
}

/**
 * Factory for the built-in `codemode` tool (`BUILTIN_TOOL_FACTORIES["codemode"]`).
 */
export function createCodemodeTool(
  definition: ToolDefinitionConfig,
  services?: EnvironmentServices,
): BuiltinTool {
  const enrichedDefinition = createCodemodeToolDefinition(definition);

  return {
    name: enrichedDefinition.name,
    definition: enrichedDefinition,
    async *execute(
      args: Record<string, unknown>,
      ctx: ToolExecutionContext,
    ): AsyncGenerator<AmspRecord, ToolResult | void> {
      const executor = services?.codemodeExecutor;
      let result: CodemodeResult;
      if (ctx.projection === "codemode" || ctx.codemodeContext !== undefined) {
        result = rejectCodemode("codemode_recursive_call", "CodeMode cannot invoke itself.");
      } else if (executor) {
        result = yield* executor.execute({ code: args["code"], input: args["input"] }, ctx);
      } else {
        result = rejectCodemode("codemode_unavailable", "The Session has no CodeMode executor.");
      }
      yield partialToolCallOutput({
        eventType: "delta",
        output: JSON.stringify(result),
        toolCallId: ctx.toolCallId,
      });
      return {
        status: result.status,
        ...(result.error ? { error: result.error } : {}),
      };
    },
  };
}

export function rejectCodemode(code: string, message: string): CodemodeResult {
  return { status: "fatal", output: null, output_truncated: false, error: { code, message } };
}
