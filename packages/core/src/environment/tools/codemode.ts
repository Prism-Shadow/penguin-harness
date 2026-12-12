/**
 * codemode — built-in session tool orchestration entry point (PRFC-0044 §1, §2, §3.4, §5.3).
 *
 * Exposes `codemode({ description, code, input })` to the LLM when `codemode.mode === "on"`.
 * - Outer permission is `"r"` (read-only); inner `tools.*` calls go through the Session's
 *   approval gate with their own tool permissions (`r` / `rw`), `[command_policy]`, and hooks.
 * - `timeoutMs: -1` and `maxOutputLength: -1` disable Environment's default 120s / 16,000-char
 *   wrappers so the shared CodeMode executor governs the 300s dual-clock and 10,000-token
 *   valid-JSON preview budgets.
 * - `codemodeExcluded: true` prevents `codemode` from appearing inside its own `tools.*` catalog.
 */
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { AmspRecord } from "@prismshadow/amsp/records";
import type { EnvironmentServices, ToolDefinitionConfig } from "../../interfaces/index.js";
import type { BuiltinTool, ToolExecutionContext, ToolResult } from "./types.js";
import {
  CODEMODE_TOOL_NAME,
  type CodemodeToolCatalog,
  buildCodemodeToolCatalog,
} from "../../codemode/catalog.js";
import {
  type CodemodeToolContractEntry,
  type CompileCodemodeDtsOptions,
  compileCodemodeDts,
} from "../../codemode/dts-compiler.js";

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
  'to this Session\'s tools (`tools.<name>(args)` or `tools["<name>"](args)`), read-only `input`, ' +
  "and discovery helpers (`ALL_TOOLS`, `searchTools(query, limit?)`, `describeTool(name)`). " +
  "Await every file change you stage with edit_file or write_file. After the script returns, " +
  "the user reviews the complete diff before files are written. read_file reads the current filesystem. " +
  "Top-level `await` and `return` are supported; return a finite JSON value.";

/**
 * Compiles the full `codemode` tool description containing the deterministic `.d.ts` contract
 * block for the given catalog or tool list.
 */
export function buildCodemodeToolDescription(
  catalogOrTools: CodemodeToolCatalog | readonly CodemodeToolContractEntry[],
  dtsOptions?: CompileCodemodeDtsOptions,
): string {
  const compiled =
    "compiledDts" in catalogOrTools
      ? dtsOptions === undefined
        ? catalogOrTools.compiledDts
        : compileCodemodeDts(catalogOrTools.entries, dtsOptions)
      : compileCodemodeDts(catalogOrTools, dtsOptions);

  return `${CODEMODE_DESCRIPTION_HEADER}\n\n\`\`\`ts\n${compiled.dts}\n\`\`\``;
}

/**
 * Synthesizes a `ToolDefinitionConfig` for the built-in `codemode` tool from a frozen
 * `CodemodeToolCatalog` or list of `ToolDefinitionConfig` entries.
 */
export function createCodemodeToolDefinition(
  catalogOrTools: CodemodeToolCatalog | readonly ToolDefinitionConfig[],
  overrides?: Partial<ToolDefinitionConfig> & { dtsOptions?: CompileCodemodeDtsOptions },
): ToolDefinitionConfig {
  const catalog =
    "compiledDts" in catalogOrTools
      ? catalogOrTools
      : buildCodemodeToolCatalog(catalogOrTools, {
          ...(overrides?.dtsOptions ? { dtsOptions: overrides.dtsOptions } : {}),
        });
  const description =
    overrides?.description ?? buildCodemodeToolDescription(catalog, overrides?.dtsOptions);
  return {
    name: overrides?.name ?? CODEMODE_TOOL_NAME,
    description,
    parameters: overrides?.parameters ?? CODEMODE_PARAMETERS_SCHEMA,
    permission: overrides?.permission ?? "r",
    timeoutMs: overrides?.timeoutMs ?? -1,
    maxOutputLength: overrides?.maxOutputLength ?? -1,
    call_description: overrides?.call_description ?? true,
    codemodeExcluded: true,
    ...(overrides?.codemodeVisibility !== undefined
      ? { codemodeVisibility: overrides.codemodeVisibility }
      : {}),
    ...(overrides?.guidance !== undefined ? { guidance: overrides.guidance } : {}),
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
  const enrichedDefinition: ToolDefinitionConfig = {
    ...definition,
    name: definition.name || CODEMODE_TOOL_NAME,
    parameters: definition.parameters ?? CODEMODE_PARAMETERS_SCHEMA,
    permission: definition.permission ?? "r",
    timeoutMs: definition.timeoutMs ?? -1,
    maxOutputLength: definition.maxOutputLength ?? -1,
    codemodeExcluded: true,
  };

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
