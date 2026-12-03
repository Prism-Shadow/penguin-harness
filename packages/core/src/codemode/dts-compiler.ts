/**
 * Deterministic JSON Schema -> TypeScript `.d.ts` contract compiler for CodeMode (PRFC-0044 §3.4, §5.2).
 *
 * Guarantees byte-for-byte deterministic output for a given tool catalog and exposure mode:
 * - Object properties, namespaces, and tie-breaking are sorted strictly by ASCII / UTF-16
 *   code point order (`a < b ? -1 : a > b ? 1 : 0`; `localeCompare` is never used).
 * - Fixed LF (`\n`) line endings and 2-space indentation.
 * - Bounded local `$ref` expansion (at most 32 local `#/` expansions per declaration; cycle or
 *   budget exhaustion collapses to `unknown`) and bounded recursion depth (24).
 * - Single inline input declaration capped at 16,000 chars (degrades to `unknown`);
 *   `describeTool` declaration capped at 64,000 chars (`truncated: true`).
 * - Inline prompt selection capped at 3,000 estimated tokens (`approximateTokens`) via
 *   namespace round-robin (cheapest declaration first, ties broken by tool name code-point order).
 */
import { approximateTokens } from "../llm/context-limits.js";

/** Maximum character length of a single inline tool input declaration before degrading to `unknown`. */
export const MAX_INLINE_INPUT_DECLARATION_CHARS = 16_000;

/** Maximum character length of a full tool declaration returned by `describeTool`. */
export const MAX_DESCRIBE_DECLARATION_CHARS = 64_000;

/** Maximum number of local `#/` `$ref` expansions allowed within a single declaration. */
export const MAX_REF_EXPANSIONS = 32;
export const MAX_LOCAL_REF_EXPANSIONS = MAX_REF_EXPANSIONS;

/** Maximum schema recursion depth before degrading to `unknown`. */
export const MAX_SCHEMA_DEPTH = 24;

/** Maximum estimated token budget for inline tool declarations in the `codemode` tool prompt. */
export const MAX_INLINE_PROMPT_TOKENS = 3_000;

/** Marker emitted when some (but not all) tools in a namespace are omitted from the inline `.d.ts`. */
export const PARTIAL_NAMESPACE_OMISSION_COMMENT =
  "// (some tools not listed — use searchTools / describeTool)";
export const PARTIAL_NAMESPACE_OMITTED_COMMENT = PARTIAL_NAMESPACE_OMISSION_COMMENT;

/** Marker emitted when all tools in a namespace are omitted from the inline `.d.ts`. */
export const FULL_NAMESPACE_OMISSION_COMMENT =
  "// (tools not listed — use searchTools / describeTool)";
export const FULL_NAMESPACE_OMITTED_COMMENT = FULL_NAMESPACE_OMISSION_COMMENT;

const IDENTIFIER_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * Deterministic ASCII / UTF-16 code-unit comparator.
 * Never uses `localeCompare` so output is identical across locales and platforms.
 */
export function compareCodePoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Normalizes any CRLF / CR line endings to LF (`\n`). */
function normalizeLf(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * Escapes text for safe inclusion inside a JSDoc `/** ... *\/` comment block.
 * Neutralizes closing `*\//` sequences into `*\/` and normalizes line endings to LF.
 */
export function escapeJsDoc(text: string): string {
  return normalizeLf(text).replace(/\*\//g, "*\\/");
}

/**
 * Formats one or more paragraphs into an indented JSDoc comment block (`/** ... *\/`).
 */
export function formatJsDocBlock(paragraphs: readonly string[], indent = ""): string {
  const cleaned = paragraphs
    .map((p) => escapeJsDoc(p.trim()))
    .filter((p) => p.length > 0);
  if (cleaned.length === 0) return "";
  const lines: string[] = [];
  for (let i = 0; i < cleaned.length; i += 1) {
    if (i > 0) lines.push("");
    for (const line of cleaned[i]!.split("\n")) {
      lines.push(line);
    }
  }
  if (lines.length === 1) {
    return `${indent}/** ${lines[0]} */`;
  }
  return [
    `${indent}/**`,
    ...lines.map((line) => (line.length > 0 ? `${indent} * ${line}` : `${indent} *`)),
    `${indent} */`,
  ].join("\n");
}

/**
 * Formats a property description as single-line `//` comments, splitting on every newline
 * so embedded line breaks can never escape the comment into TypeScript code.
 */
export function formatPropertyComments(description: string, indent = ""): string[] {
  const normalized = normalizeLf(description.trim());
  if (normalized.length === 0) return [];
  return normalized.split("\n").map((line) => {
    const trimmed = line.trimEnd();
    return trimmed.length > 0 ? `${indent}// ${trimmed}` : `${indent}//`;
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function formatPropertyKey(key: string): string {
  return IDENTIFIER_PATTERN.test(key) ? key : JSON.stringify(key);
}

/** Renders a primitive JSON value as a TypeScript literal type, or `"unknown"` if not representable. */
function renderLiteralType(value: unknown): string {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return "unknown";
    return Object.is(value, -0) ? "-0" : String(value);
  }
  return "unknown";
}

/** Decodes a RFC 6901 JSON Pointer segment (`~1` -> `/`, `~0` -> `~`). */
function decodeJsonPointerSegment(segment: string): string {
  return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

/**
 * Resolves a local JSON Pointer (`#/...`) against `rootSchema`.
 * Returns `undefined` for non-local pointers, missing targets, or prototype pollution attempts.
 */
function resolveLocalRef(rootSchema: unknown, ref: string): unknown {
  if (!ref.startsWith("#/")) return undefined;
  const pathSegments = ref
    .slice(2)
    .split("/")
    .map(decodeJsonPointerSegment);
  let current: unknown = rootSchema;
  for (const segment of pathSegments) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return undefined;
      }
      current = current[index];
    } else if (isPlainObject(current)) {
      if (!Object.hasOwn(current, segment)) return undefined;
      current = current[segment];
    } else {
      return undefined;
    }
  }
  return current;
}

/** Checks if a type expression has a top-level `|` or `&` operator outside brackets/quotes. */
function hasTopLevelOperator(expr: string, op: "|" | "&"): boolean {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = 0; i < expr.length; i += 1) {
    const ch = expr[i]!;
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "(" || ch === "{" || ch === "[" || ch === "<") {
      depth += 1;
    } else if (ch === ")" || ch === "}" || ch === "]" || ch === ">") {
      depth = Math.max(0, depth - 1);
    } else if (depth === 0 && ch === op) {
      // Distinguish `=>` from `>`
      return true;
    }
  }
  return false;
}

export interface CompileSchemaOptions {
  /** Root schema document used for resolving local `#/` `$ref` pointers (defaults to `schema`). */
  rootSchema?: unknown;
  /** Maximum local `$ref` expansions allowed for this compile pass (defaults to 32). */
  maxRefExpansions?: number;
  /** Maximum recursion depth (defaults to 24). */
  maxDepth?: number;
  /** Base indentation for multi-line object types (defaults to `""`). */
  indent?: string;
  /** Whether to emit `//` comments for property descriptions (defaults to `true`). */
  includePropertyComments?: boolean;
}

interface CompileState {
  readonly rootSchema: unknown;
  readonly maxRefExpansions: number;
  readonly maxDepth: number;
  readonly includePropertyComments: boolean;
  refExpansions: number;
}

/**
 * Compiles a JSON Schema into a deterministic TypeScript type expression.
 */
export function compileJsonSchemaToTs(
  schema: unknown,
  options?: CompileSchemaOptions,
): string {
  const state: CompileState = {
    rootSchema: options?.rootSchema !== undefined ? options.rootSchema : schema,
    maxRefExpansions: options?.maxRefExpansions ?? MAX_REF_EXPANSIONS,
    maxDepth: options?.maxDepth ?? MAX_SCHEMA_DEPTH,
    includePropertyComments: options?.includePropertyComments ?? true,
    refExpansions: 0,
  };
  return compileSchemaNode(schema, state, new Set<string>(), 0, options?.indent ?? "");
}

function compileSchemaNode(
  schema: unknown,
  state: CompileState,
  activeRefs: ReadonlySet<string>,
  depth: number,
  indent: string,
): string {
  if (depth > state.maxDepth) return "unknown";
  if (!isPlainObject(schema)) return "unknown";

  // 1. Local `$ref` resolution with cycle detection and per-declaration expansion budget.
  if (typeof schema["$ref"] === "string") {
    const ref = schema["$ref"];
    if (!ref.startsWith("#/")) return "unknown";
    if (activeRefs.has(ref)) return "unknown";
    state.refExpansions += 1;
    if (state.refExpansions > state.maxRefExpansions) return "unknown";
    const target = resolveLocalRef(state.rootSchema, ref);
    if (!isPlainObject(target)) return "unknown";
    const nextRefs = new Set(activeRefs);
    nextRefs.add(ref);
    return compileSchemaNode(target, state, nextRefs, depth + 1, indent);
  }

  // 2. `const` -> literal
  if (Object.hasOwn(schema, "const")) {
    return applyNullable(renderLiteralType(schema["const"]), schema);
  }

  // 3. `enum` -> literal union (any unrepresentable member collapses to `unknown`)
  if (Object.hasOwn(schema, "enum")) {
    const rawEnum = schema["enum"];
    if (!Array.isArray(rawEnum) || rawEnum.length === 0) return "unknown";
    const literals: string[] = [];
    const seen = new Set<string>();
    for (const item of rawEnum) {
      const rendered = renderLiteralType(item);
      if (rendered === "unknown") return "unknown";
      if (!seen.has(rendered)) {
        seen.add(rendered);
        literals.push(rendered);
      }
    }
    return applyNullable(literals.join(" | "), schema);
  }

  // 4. `anyOf` / `oneOf` -> union (`|`); if any branch is `unknown`, collapse whole union to `unknown`.
  const unionBranches = Array.isArray(schema["anyOf"])
    ? (schema["anyOf"] as unknown[])
    : Array.isArray(schema["oneOf"])
      ? (schema["oneOf"] as unknown[])
      : null;
  if (unionBranches !== null) {
    if (unionBranches.length === 0) return "unknown";
    const compiled: string[] = [];
    const seen = new Set<string>();
    for (const branch of unionBranches) {
      const t = compileSchemaNode(branch, state, activeRefs, depth + 1, indent);
      if (t === "unknown") return "unknown";
      const wrapped = hasTopLevelOperator(t, "&") ? `(${t})` : t;
      if (!seen.has(wrapped)) {
        seen.add(wrapped);
        compiled.push(wrapped);
      }
    }
    return applyNullable(compiled.join(" | "), schema);
  }

  // 5. `allOf` -> intersection (`&`); drop `unknown` branches; if all are `unknown`, return `unknown`.
  if (Array.isArray(schema["allOf"])) {
    const allOfBranches = schema["allOf"] as unknown[];
    if (allOfBranches.length === 0) return "unknown";
    const kept: string[] = [];
    for (const branch of allOfBranches) {
      const t = compileSchemaNode(branch, state, activeRefs, depth + 1, indent);
      if (t !== "unknown") {
        kept.push(t);
      }
    }
    if (kept.length === 0) return "unknown";
    if (kept.length === 1) return applyNullable(kept[0]!, schema);
    const seen = new Set<string>();
    const formatted: string[] = [];
    for (const t of kept) {
      const wrapped = hasTopLevelOperator(t, "|") ? `(${t})` : t;
      if (!seen.has(wrapped)) {
        seen.add(wrapped);
        formatted.push(wrapped);
      }
    }
    return applyNullable(formatted.join(" & "), schema);
  }

  // 6. Multi-type array (`type: ["string", "null"]`)
  if (Array.isArray(schema["type"])) {
    const types = schema["type"] as unknown[];
    if (types.length === 0) return "unknown";
    const compiled: string[] = [];
    const seen = new Set<string>();
    for (const entry of types) {
      if (typeof entry !== "string") return "unknown";
      const singleSchema: Record<string, unknown> = { ...schema, type: entry };
      delete singleSchema["nullable"];
      const t = compileSchemaNode(singleSchema, state, activeRefs, depth + 1, indent);
      if (t === "unknown") return "unknown";
      if (!seen.has(t)) {
        seen.add(t);
        compiled.push(t);
      }
    }
    return applyNullable(compiled.join(" | "), schema);
  }

  // 7. Determine effective type from `type` or structural keywords.
  const rawType = typeof schema["type"] === "string" ? schema["type"] : undefined;
  const effectiveType =
    rawType ??
    (Array.isArray(schema["prefixItems"]) || schema["items"] !== undefined
      ? "array"
      : isPlainObject(schema["properties"]) || schema["additionalProperties"] !== undefined
        ? "object"
        : undefined);

  if (effectiveType === undefined) return "unknown";

  switch (effectiveType) {
    case "string":
      return applyNullable("string", schema);
    case "number":
    case "integer":
      return applyNullable("number", schema);
    case "boolean":
      return applyNullable("boolean", schema);
    case "null":
      return "null";
    case "array": {
      if (Array.isArray(schema["prefixItems"])) {
        const tupleItems = (schema["prefixItems"] as unknown[]).map((item) =>
          compileSchemaNode(item, state, activeRefs, depth + 1, indent),
        );
        if (isPlainObject(schema["items"])) {
          const restType = compileSchemaNode(schema["items"], state, activeRefs, depth + 1, indent);
          tupleItems.push(`...Array<${restType}>`);
        }
        return applyNullable(`[${tupleItems.join(", ")}]`, schema);
      }
      if (Array.isArray(schema["items"])) {
        const tupleItems = (schema["items"] as unknown[]).map((item) =>
          compileSchemaNode(item, state, activeRefs, depth + 1, indent),
        );
        return applyNullable(`[${tupleItems.join(", ")}]`, schema);
      }
      if (isPlainObject(schema["items"])) {
        const elemType = compileSchemaNode(schema["items"], state, activeRefs, depth + 1, indent);
        return applyNullable(`Array<${elemType}>`, schema);
      }
      return applyNullable("Array<unknown>", schema);
    }
    case "object": {
      const result = compileObjectSchema(schema, state, activeRefs, depth, indent);
      return applyNullable(result, schema);
    }
    default:
      return "unknown";
  }
}

function applyNullable(typeExpr: string, schema: Record<string, unknown>): string {
  if (typeExpr === "unknown") return "unknown";
  if (schema["nullable"] === true && typeExpr !== "null" && !typeExpr.endsWith(" | null")) {
    return `${typeExpr} | null`;
  }
  return typeExpr;
}

function compileObjectSchema(
  schema: Record<string, unknown>,
  state: CompileState,
  activeRefs: ReadonlySet<string>,
  depth: number,
  indent: string,
): string {
  const properties = isPlainObject(schema["properties"]) ? schema["properties"] : undefined;
  const propKeys = properties ? Object.keys(properties).sort(compareCodePoint) : [];
  const requiredList = Array.isArray(schema["required"])
    ? (schema["required"].filter((r): r is string => typeof r === "string") as string[])
    : [];
  const requiredSet = new Set(requiredList);

  const additional = schema["additionalProperties"];
  const innerIndent = `${indent}  `;
  let indexSignatureType: string | null = null;
  if (additional === true) {
    indexSignatureType = "unknown";
  } else if (isPlainObject(additional)) {
    indexSignatureType = compileSchemaNode(additional, state, activeRefs, depth + 1, innerIndent);
  }

  if (propKeys.length === 0 && indexSignatureType === null) {
    if (additional === false) {
      return "Record<string, never>";
    }
    return "Record<string, unknown>";
  }

  const lines: string[] = [];
  for (const key of propKeys) {
    const propSchema = properties![key];
    if (state.includePropertyComments && isPlainObject(propSchema)) {
      const desc =
        typeof propSchema["description"] === "string" ? propSchema["description"] : "";
      if (desc.trim().length > 0) {
        lines.push(...formatPropertyComments(desc, innerIndent));
      }
    }
    const optional = requiredSet.has(key) ? "" : "?";
    const formattedKey = formatPropertyKey(key);
    const propType = compileSchemaNode(propSchema, state, activeRefs, depth + 1, innerIndent);
    lines.push(`${innerIndent}${formattedKey}${optional}: ${propType};`);
  }

  if (indexSignatureType !== null) {
    lines.push(`${innerIndent}[key: string]: ${indexSignatureType};`);
  }

  return `{\n${lines.join("\n")}\n${indent}}`;
}

// ---------------------------------------------------------------------------
// Tool Declaration & Namespace Round-Robin Compiler
// ---------------------------------------------------------------------------

export interface CodemodeToolContractEntry {
  name: string;
  namespace?: string;
  description: string;
  guidance?: string;
  parameters?: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  sequential?: boolean;
}

export interface CompiledToolDeclaration {
  name: string;
  namespace: string;
  declaration: string;
  tokens: number;
  inputDegradedToUnknown: boolean;
  truncated: boolean;
}

/** Derives a canonical namespace for a tool when none is explicitly set. */
export function resolveToolNamespace(tool: { name: string; namespace?: string }): string {
  if (typeof tool.namespace === "string" && tool.namespace.trim().length > 0) {
    return tool.namespace.trim();
  }
  if (tool.name.startsWith("mcp__")) {
    const rest = tool.name.slice("mcp__".length);
    const sepIndex = rest.indexOf("__");
    const server = sepIndex > 0 ? rest.slice(0, sepIndex) : rest;
    return server.length > 0 ? `mcp:${server}` : "mcp";
  }
  return "builtin";
}

function hasRequiredParameters(parameters: Record<string, unknown> | undefined): boolean {
  if (!isPlainObject(parameters)) return false;
  if (!Array.isArray(parameters["required"])) return false;
  return parameters["required"].some((item) => typeof item === "string" && item.length > 0);
}

/**
 * Compiles a single tool's TypeScript declaration for either:
 * - `"inline"` mode (used inside `interface SessionTools`, with a 16,000-char cap on input declaration
 *   that degrades `args` to `unknown` when exceeded), or
 * - `"describe"` mode (used by `describeTool(name)`, with an independent 64,000-char cap and
 *   `truncated: true` marker when exceeded).
 */
export function compileToolDeclaration(
  tool: CodemodeToolContractEntry,
  modeOrOptions?:
    | "inline"
    | "describe"
    | {
        mode?: "inline" | "describe";
        indent?: string;
        maxInlineInputChars?: number;
        maxDescribeChars?: number;
        maxRefExpansions?: number;
        maxDepth?: number;
      },
): CompiledToolDeclaration {
  const options =
    typeof modeOrOptions === "string" ? { mode: modeOrOptions } : modeOrOptions;
  const mode = options?.mode ?? "inline";
  const indent = options?.indent ?? (mode === "inline" ? "  " : "");
  const maxInlineInputChars = options?.maxInlineInputChars ?? MAX_INLINE_INPUT_DECLARATION_CHARS;
  const maxDescribeChars = options?.maxDescribeChars ?? MAX_DESCRIBE_DECLARATION_CHARS;
  const maxRefExpansions = options?.maxRefExpansions ?? MAX_REF_EXPANSIONS;
  const maxDepth = options?.maxDepth ?? MAX_SCHEMA_DEPTH;
  const namespace = resolveToolNamespace(tool);

  const paragraphs: string[] = [];
  if (tool.description && tool.description.trim().length > 0) {
    paragraphs.push(tool.description.trim());
  }
  if (tool.guidance && tool.guidance.trim().length > 0) {
    paragraphs.push(`Guidance: ${tool.guidance.trim()}`);
  }
  const jsDoc = formatJsDocBlock(paragraphs, indent);

  const methodKey = formatPropertyKey(tool.name);
  const argsRequired = hasRequiredParameters(tool.parameters);
  const argsOptional = argsRequired ? "" : "?";

  let inputType =
    tool.parameters !== undefined
      ? compileJsonSchemaToTs(tool.parameters, {
          maxRefExpansions,
          maxDepth,
          indent,
          includePropertyComments: true,
        })
      : "Record<string, unknown>";

  const outputType =
    tool.outputSchema !== undefined
      ? compileJsonSchemaToTs(tool.outputSchema, {
          maxRefExpansions,
          maxDepth,
          indent,
          includePropertyComments: true,
        })
      : "unknown";

  let inputDegradedToUnknown = false;
  if (mode === "inline") {
    const candidateSignature = `${indent}${methodKey}(args${argsOptional}: ${inputType}): Promise<${outputType}>;`;
    if (inputType.length > maxInlineInputChars || candidateSignature.length > maxInlineInputChars) {
      inputType = "unknown";
      inputDegradedToUnknown = true;
    }
  }

  const signature = `${indent}${methodKey}(args${argsOptional}: ${inputType}): Promise<${outputType}>;`;
  let declaration = jsDoc.length > 0 ? `${jsDoc}\n${signature}` : signature;
  let truncated = false;

  if (mode === "describe" && declaration.length > maxDescribeChars) {
    truncated = true;
    const suffix = `\n${indent}// ... (declaration truncated)`;
    const budget = Math.max(0, maxDescribeChars - suffix.length);
    let sliced = declaration.slice(0, budget);
    const lastNewline = sliced.lastIndexOf("\n");
    if (lastNewline > 0) {
      sliced = sliced.slice(0, lastNewline);
    }
    declaration = `${sliced}${suffix}`;
  }

  return {
    name: tool.name,
    namespace,
    declaration,
    tokens: Math.max(1, approximateTokens(declaration)),
    inputDegradedToUnknown,
    truncated,
  };
}

export interface CodemodeGlobalEntry {
  description?: string;
  schema?: Record<string, unknown>;
}

export interface CompileCodemodeDtsOptions {
  /** Maximum estimated token budget for inline tool declarations (defaults to 3,000). */
  maxInlineTokens?: number;
  /** Alias for `maxInlineTokens` (defaults to 3,000). */
  maxPromptTokens?: number;
  /** Maximum characters for a single inline input declaration before degrading to `unknown` (defaults to 16,000). */
  maxInlineInputChars?: number;
  /** Maximum local `$ref` expansions per declaration (defaults to 32). */
  maxRefExpansions?: number;
  /** Maximum schema recursion depth (defaults to 24). */
  maxDepth?: number;
  /** Optional custom global bindings exposed to the script alongside standard CodeMode globals. */
  globals?: Readonly<Record<string, CodemodeGlobalEntry>>;
}

export interface NamespaceSelectionSummary {
  namespace: string;
  totalTools: number;
  selectedTools: readonly CompiledToolDeclaration[];
  omittedCount: number;
  status: "all" | "partial" | "none";
}

export interface CompiledCodemodeDts {
  /** Complete deterministic `.d.ts` ambient contract block. */
  dts: string;
  /** Estimated token count of the selected inline tool declarations. */
  selectedToolTokens: number;
  /** Alias for `selectedToolTokens`. */
  estimatedTokens: number;
  /** Estimated token count of the entire `.d.ts` contract block. */
  totalTokens: number;
  /** Per-namespace selection breakdown in deterministic namespace order. */
  namespaces: readonly NamespaceSelectionSummary[];
  /** Names of all tools selected for inline inclusion. */
  selectedToolNames: readonly string[];
  /** Alias for `selectedToolNames`. */
  includedToolNames: readonly string[];
  /** Names of all tools omitted due to the inline token budget. */
  omittedToolNames: readonly string[];
}

/** Compares namespaces with `"builtin"` ordered first, then ASCII / UTF-16 code point order. */
function compareNamespaceOrder(a: string, b: string): number {
  if (a === b) return 0;
  if (a === "builtin") return -1;
  if (b === "builtin") return 1;
  return compareCodePoint(a, b);
}

/**
 * Selects inline tool declarations across namespaces via deterministic round-robin:
 * - Namespaces are visited with `"builtin"` first, then in ASCII / UTF-16 code point order.
 * - Within each namespace, candidate declarations are ordered by ascending token cost,
 *   with ties broken by `tool.name` in ASCII / UTF-16 code point order.
 * - In each round, a namespace selects its next cheapest declaration if it fits the
 *   remaining token budget. If it does not fit, ONLY that namespace exits the round-robin
 *   while other namespaces with cheaper declarations continue.
 */
export function selectInlineToolsByNamespace(
  tools: readonly CodemodeToolContractEntry[],
  options?: CompileCodemodeDtsOptions,
): {
  namespaces: NamespaceSelectionSummary[];
  selectedToolTokens: number;
  selectedToolNames: string[];
  omittedToolNames: string[];
} {
  const maxInlineTokens =
    options?.maxInlineTokens ?? options?.maxPromptTokens ?? MAX_INLINE_PROMPT_TOKENS;
  const maxInlineInputChars = options?.maxInlineInputChars ?? MAX_INLINE_INPUT_DECLARATION_CHARS;
  const maxRefExpansions = options?.maxRefExpansions ?? MAX_REF_EXPANSIONS;
  const maxDepth = options?.maxDepth ?? MAX_SCHEMA_DEPTH;

  // Group compiled declarations by namespace
  const byNamespace = new Map<string, CompiledToolDeclaration[]>();
  for (const tool of tools) {
    const compiled = compileToolDeclaration(tool, {
      mode: "inline",
      indent: "  ",
      maxInlineInputChars,
      maxRefExpansions,
      maxDepth,
    });
    let list = byNamespace.get(compiled.namespace);
    if (!list) {
      list = [];
      byNamespace.set(compiled.namespace, list);
    }
    list.push(compiled);
  }

  const namespaceOrder = Array.from(byNamespace.keys()).sort(compareNamespaceOrder);
  // Sort each namespace's queue by ascending token cost, tie-breaking by tool name code-point order
  const queues = new Map<string, CompiledToolDeclaration[]>();
  const cursors = new Map<string, number>();
  const selectedByNamespace = new Map<string, CompiledToolDeclaration[]>();

  for (const ns of namespaceOrder) {
    const items = byNamespace.get(ns)!.slice();
    items.sort((a, b) => {
      if (a.tokens !== b.tokens) return a.tokens - b.tokens;
      return compareCodePoint(a.name, b.name);
    });
    queues.set(ns, items);
    cursors.set(ns, 0);
    selectedByNamespace.set(ns, []);
  }

  const activeNamespaces = new Set<string>(namespaceOrder);
  let usedTokens = 0;

  while (activeNamespaces.size > 0) {
    let progressed = false;
    for (const ns of namespaceOrder) {
      if (!activeNamespaces.has(ns)) continue;
      const queue = queues.get(ns)!;
      const cursor = cursors.get(ns)!;
      if (cursor >= queue.length) {
        activeNamespaces.delete(ns);
        continue;
      }
      const nextDecl = queue[cursor]!;
      if (usedTokens + nextDecl.tokens <= maxInlineTokens) {
        selectedByNamespace.get(ns)!.push(nextDecl);
        usedTokens += nextDecl.tokens;
        const nextCursor = cursor + 1;
        cursors.set(ns, nextCursor);
        if (nextCursor >= queue.length) {
          activeNamespaces.delete(ns);
        }
        progressed = true;
      } else {
        // Only this namespace exits the round-robin; other namespaces continue!
        activeNamespaces.delete(ns);
      }
    }
    if (!progressed) break;
  }

  const namespaces: NamespaceSelectionSummary[] = [];
  const selectedToolNames: string[] = [];
  const omittedToolNames: string[] = [];

  for (const ns of namespaceOrder) {
    const totalQueue = queues.get(ns)!;
    const chosen = selectedByNamespace
      .get(ns)!
      .slice()
      .sort((a, b) => compareCodePoint(a.name, b.name));
    const chosenSet = new Set(chosen.map((c) => c.name));
    for (const item of chosen) {
      selectedToolNames.push(item.name);
    }
    const omitted = totalQueue
      .filter((item) => !chosenSet.has(item.name))
      .sort((a, b) => compareCodePoint(a.name, b.name));
    for (const item of omitted) {
      omittedToolNames.push(item.name);
    }
    const status: NamespaceSelectionSummary["status"] =
      chosen.length === totalQueue.length
        ? "all"
        : chosen.length === 0
          ? "none"
          : "partial";
    namespaces.push({
      namespace: ns,
      totalTools: totalQueue.length,
      selectedTools: chosen,
      omittedCount: totalQueue.length - chosen.length,
      status,
    });
  }

  return {
    namespaces,
    selectedToolTokens: usedTokens,
    selectedToolNames,
    omittedToolNames,
  };
}

/**
 * Compiles the complete ambient TypeScript `.d.ts` contract for the CodeMode environment.
 */
export function compileCodemodeDts(
  tools: readonly CodemodeToolContractEntry[],
  options?: CompileCodemodeDtsOptions,
): CompiledCodemodeDts {
  const selection = selectInlineToolsByNamespace(tools, options);
  const maxRefExpansions = options?.maxRefExpansions ?? MAX_REF_EXPANSIONS;
  const maxDepth = options?.maxDepth ?? MAX_SCHEMA_DEPTH;

  const lines: string[] = [
    "type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };",
    "",
    "interface ToolCatalogEntry {",
    "  readonly name: string;",
    "  readonly description: string;",
    "  readonly namespace: string;",
    "}",
    "",
    "interface ToolDescription extends ToolCatalogEntry {",
    "  readonly guidance?: string;",
    "  readonly declaration: string;",
    "  readonly truncated: boolean;",
    "}",
    "",
    "/** Read-only JSON input object passed to this CodeMode execution (defaults to `{}`). */",
    "declare const input: Readonly<Record<string, JsonValue>>;",
    "/** Frozen list of all tools available in this session's CodeMode catalog. */",
    "declare const ALL_TOOLS: ReadonlyArray<ToolCatalogEntry>;",
    "/** Searches the session tool catalog by keyword across name, namespace, description, and guidance. */",
    "declare function searchTools(query: string, limit?: number): ReadonlyArray<ToolCatalogEntry>;",
    "/** Returns the full TypeScript declaration and usage guidance for a tool by its exact name. */",
    "declare function describeTool(name: string): ToolDescription;",
  ];

  // Optional custom globals with escaped JSDoc
  if (options?.globals) {
    const globalNames = Object.keys(options.globals).sort(compareCodePoint);
    for (const globalName of globalNames) {
      const entry = options.globals[globalName]!;
      lines.push("");
      if (entry.description && entry.description.trim().length > 0) {
        lines.push(formatJsDocBlock([entry.description.trim()], ""));
      }
      const globalType =
        entry.schema !== undefined
          ? compileJsonSchemaToTs(entry.schema, {
              maxRefExpansions,
              maxDepth,
              indent: "",
              includePropertyComments: true,
            })
          : "unknown";
      if (IDENTIFIER_PATTERN.test(globalName)) {
        lines.push(`declare const ${globalName}: ${globalType};`);
      }
    }
  }

  lines.push("");
  lines.push("interface SessionTools {");

  for (let i = 0; i < selection.namespaces.length; i += 1) {
    const nsSummary = selection.namespaces[i]!;
    if (i > 0) lines.push("");
    lines.push(`  // Namespace: ${nsSummary.namespace}`);
    if (nsSummary.status === "none") {
      lines.push(`  ${FULL_NAMESPACE_OMISSION_COMMENT}`);
      continue;
    }
    for (const decl of nsSummary.selectedTools) {
      lines.push(decl.declaration);
    }
    if (nsSummary.status === "partial") {
      lines.push(`  ${PARTIAL_NAMESPACE_OMISSION_COMMENT}`);
    }
  }

  lines.push("}");
  lines.push("");
  lines.push("/** Session tools indexed by exact tool name (`tools.read_file(...)` or `tools[\"mcp__...\"](...)`). */");
  lines.push("declare const tools: Readonly<SessionTools>;");

  const dts = lines.join("\n");
  return {
    dts,
    selectedToolTokens: selection.selectedToolTokens,
    estimatedTokens: selection.selectedToolTokens,
    totalTokens: approximateTokens(dts),
    namespaces: selection.namespaces,
    selectedToolNames: selection.selectedToolNames,
    includedToolNames: selection.selectedToolNames,
    omittedToolNames: selection.omittedToolNames,
  };
}
