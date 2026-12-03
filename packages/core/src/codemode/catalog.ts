/**
 * CodeMode Tool Catalog, Built-in Output Schemas, and Discovery Surface (PRFC-0044 §3.4, §3.5, §5.2, §5.3).
 *
 * Responsibilities:
 * - Supplies the canonical `outputSchema` and `sequential` metadata for the 7 built-in tools.
 * - Filters the Session's assembled tool definitions into an immutable CodeMode catalog snapshot
 *   (excluding `codemode` itself, `codemodeVisibility: "direct-only"`, `codemodeExcluded: true`,
 *   disabled tools, and `run_subagent` / `input_subagent` when at the subagent depth limit).
 * - Implements the deterministic discovery helpers (`ALL_TOOLS`, `searchTools`, `describeTool`)
 *   and Levenshtein Top-3 unknown-tool diagnostics.
 */
import type { ToolDefinitionConfig, ToolPermission } from "../interfaces/index.js";
import {
  type CodemodeToolContractEntry,
  type CompileCodemodeDtsOptions,
  type CompiledCodemodeDts,
  MAX_DESCRIBE_DECLARATION_CHARS,
  compareCodePoint,
  compileCodemodeDts,
  compileToolDeclaration,
  resolveToolNamespace,
} from "./dts-compiler.js";

/** Name of the built-in CodeMode orchestration tool. */
export const CODEMODE_TOOL_NAME = "codemode";

const SUBAGENT_TOOL_NAMES = new Set(["run_subagent", "input_subagent"]);

// ---------------------------------------------------------------------------
// Canonical Output Schemas & Sequential Flags for the 7 Built-in Tools
// ---------------------------------------------------------------------------

export const READ_FILE_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    {
      type: "object",
      properties: {
        kind: { const: "text", description: "Discriminant for UTF-8 text file content." },
        content: {
          type: "string",
          description: "Raw file text for the requested window without line-number prefixes.",
        },
        truncated: {
          type: "boolean",
          description: "True when more lines remain beyond the returned window or output budget.",
        },
        nextOffset: {
          type: "number",
          description: "1-based line offset to pass on the next call when truncated is true.",
        },
      },
      required: ["kind", "content", "truncated"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        kind: { const: "image", description: "Discriminant for validated image files." },
        mimeType: { type: "string", description: "Detected image MIME type (e.g. image/png)." },
      },
      required: ["kind", "mimeType"],
      additionalProperties: false,
    },
  ],
};

export const EDIT_FILE_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    file_path: { type: "string", description: "Path of the edited file as passed to edit_file." },
    replaced: { type: "number", description: "Number of occurrences replaced." },
    diff: { type: "string", description: "Unified diff snippet of the replacement sites." },
    omitted_replacements: {
      type: "number",
      description: "Number of replacement sites omitted from the diff preview.",
    },
  },
  required: ["file_path", "replaced"],
  additionalProperties: false,
};

export const WRITE_FILE_OUTPUT_SCHEMA: Record<string, unknown> = {
  type: "object",
  properties: {
    file_path: { type: "string", description: "Path of the written file as passed to write_file." },
    action: {
      enum: ["created", "overwrote"],
      description: "Whether the file was newly created or overwrote an existing file.",
    },
    bytes: { type: "number", description: "UTF-8 byte length written." },
    lines: { type: "number", description: "Line count of the written content." },
    unchanged: {
      type: "boolean",
      description: "True when overwriting an existing file with identical content.",
    },
    lines_added: {
      type: "number",
      description: "Lines added compared to the previous file content on overwrite.",
    },
    lines_removed: {
      type: "number",
      description: "Lines removed compared to the previous file content on overwrite.",
    },
  },
  required: ["file_path", "action", "bytes", "lines"],
  additionalProperties: false,
};

export const EXEC_COMMAND_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    {
      type: "object",
      properties: {
        running: { const: true, description: "Command is still running in the background." },
        process_id: {
          type: "string",
          description: "Background session handle for follow-up calls to input_command.",
        },
        output: {
          type: "string",
          description: "Combined stdout/stderr collected before yielding.",
        },
        truncated: {
          type: "boolean",
          description: "True when collected output exceeded the per-call output budget.",
        },
        detached: {
          type: "boolean",
          description: "True when detached to the background by user action or run_in_background.",
        },
      },
      required: ["running", "process_id", "output", "truncated"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        running: { const: false, description: "Command has exited." },
        output: { type: "string", description: "Combined stdout/stderr produced by the command." },
        truncated: {
          type: "boolean",
          description: "True when collected output exceeded the per-call output budget.",
        },
        exit_code: {
          anyOf: [{ type: "number" }, { type: "null" }],
          description: "Process exit code, or null if terminated by a signal.",
        },
        signal: {
          anyOf: [{ type: "string" }, { type: "null" }],
          description: "Termination signal name, or null if exited normally.",
        },
      },
      required: ["running", "output", "truncated", "exit_code", "signal"],
      additionalProperties: false,
    },
  ],
};

export const INPUT_COMMAND_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    {
      type: "object",
      properties: {
        running: { const: true, description: "Command is still running in the background." },
        process_id: { type: "string", description: "Background process session ID." },
        output: {
          type: "string",
          description: "Combined stdout/stderr collected during this poll window.",
        },
        truncated: {
          type: "boolean",
          description: "True when collected output exceeded the per-call output budget.",
        },
        killed: {
          type: "boolean",
          description: "True when terminated via kill: true.",
        },
      },
      required: ["running", "process_id", "output", "truncated"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        running: { const: false, description: "Command has exited." },
        process_id: { type: "string", description: "Background process session ID." },
        output: {
          type: "string",
          description: "Combined stdout/stderr collected before exit.",
        },
        truncated: {
          type: "boolean",
          description: "True when collected output exceeded the per-call output budget.",
        },
        exit_code: {
          anyOf: [{ type: "number" }, { type: "null" }],
          description: "Process exit code, or null if terminated by a signal.",
        },
        signal: {
          anyOf: [{ type: "string" }, { type: "null" }],
          description: "Termination signal name, or null if exited normally.",
        },
        killed: {
          type: "boolean",
          description: "True when terminated via kill: true.",
        },
      },
      required: ["running", "process_id", "output", "truncated", "exit_code", "signal"],
      additionalProperties: false,
    },
  ],
};

export const RUN_SUBAGENT_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    {
      type: "object",
      properties: {
        running: { const: true, description: "Subagent is still running in the background." },
        subagent_id: {
          type: "string",
          description: "Handle for follow-up polling or steering via input_subagent.",
        },
        session_id: { type: "string", description: "Full Session ID of the child subagent." },
        summary: {
          type: "string",
          description: "Assistant text produced by the subagent so far.",
        },
        pending_approvals: {
          type: "number",
          description: "Number of pending tool approval requests queued on the child session.",
        },
        detached: {
          type: "boolean",
          description: "True when launched in background or detached mid-window.",
        },
      },
      required: ["running", "subagent_id", "session_id", "summary", "pending_approvals"],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        running: { const: false, description: "Subagent round has finished." },
        subagent_id: {
          type: "string",
          description: "Handle for follow-up tasks on the idle subagent session.",
        },
        session_id: { type: "string", description: "Full Session ID of the child subagent." },
        status: {
          enum: ["completed", "failed", "aborted", "fatal"],
          description: "Terminal status of the subagent round.",
        },
        summary: {
          type: "string",
          description: "Final assistant reply text produced by the subagent.",
        },
        error: {
          type: "string",
          description: "Terminal error or cutoff note when the subagent did not complete cleanly.",
        },
      },
      required: ["running", "status", "summary"],
      additionalProperties: false,
    },
  ],
};

export const INPUT_SUBAGENT_OUTPUT_SCHEMA: Record<string, unknown> = {
  oneOf: [
    {
      type: "object",
      properties: {
        action: {
          enum: ["steered", "started", "aborted", "polled"],
          description: "Action performed on the subagent session.",
        },
        running: { const: true, description: "Subagent is still running." },
        subagent_id: { type: "string", description: "Subagent handle." },
        session_id: { type: "string", description: "Full Session ID of the child subagent." },
        summary: {
          type: "string",
          description: "Latest complete assistant reply from the subagent.",
        },
        pending_approvals: {
          type: "number",
          description: "Number of pending tool approval requests queued on the child session.",
        },
      },
      required: [
        "action",
        "running",
        "subagent_id",
        "session_id",
        "summary",
        "pending_approvals",
      ],
      additionalProperties: false,
    },
    {
      type: "object",
      properties: {
        action: {
          enum: ["steered", "started", "aborted", "polled"],
          description: "Action performed on the subagent session.",
        },
        running: { const: false, description: "Subagent round has settled and is now idle." },
        subagent_id: { type: "string", description: "Subagent handle." },
        session_id: { type: "string", description: "Full Session ID of the child subagent." },
        status: {
          enum: ["completed", "failed", "aborted", "fatal"],
          description: "Terminal status of the subagent round.",
        },
        summary: {
          type: "string",
          description: "Latest complete assistant reply from the subagent.",
        },
        error: {
          type: "string",
          description: "Terminal error or cutoff note when the subagent did not complete cleanly.",
        },
      },
      required: ["action", "running", "subagent_id", "session_id", "status", "summary"],
      additionalProperties: false,
    },
  ],
};

export interface BuiltinCodemodeMetadata {
  readonly outputSchema: Record<string, unknown>;
  readonly sequential: boolean;
}

export const BUILTIN_CODEMODE_METADATA: Readonly<Record<string, BuiltinCodemodeMetadata>> = {
  read_file: { outputSchema: READ_FILE_OUTPUT_SCHEMA, sequential: false },
  edit_file: { outputSchema: EDIT_FILE_OUTPUT_SCHEMA, sequential: true },
  write_file: { outputSchema: WRITE_FILE_OUTPUT_SCHEMA, sequential: true },
  exec_command: { outputSchema: EXEC_COMMAND_OUTPUT_SCHEMA, sequential: true },
  input_command: { outputSchema: INPUT_COMMAND_OUTPUT_SCHEMA, sequential: false },
  run_subagent: { outputSchema: RUN_SUBAGENT_OUTPUT_SCHEMA, sequential: false },
  input_subagent: { outputSchema: INPUT_SUBAGENT_OUTPUT_SCHEMA, sequential: false },
};

/**
 * Enriches a `ToolDefinitionConfig` with its built-in CodeMode metadata (`outputSchema` and
 * `sequential`) when not already specified on the config object.
 */
export function withBuiltinCodemodeMetadata(
  definition: ToolDefinitionConfig,
): ToolDefinitionConfig {
  const meta = BUILTIN_CODEMODE_METADATA[definition.name];
  if (!meta) return definition;
  return {
    ...definition,
    ...(definition.outputSchema === undefined ? { outputSchema: meta.outputSchema } : {}),
    ...(definition.sequential === undefined ? { sequential: meta.sequential } : {}),
  };
}

// ---------------------------------------------------------------------------
// Catalog Filtering & Discovery Surface
// ---------------------------------------------------------------------------

export interface CodemodeToolCatalogSummary {
  readonly name: string;
  readonly description: string;
  readonly namespace: string;
}

export interface CodemodeToolDescription extends CodemodeToolCatalogSummary {
  readonly guidance?: string;
  readonly declaration: string;
  readonly truncated: boolean;
}

export interface CodemodeCatalogEntry extends CodemodeToolContractEntry {
  readonly name: string;
  readonly namespace: string;
  readonly description: string;
  readonly permission?: ToolPermission;
  readonly sequential: boolean;
  readonly config: ToolDefinitionConfig;
}

export interface BuildCodemodeCatalogOptions {
  /** Names of tools explicitly disabled in the current context. */
  disabledTools?: ReadonlySet<string> | readonly string[];
  /** True when the session is already at the maximum subagent nesting depth (`run_subagent` / `input_subagent` are removed). */
  atMaxSubagentDepth?: boolean;
  /** Current subagent nesting depth (alternative to `atMaxSubagentDepth`). */
  subagentDepth?: number;
  /** Maximum subagent nesting depth (defaults to 1 when `subagentDepth` is provided). */
  maxSubagentDepth?: number;
  /** Options forwarded to the `.d.ts` contract compiler. */
  dtsOptions?: CompileCodemodeDtsOptions;
}

export interface CodemodeToolCatalog {
  /** All tools in the CodeMode catalog, sorted deterministically by tool name code-point order. */
  readonly entries: readonly CodemodeCatalogEntry[];
  /** Fast O(1) lookup by tool name. */
  readonly byName: ReadonlyMap<string, CodemodeCatalogEntry>;
  /** Frozen `ALL_TOOLS` array exposed inside the CodeMode sandbox. */
  readonly ALL_TOOLS: readonly CodemodeToolCatalogSummary[];
  /** Alias for `ALL_TOOLS`. */
  readonly allTools: readonly CodemodeToolCatalogSummary[];
  /** Deterministically compiled `.d.ts` contract for the `codemode` tool prompt. */
  readonly compiledDts: CompiledCodemodeDts;
  /** Searches the catalog by query string. */
  searchTools(query: string, limit?: number): readonly CodemodeToolCatalogSummary[];
  /** Returns the full `.d.ts` declaration and guidance for `name`, or throws with Levenshtein Top-3 suggestions. */
  describeTool(name: string): CodemodeToolDescription;
  /** Suggests up to `maxSuggestions` (default 3) closest tool names by Levenshtein distance. */
  suggestSimilarTools(unknownName: string, maxSuggestions?: number): string[];
}

/**
 * Checks whether a `ToolDefinitionConfig` is eligible for inclusion in the CodeMode tool catalog.
 */
export function isToolEligibleForCodemodeCatalog(
  tool: ToolDefinitionConfig,
  options?: BuildCodemodeCatalogOptions,
): boolean {
  if (!tool || typeof tool.name !== "string" || tool.name.length === 0) return false;
  if (tool.name === CODEMODE_TOOL_NAME) return false;
  if (tool.codemodeExcluded === true) return false;
  if (tool.codemodeVisibility === "direct-only") return false;
  if ((tool as { enabled?: boolean }).enabled === false) return false;

  if (options?.disabledTools) {
    const disabled =
      options.disabledTools instanceof Set
        ? options.disabledTools
        : new Set(options.disabledTools);
    if (disabled.has(tool.name)) return false;
  }

  const maxDepth = options?.maxSubagentDepth ?? 1;
  const atMaxDepth =
    options?.atMaxSubagentDepth === true ||
    (typeof options?.subagentDepth === "number" && options.subagentDepth >= maxDepth);
  if (atMaxDepth && SUBAGENT_TOOL_NAMES.has(tool.name)) {
    return false;
  }

  return true;
}

/**
 * Checks whether a `ToolDefinitionConfig` should be exposed in direct `Environment.listTools()`
 * (excludes `codemodeVisibility === "codemode-only"`).
 */
export function isToolVisibleInDirectList(tool: ToolDefinitionConfig): boolean {
  return tool.codemodeVisibility !== "codemode-only";
}

/**
 * Builds and freezes an immutable `CodemodeToolCatalog` from the Session's tool definitions.
 */
export function buildCodemodeToolCatalog(
  tools: readonly ToolDefinitionConfig[],
  options?: BuildCodemodeCatalogOptions,
): CodemodeToolCatalog {
  const seen = new Set<string>();
  const rawEntries: CodemodeCatalogEntry[] = [];

  for (const rawTool of tools) {
    if (!isToolEligibleForCodemodeCatalog(rawTool, options)) continue;
    if (seen.has(rawTool.name)) continue;
    seen.add(rawTool.name);

    const enriched = withBuiltinCodemodeMetadata(rawTool);
    const namespace = resolveToolNamespace({
      name: enriched.name,
      ...(typeof (enriched as { namespace?: string }).namespace === "string"
        ? { namespace: (enriched as { namespace?: string }).namespace }
        : {}),
    });

    const entry: CodemodeCatalogEntry = Object.freeze({
      name: enriched.name,
      namespace,
      description: enriched.description ?? "",
      ...(enriched.guidance !== undefined ? { guidance: enriched.guidance } : {}),
      ...(enriched.parameters !== undefined ? { parameters: enriched.parameters } : {}),
      ...(enriched.outputSchema !== undefined ? { outputSchema: enriched.outputSchema } : {}),
      ...(enriched.permission !== undefined ? { permission: enriched.permission } : {}),
      sequential: enriched.sequential === true,
      config: enriched,
    });
    rawEntries.push(entry);
  }

  rawEntries.sort((a, b) => compareCodePoint(a.name, b.name));
  const entries = Object.freeze(rawEntries);
  const byName = new Map<string, CodemodeCatalogEntry>(entries.map((e) => [e.name, e]));

  const allTools: readonly CodemodeToolCatalogSummary[] = Object.freeze(
    entries.map((e) =>
      Object.freeze({
        name: e.name,
        description: e.description,
        namespace: e.namespace,
      }),
    ),
  );

  const compiledDts = compileCodemodeDts(entries, options?.dtsOptions);
  const describeCache = new Map<string, CodemodeToolDescription>();

  const catalog: CodemodeToolCatalog = {
    entries,
    byName,
    ALL_TOOLS: allTools,
    allTools,
    compiledDts,
    searchTools(query: string, limit = 20): readonly CodemodeToolCatalogSummary[] {
      return searchCodemodeCatalog(catalog, query, limit);
    },
    describeTool(name: string): CodemodeToolDescription {
      const cached = describeCache.get(name);
      if (cached) return cached;
      const desc = describeCodemodeTool(catalog, name);
      describeCache.set(name, desc);
      return desc;
    },
    suggestSimilarTools(unknownName: string, maxSuggestions = 3): string[] {
      return suggestSimilarToolNames(
        entries.map((e) => e.name),
        unknownName,
        maxSuggestions,
      );
    },
  };

  return Object.freeze(catalog);
}

/**
 * Deterministically searches the CodeMode catalog by keyword across `name`, `namespace`,
 * `description`, and `guidance`. Ties are broken by `name` in ASCII / UTF-16 code-point order.
 */
export function searchCodemodeCatalog(
  catalog: Pick<CodemodeToolCatalog, "entries" | "ALL_TOOLS">,
  query: string,
  limit = 20,
): readonly CodemodeToolCatalogSummary[] {
  const maxItems =
    typeof limit === "number" && Number.isFinite(limit) && limit > 0
      ? Math.floor(limit)
      : 20;
  const trimmed = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (trimmed.length === 0) {
    return Object.freeze(catalog.ALL_TOOLS.slice(0, maxItems));
  }

  const tokens = trimmed.split(/\s+/).filter((t) => t.length > 0);
  const scored: Array<{ summary: CodemodeToolCatalogSummary; score: number }> = [];

  for (const entry of catalog.entries) {
    const nameLower = entry.name.toLowerCase();
    const nsLower = entry.namespace.toLowerCase();
    const descLower = entry.description.toLowerCase();
    const guidanceLower = (entry.guidance ?? "").toLowerCase();

    let score = 0;
    if (nameLower === trimmed) score += 200;
    else if (nameLower.startsWith(trimmed)) score += 100;
    else if (nameLower.includes(trimmed)) score += 60;

    for (const token of tokens) {
      if (nameLower === token) score += 80;
      else if (nameLower.startsWith(token)) score += 40;
      else if (nameLower.includes(token)) score += 25;

      if (nsLower === token || nsLower === `mcp:${token}`) score += 20;
      else if (nsLower.includes(token)) score += 10;

      if (descLower.includes(token)) score += 8;
      if (guidanceLower.includes(token)) score += 5;
    }

    if (score > 0) {
      scored.push({
        summary: Object.freeze({
          name: entry.name,
          description: entry.description,
          namespace: entry.namespace,
        }),
        score,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return compareCodePoint(a.summary.name, b.summary.name);
  });

  return Object.freeze(scored.slice(0, maxItems).map((item) => item.summary));
}

/**
 * Returns the full TypeScript declaration and usage guidance for `name` (capped at 64,000 chars
 * with `truncated: true`), including tools that were omitted from the inline `.d.ts` prompt.
 * Throws a descriptive error with Levenshtein Top-3 suggestions when `name` is not in the catalog.
 */
export function describeCodemodeTool(
  catalog: Pick<CodemodeToolCatalog, "byName" | "entries">,
  name: string,
  options?: { maxDescribeChars?: number },
): CodemodeToolDescription {
  const entry = catalog.byName.get(name);
  if (!entry) {
    throw new Error(
      formatUnknownToolError(
        catalog.entries.map((e) => e.name),
        name,
      ),
    );
  }

  const compiled = compileToolDeclaration(entry, {
    mode: "describe",
    indent: "",
    maxDescribeChars: options?.maxDescribeChars ?? MAX_DESCRIBE_DECLARATION_CHARS,
  });

  return Object.freeze({
    name: entry.name,
    namespace: entry.namespace,
    description: entry.description,
    ...(entry.guidance !== undefined ? { guidance: entry.guidance } : {}),
    declaration: compiled.declaration,
    truncated: compiled.truncated,
  });
}

// ---------------------------------------------------------------------------
// Levenshtein Distance & Unknown Tool Diagnostics
// ---------------------------------------------------------------------------

/** Computes standard Levenshtein edit distance between two strings. */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);

  for (let j = 0; j <= b.length; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(
        prev[j]! + 1,
        curr[j - 1]! + 1,
        prev[j - 1]! + cost,
      );
    }
    for (let j = 0; j <= b.length; j += 1) {
      prev[j] = curr[j]!;
    }
  }

  return prev[b.length]!;
}

/**
 * Suggests up to `maxSuggestions` (default 3) closest tool names from `candidatesOrCatalog`
 * using Levenshtein edit distance, with ties broken by ASCII / UTF-16 code-point order.
 */
export function suggestSimilarToolNames(
  candidatesOrCatalog:
    | readonly string[]
    | { readonly entries: ReadonlyArray<{ readonly name: string }> },
  unknownName: string,
  maxSuggestions = 3,
): string[] {
  const candidateNames = Array.isArray(candidatesOrCatalog)
    ? (candidatesOrCatalog as readonly string[])
    : (
        candidatesOrCatalog as {
          readonly entries: ReadonlyArray<{ readonly name: string }>;
        }
      ).entries.map((e) => e.name);
  if (candidateNames.length === 0 || maxSuggestions <= 0) return [];
  const target = String(unknownName).toLowerCase();

  const scored = candidateNames.map((name) => {
    const lower = name.toLowerCase();
    const rawDist = levenshteinDistance(target, lower);
    // Reward shared substring or prefix so `read` strongly matches `read_file`
    const substringBonus =
      lower.includes(target) || target.includes(lower) ? -2 : 0;
    return {
      name,
      score: rawDist + substringBonus,
      rawDist,
    };
  });

  scored.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (a.rawDist !== b.rawDist) return a.rawDist - b.rawDist;
    return compareCodePoint(a.name, b.name);
  });

  return scored.slice(0, maxSuggestions).map((s) => s.name);
}

/**
 * Formats the diagnostic message thrown when a script accesses an unknown `tools.<name>` property
 * or queries `describeTool` for an unknown tool. Includes Levenshtein Top-3 suggestions and
 * discovery hints (`ALL_TOOLS`, `searchTools`, `describeTool`).
 */
export function formatUnknownToolError(
  candidatesOrCatalog:
    | readonly string[]
    | { readonly entries: ReadonlyArray<{ readonly name: string }> },
  unknownName: string,
): string {
  const suggestions = suggestSimilarToolNames(candidatesOrCatalog, unknownName, 3);
  const suggestionPart =
    suggestions.length > 0
      ? ` Did you mean: ${suggestions.map((s) => `"${s}"`).join(", ")}?`
      : "";
  return (
    `Unknown tool "${unknownName}".${suggestionPart} ` +
    `Use ALL_TOOLS, searchTools(query), or describeTool(name) to inspect available tools.`
  );
}
