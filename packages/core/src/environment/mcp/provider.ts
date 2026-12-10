/**
 * McpToolProvider — connects the configured MCP Servers and bridges their tools into
 * Environment as BuiltinTool instances.
 *
 * Naming: every MCP tool is exposed to the LLM as `mcp__<server>__<tool>`, which keeps the
 * flat tool namespace collision-free (builtin names never carry the prefix, and the server
 * name — validated to a safe alphabet — separates servers from each other).
 *
 * Lifecycle: connection and tool discovery are lazy and single-flight — `Environment.listTools()`
 * triggers a connect phase for every configured server that has no live connection; the
 * pending servers connect in parallel, each bounded by its `connectTimeoutMs`. A server that
 * fails to connect (or an invalid config entry) is reported as a stderr warning and skipped —
 * MCP problems never break Session creation, matching Environment's stance on unrecognized
 * builtin tool names. A server the Agent's vault cannot set up (a `${KEY}` it references is
 * missing) or that needs an OAuth sign-in is never contacted: every phase reports it as a
 * failed result carrying its reason, without a transport ever being built. Discovery is a
 * snapshot per connection: `tools/list_changed` notifications are ignored. When a compaction
 * opens the next model context, `reconfigure` keeps every connection whose resolved entry —
 * vault values included — is unchanged (no respawn, no re-discovery), closes the removed or
 * changed ones, and leaves the new or changed ones pending for the next phase.
 *
 * A server may repeat what it was sent when it fails — a refusal quoting the request line or
 * a header, a process printing its environment on stderr — so every error text reported for a
 * server (the warning, the connect result the Trace records, a failed call's message the model
 * reads) carries its vault values as their `${KEY}` references.
 *
 * Execution: a call is bridged to `client.callTool` with the Environment-merged abort
 * signal passed through. The SDK's own per-request timeout is pushed out of the way
 * (`MAX_SDK_TIMEOUT_MS`) so Environment stays the single timekeeper — its per-tool
 * `timeoutMs` (server entry override or Environment default) aborts the signal, which
 * cancels the in-flight request. Result content maps as: text blocks → output text; image
 * blocks → `images` data URLs; audio/binary-resource blocks → placeholder lines;
 * `structuredContent` is serialized only when no text block was present; `isError` →
 * `status: "fatal"`. Permission for the frontend's read-only mode comes from the
 * spec's `readOnlyHint` annotation (`true` → `"r"`, anything else → `"rw"` — hints are
 * untrusted, so the default is the restrictive direction), unless the entry sets an
 * explicit `permission`, which then applies to every tool of that server.
 * Docs: /docs/tools § "MCP servers".
 */
import {
  Client,
  SSEClientTransport,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { CallToolResult, FetchLike, Tool, Transport } from "@modelcontextprotocol/client";
import { StdioClientTransport, getDefaultEnvironment } from "@modelcontextprotocol/client/stdio";
import { partialToolCallOutput } from "@prismshadow/amsp/records";
import type { McpServerConnectResult, AmspRecord } from "@prismshadow/amsp/records";
import { VERSION, userAgent } from "../../index.js";
import type {
  ConfinedSpawn,
  JsonValue,
  MCPServerConfig,
  SpawnConfiner,
  ToolDefinition,
  ToolDefinitionConfig,
  ToolPermission,
} from "../../interfaces/index.js";
import type { BuiltinTool, ToolResult } from "../tools/types.js";
import {
  DEFAULT_MCP_IDLE_TIMEOUT_MS,
  mcpSkipMessage,
  resolveMCPServers,
  type MCPServerExposure,
  type ResolvedMCPServer,
  type SkippedMCPServer,
} from "./config.js";

/** Prefix marking a tool as MCP-provided; the full form is `mcp__<server>__<tool>`. */
export const MCP_TOOL_PREFIX = "mcp__";

/** Builds the LLM-visible name of an MCP tool. */
export function mcpToolName(serverName: string, toolName: string): string {
  return `${MCP_TOOL_PREFIX}${serverName}__${toolName}`;
}

/**
 * What LLM APIs accept as a tool name (the strictest common contract: `[a-zA-Z0-9_-]`,
 * ≤128 chars). MCP itself does not restrict tool names — `slack.postMessage`-style names
 * exist in the wild — and ONE unusable name in the schema list would 400 every request of
 * the Session, so tools that don't fit are skipped with a warning (never block, matching
 * the module's warn-and-skip stance).
 */
const LLM_TOOL_NAME_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

/**
 * Largest delay setTimeout can represent (~24.8 days): used as the SDK per-request timeout
 * so it never fires before Environment's own tool timeout, which is the single authority
 * (it aborts the shared signal; a larger value would overflow to an immediate fire).
 */
const MAX_SDK_TIMEOUT_MS = 2_147_483_647;

/** Rolling stderr tail kept per stdio server for connect-failure diagnostics (chars). */
const STDERR_TAIL_LIMIT = 2048;

/**
 * MCP handshake client info; informational only (shows up in server logs). A function,
 * not a const: the VERSION import is circular (index → agent → environment → here), so
 * the live binding must be read at connect time, after every module has evaluated —
 * a top-level read would hit the temporal dead zone.
 */
function clientInfo(): { name: string; version: string } {
  return { name: "penguin-harness", version: VERSION };
}

export interface McpToolProviderOptions {
  /** Session Workspace: the default working directory for stdio server processes. */
  workspaceDir?: string;
  /**
   * The Session's sandbox (see {@link EnvironmentConfig.confineSpawn}): a stdio server is a
   * process the harness starts for the Session, so its argv goes through the same confiner
   * a command's does, re-read at every start. A confiner that cannot enforce the policy
   * fails that server's connect — reported like any other connect failure — and the server
   * never starts unconfined. Absent, or a getter returning null = servers start unconfined.
   */
  confineSpawn?: () => SpawnConfiner | null;
  /** The Session's scratchpad, the confiner's scope beside the Workspace. */
  scratchpadDir?: string;
  /**
   * The Agent's vault, read for the `${KEY}` references of the entries (see config.ts); a
   * reference it cannot fill skips that server as "needs setup". Absent = an empty vault.
   */
  vault?: Readonly<Record<string, string>>;
  /** Warning sink; defaults to a `[penguin]`-prefixed stderr line. */
  warn?: (message: string) => void;
}

/** Metadata for one discovered MCP tool on a server (used by `penguin mcp` and CodeMode). */
export interface McpDiscoveredTool {
  server: string;
  tool: string;
  alias?: string;
  title?: string;
  description: string;
  permission: ToolPermission;
  inputSchema: Record<string, unknown>;
  outputSchema?: Record<string, unknown>;
  wrapper?: BuiltinTool;
}

/** Status entry returned by `penguin mcp servers`. */
export interface McpServerStatusEntry {
  server: string;
  exposure: MCPServerExposure;
  transport: ResolvedMCPServer["transport"]["kind"];
  status: "connected" | "pending" | "needs_setup" | "sign_in_required" | "unavailable";
  description?: string;
  tools?: number;
  resources?: number;
  error_code?: string;
  error_message?: string;
}

/** Search match entry returned by `penguin mcp search`. */
export interface McpToolSearchMatch {
  server: string;
  tool: string;
  alias?: string;
  permission: ToolPermission;
  description: string;
}

/** Resource entry returned by `penguin mcp resources`. */
export interface McpResourceEntry {
  server: string;
  uri?: string;
  uriTemplate?: string;
  name: string;
  description?: string;
  mimeType?: string;
  kind: "resource" | "template";
}

/** One connected server: its client and the executable wrappers built from the usable tools discovered on it (registered into the toolset in config order, see `rebuildRegistry`). */
interface McpConnection {
  server: ResolvedMCPServer;
  client: Client;
  wrappers: BuiltinTool[];
  discoveredTools: McpDiscoveredTool[];
  byRemoteToolName: Map<string, BuiltinTool>;
  hasResourcesCapability: boolean;
  inFlight: number;
  idleTimer?: ReturnType<typeof setTimeout>;
}

function describeError(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** A server's vault values, each with the key it fills, longest first: what its error texts are cleaned of. */
type VaultValues = ReadonlyArray<readonly [key: string, value: string]>;

/**
 * The shortest vault value an error text is cleaned of. A shorter one — a region such as `us`,
 * a flag, a port — is no secret, and replacing it would garble the text wherever those letters
 * occur ("stat${REGION}").
 */
const MIN_REDACTED_LENGTH = 6;

/**
 * `text` with every vault value the server was given — as written, percent-encoded as a URL
 * carries it, or escaped as JSON quotes it — replaced by its `${KEY}` reference. A server's
 * failure can repeat what it was sent (a refusal quoting the request line or a header, a
 * process printing its environment on stderr), and the text lands in the warning, the
 * connect result of the Trace and the tool result the model reads.
 */
function redactVaultValues(text: string, values: VaultValues): string {
  let out = text;
  for (const [key, value] of values) {
    if (value.length < MIN_REDACTED_LENGTH) continue;
    const forms = new Set([value, encodeURIComponent(value), JSON.stringify(value).slice(1, -1)]);
    for (const form of forms) out = out.split(form).join(`\${${key}}`);
  }
  return out;
}

/**
 * `err` as it may leave the provider: itself when its message holds none of the server's vault
 * values (an abort stays the very error that classifies it), otherwise a plain Error of the
 * same name with the cleaned message — and nothing else of the original, whose other fields (an
 * HTTP error's body, a cause) can hold the values too.
 */
function redactError(err: unknown, values: VaultValues): unknown {
  const message = describeError(err);
  const clean = redactVaultValues(message, values);
  if (clean === message) return err;
  const out = new Error(clean);
  if (err instanceof Error) out.name = err.name;
  return out;
}

/**
 * Wraps global fetch to add the configured headers to every request (stream GET and POSTs
 * alike), with PenguinHarness's User-Agent among them unless the entry configures its own.
 */
function fetchWithHeaders(headers: Record<string, string> | undefined): FetchLike {
  return (url, init) => {
    const merged = new Headers(init?.headers);
    for (const [key, value] of Object.entries(headers ?? {})) {
      if (!merged.has(key)) merged.set(key, value);
    }
    if (!merged.has("user-agent")) merged.set("user-agent", userAgent());
    return fetch(url, { ...init, headers: merged });
  };
}

/**
 * Flattens a CallToolResult into Environment's output shape: joined text plus data-URL
 * images. Defensive against loosely-shaped blocks — an unknown block type becomes a
 * placeholder line instead of an exception.
 */
export function renderCallToolResult(result: CallToolResult): { text: string; images: string[] } {
  const parts: string[] = [];
  const images: string[] = [];
  for (const block of result.content ?? []) {
    const b = block as Record<string, unknown>;
    switch (b["type"]) {
      case "text":
        if (typeof b["text"] === "string") parts.push(b["text"]);
        break;
      case "image":
        images.push(`data:${String(b["mimeType"])};base64,${String(b["data"])}`);
        break;
      case "audio":
        parts.push(`[audio content: ${String(b["mimeType"])}]`);
        break;
      case "resource_link":
        parts.push(
          `[resource: ${String(b["uri"])}]` +
            (typeof b["description"] === "string" ? ` ${b["description"]}` : ""),
        );
        break;
      case "resource": {
        const resource = b["resource"] as Record<string, unknown> | undefined;
        if (resource && typeof resource["text"] === "string") {
          parts.push(resource["text"]);
        } else {
          parts.push(`[resource: ${String(resource?.["uri"] ?? "unknown")} (binary)]`);
        }
        break;
      }
      default:
        parts.push(`[unsupported content type: ${String(b["type"])}]`);
    }
  }
  let text = parts.join("\n");
  // Servers with an outputSchema may return structured output only; serialize it rather
  // than handing the model an empty result (when text blocks exist they already carry the
  // serialized form per spec guidance, so this stays duplication-free).
  if (text === "" && result.structuredContent !== undefined) {
    text = JSON.stringify(result.structuredContent, null, 2);
  }
  return { text, images };
}

/** Maximum UTF-8 serialized byte size of an MCP structured result in CodeMode projection (2 MiB). */
export const MAX_MCP_STRUCTURED_RESULT_BYTES = 2 * 1024 * 1024;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function decodedBase64ByteLength(b64: string): number {
  try {
    return Buffer.from(b64, "base64").byteLength;
  } catch {
    return 0;
  }
}

/**
 * Sanitizes one MCP content block for the unified MCP call result contract (PRFC-0047),
 * stripping raw base64 / binary blobs while preserving structural metadata (`type`, `mimeType`,
 * `uri`, `text`, `annotations`, and decoded `byteLength`).
 */
function sanitizeMcpContentBlock(block: unknown, maxOutputLength?: number): JsonValue {
  if (!isPlainRecord(block)) {
    return { type: "unknown" };
  }
  const type = typeof block["type"] === "string" ? block["type"] : "unknown";
  const annotations = isPlainRecord(block["annotations"])
    ? (block["annotations"] as JsonValue)
    : undefined;
  const withAnnotations = (base: Record<string, JsonValue>): JsonValue =>
    annotations !== undefined ? { ...base, annotations } : base;

  switch (type) {
    case "text": {
      const rawText = typeof block["text"] === "string" ? block["text"] : "";
      const truncated =
        typeof maxOutputLength === "number" &&
        maxOutputLength > 0 &&
        rawText.length > maxOutputLength;
      const text = truncated ? rawText.slice(0, maxOutputLength) : rawText;
      return withAnnotations({
        type: "text",
        text,
        ...(truncated ? { truncated: true } : {}),
      });
    }
    case "image":
      return withAnnotations({
        type: "image",
        mimeType:
          typeof block["mimeType"] === "string" ? block["mimeType"] : "application/octet-stream",
        ...(typeof block["data"] === "string"
          ? { byteLength: decodedBase64ByteLength(block["data"]) }
          : {}),
      });
    case "audio":
      return withAnnotations({
        type: "audio",
        mimeType:
          typeof block["mimeType"] === "string" ? block["mimeType"] : "application/octet-stream",
        ...(typeof block["data"] === "string"
          ? { byteLength: decodedBase64ByteLength(block["data"]) }
          : {}),
      });
    case "resource_link":
      return withAnnotations({
        type: "resource_link",
        uri: String(block["uri"] ?? ""),
        ...(typeof block["name"] === "string" ? { name: block["name"] } : {}),
        ...(typeof block["description"] === "string" ? { description: block["description"] } : {}),
        ...(typeof block["mimeType"] === "string" ? { mimeType: block["mimeType"] } : {}),
      });
    case "resource": {
      const resource = isPlainRecord(block["resource"]) ? block["resource"] : {};
      const rawText = typeof resource["text"] === "string" ? resource["text"] : undefined;
      const truncated =
        rawText !== undefined &&
        typeof maxOutputLength === "number" &&
        maxOutputLength > 0 &&
        rawText.length > maxOutputLength;
      const text = rawText !== undefined && truncated ? rawText.slice(0, maxOutputLength) : rawText;
      return withAnnotations({
        type: "resource",
        resource: {
          uri: String(resource["uri"] ?? "unknown"),
          ...(typeof resource["mimeType"] === "string" ? { mimeType: resource["mimeType"] } : {}),
          ...(text !== undefined ? { text } : {}),
          ...(truncated ? { truncated: true } : {}),
          ...(typeof resource["blob"] === "string"
            ? { byteLength: decodedBase64ByteLength(resource["blob"]) }
            : {}),
        },
      });
    }
    default:
      return withAnnotations({ type });
  }
}

/**
 * Projects an MCP `CallToolResult` into the unified MCP call result contract shared by
 * `penguin mcp call --json` and CodeMode (PRFC-0047 § "One MCP call result contract" & PRFC-0044):
 * 1. `isError === true` rejects with `mcp_tool_error` (while still carrying the projected result).
 * 2. When `structuredContent` is present, it is the primary value.
 * 3. Otherwise `content[]` is preserved block-for-block as an array of sanitized blocks (never joining text blocks into a single string), with binary bytes stripped and replaced by `byteLength`.
 * 4. Applies optional `maxOutputLength` (UTF-16 code units) per text block and rejects serialized payloads exceeding 2 MiB with `result_too_large`.
 */
export function projectMcpCallToolResult(
  resultOrToolName: CallToolResult | string,
  toolNameOrResult?: string | CallToolResult,
  options?: { maxOutputLength?: number },
):
  | { ok: true; status: "completed"; structured: JsonValue }
  | {
      ok: false;
      status: "fatal";
      error: { code: "mcp_tool_error" | "result_too_large"; message: string };
      structured?: JsonValue;
    } {
  const result =
    typeof resultOrToolName === "string" ? (toolNameOrResult as CallToolResult) : resultOrToolName;
  const toolName =
    typeof resultOrToolName === "string"
      ? resultOrToolName
      : typeof toolNameOrResult === "string"
        ? toolNameOrResult
        : "mcp_tool";

  let structured: JsonValue;
  if (result.structuredContent !== undefined) {
    structured = result.structuredContent as JsonValue;
  } else {
    const blocks = Array.isArray(result.content) ? result.content : [];
    structured = blocks.map((b) => sanitizeMcpContentBlock(b, options?.maxOutputLength));
  }

  const serialized = JSON.stringify(structured);
  const byteLength = Buffer.byteLength(serialized ?? "null", "utf8");
  if (byteLength > MAX_MCP_STRUCTURED_RESULT_BYTES) {
    return {
      ok: false,
      status: "fatal",
      error: {
        code: "result_too_large",
        message: `MCP tool "${toolName}" structured result (${byteLength} bytes) exceeds the 2 MiB limit (${MAX_MCP_STRUCTURED_RESULT_BYTES} bytes).`,
      },
    };
  }

  if (result.isError === true) {
    const rendered = renderCallToolResult(result);
    const message =
      rendered.text !== "" ? rendered.text : "[tool reported an error with no message]";
    return {
      ok: false,
      status: "fatal",
      error: { code: "mcp_tool_error", message },
      structured,
    };
  }

  return { ok: true, status: "completed", structured };
}

function tokenizeForMcpSearch(input: string): string[] {
  const expanded = input.replace(/([a-z0-9])([A-Z])/g, "$1 $2");
  return expanded
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 0);
}

/**
 * Deterministic lexical search scorer shared by `penguin mcp search` and CodeMode's `searchTools`:
 * exact server/tool/alias match > prefix match > substring match > BM25-like token overlap,
 * breaking ties by server configuration order and then tool discovery order.
 */
export function scoreMcpToolCandidate(
  query: string,
  candidate: {
    server: string;
    tool: string;
    alias?: string;
    title?: string;
    description: string;
  },
): number {
  const trimmed = query.trim().toLowerCase();
  if (trimmed === "") return 1;

  const serverLower = candidate.server.toLowerCase();
  const toolLower = candidate.tool.toLowerCase();
  const aliasLower = (candidate.alias ?? `${candidate.server}__${candidate.tool}`).toLowerCase();
  const descLower = `${candidate.title ?? ""} ${candidate.description}`.toLowerCase();

  let tierScore = 0;
  if (toolLower === trimmed || aliasLower === trimmed || serverLower === trimmed) {
    tierScore = 10_000;
  } else if (
    toolLower.startsWith(trimmed) ||
    aliasLower.startsWith(trimmed) ||
    serverLower.startsWith(trimmed)
  ) {
    tierScore = 5_000;
  } else if (
    toolLower.includes(trimmed) ||
    aliasLower.includes(trimmed) ||
    serverLower.includes(trimmed)
  ) {
    tierScore = 2_000;
  } else if (descLower.includes(trimmed)) {
    tierScore = 500;
  }

  const queryTokens = tokenizeForMcpSearch(trimmed);
  if (queryTokens.length === 0) return tierScore;

  const idTokens = new Set([
    ...tokenizeForMcpSearch(candidate.server),
    ...tokenizeForMcpSearch(candidate.tool),
  ]);
  const allTokens = new Set([
    ...idTokens,
    ...tokenizeForMcpSearch(candidate.title ?? ""),
    ...tokenizeForMcpSearch(candidate.description),
  ]);

  let tokenScore = 0;
  for (const qt of queryTokens) {
    if (idTokens.has(qt)) {
      tokenScore += 100;
    } else if (allTokens.has(qt)) {
      tokenScore += 30;
    } else {
      for (const tok of idTokens) {
        if (tok.startsWith(qt) || tok.includes(qt)) {
          tokenScore += 40;
          break;
        }
      }
      for (const tok of allTokens) {
        if (tok.startsWith(qt)) {
          tokenScore += 10;
          break;
        }
      }
    }
  }

  return tierScore + tokenScore;
}

function redactJsonValue(value: JsonValue, values: VaultValues): JsonValue {
  if (values.length === 0) return value;
  if (typeof value === "string") return redactVaultValues(value, values);
  if (Array.isArray(value)) return value.map((item) => redactJsonValue(item, values));
  if (value !== null && typeof value === "object") {
    const out: Record<string, JsonValue> = {};
    for (const [k, v] of Object.entries(value)) {
      Object.defineProperty(out, k, {
        value: redactJsonValue(v as JsonValue, values),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
    return out;
  }
  return value;
}

const ON_DEMAND_DISCOVERY_CONCURRENCY = 4;
const ON_DEMAND_DISCOVERY_CEILING_MS = 30_000;
const MAX_DISCOVERED_ITEMS_PER_SERVER = 1_000;

export class McpToolProvider {
  /** The servers of the current model context to connect (config order, vault references filled in); replaced by `reconfigure`. */
  private servers: ResolvedMCPServer[] = [];
  /** The valid servers of the current model context that cannot connect yet (needs setup, sign-in): reported at every phase, never contacted. */
  private skipped: SkippedMCPServer[] = [];
  /** Every configured server's name, connectable or skipped, in config order: the order the phase results follow. */
  private order: string[] = [];
  private configWarnings: string[] = [];
  private warningsEmitted = false;
  /** The vault the current server list was resolved against: where a server's values are looked up to keep them out of its error texts. */
  private vault: Readonly<Record<string, string>> = {};
  private readonly workspaceDir: string | undefined;
  private readonly confineSpawn: (() => SpawnConfiner | null) | undefined;
  private readonly scratchpadDir: string | undefined;
  private readonly warn: (message: string) => void;
  /** Single-flight connect+discovery of the `"direct"` servers still pending; resolved results live in the fields below. */
  private ensurePromise: Promise<void> | null = null;
  /** Single-flight per-server connect promises for `"on-demand"` servers. */
  private readonly inFlightOnDemand = new Map<
    string,
    {
      promise: Promise<McpConnection>;
      abort: AbortController;
      waiters: number;
    }
  >();
  /** Cached discovery metadata per server (survives idle shutdown of `"on-demand"` servers within the shard). */
  private readonly discoveredByServer = new Map<
    string,
    {
      server: ResolvedMCPServer;
      wrappers: BuiltinTool[];
      discoveredTools: McpDiscoveredTool[];
      byRemoteToolName: Map<string, BuiltinTool>;
      hasResourcesCapability: boolean;
    }
  >();
  /** Last known error for an `"on-demand"` server that failed its most recent connect attempt. */
  private readonly onDemandErrors = new Map<string, { code: string; message: string }>();
  /** Shard-reserved flat aliases (`mcp__<server>__<tool>`) → `{ server, tool }`. */
  private readonly reservedAliases = new Map<string, { server: string; tool: string }>();
  /** Attempt token + abort handle of the in-flight connect; cancelConnect() invalidates the token so a cancelled attempt registers nothing. */
  private attempt = 0;
  private configGeneration = 0;
  private connectAbort: AbortController | null = null;
  /** Live connections, kept across `reconfigure` while their entry is unchanged, and closed by close(). */
  private connections: McpConnection[] = [];
  /** Full tool name (`mcp__server__tool`) → executable wrapper (includes `"direct"` and discovered `"on-demand"` tools). */
  private readonly byName = new Map<string, BuiltinTool>();
  /** Direct-only tool names (`mcp__server__tool`) exposed in `UniConfig.tools` and `tool_list_ready`. */
  private readonly directByName = new Map<string, BuiltinTool>();
  /** LLM-facing definitions in stable server-config order (`"direct"` servers only). */
  private defs: ToolDefinition[] = [];
  /** Per-server outcomes of the latest `"direct"` connect phase (config order) — feeds the mcp_connect_end event. */
  private results: McpServerConnectResult[] = [];
  private closed = false;

  constructor(entries: MCPServerConfig[], options?: McpToolProviderOptions) {
    this.configure(entries, options?.vault ?? {});
    this.workspaceDir = options?.workspaceDir;
    this.confineSpawn = options?.confineSpawn;
    this.scratchpadDir = options?.scratchpadDir;
    this.warn = options?.warn ?? ((message) => process.stderr.write(`[penguin] ${message}\n`));
  }

  private emitConfigWarningsOnce(): void {
    if (this.warningsEmitted) return;
    this.warningsEmitted = true;
    for (const warning of this.configWarnings) this.warn(warning);
  }

  /** Connects the pending `"direct"` servers (once per phase) and returns the LLM-facing definitions of every discovered `"direct"` MCP tool. */
  async listTools(): Promise<ToolDefinition[]> {
    await this.ensure();
    return this.defs;
  }

  /** Connects the pending `"direct"` servers (once per phase) and returns the full local `ToolDefinitionConfig` of every discovered `"direct"` and already-discovered `"on-demand"` MCP tool (never force-connecting cold `"on-demand"` servers). */
  async listToolConfigs(): Promise<ToolDefinitionConfig[]> {
    await this.ensure();
    return this.listToolDefinitions();
  }

  /** Returns the full local `ToolDefinitionConfig` of currently discovered MCP tools (`"direct"` only by default, or including discovered `"on-demand"` tools when `includeOnDemand: true`; synchronous snapshot, never connects). */
  listToolDefinitions(options?: { includeOnDemand?: boolean }): ToolDefinitionConfig[] {
    const source = options?.includeOnDemand ? this.byName : this.directByName;
    return Array.from(source.values()).map((w) => w.definition);
  }

  /** Returns the local `ToolDefinitionConfig` of a discovered MCP tool by name (undefined before discovery or for unknown names). */
  getToolConfig(name: string): ToolDefinitionConfig | undefined {
    return this.byName.get(name)?.definition;
  }

  /** Whether any `"on-demand"` servers are configured in this Session. */
  hasOnDemandServers(): boolean {
    return (
      this.servers.some((s) => s.exposure === "on-demand") ||
      this.skipped.some((s) => s.exposure === "on-demand")
    );
  }

  /** Whether any MCP servers (`"direct"` or `"on-demand"`) are configured in this Session. */
  hasAnyServers(): boolean {
    return this.servers.length > 0 || this.skipped.length > 0;
  }

  /**
   * Configured `"direct"` servers without a live connection — never connected yet, failed on their
   * last phase, changed by `reconfigure`, or skipped (needs setup, sign-in): the ones the next
   * listTools() will contact or report. `"on-demand"` servers are never listed here (PRFC-0047).
   */
  pendingServerNames(): string[] {
    const connected = new Set(this.connections.map((c) => c.server.name));
    const directNames = new Set([
      ...this.servers.filter((s) => s.exposure === "direct").map((s) => s.name),
      ...this.skipped.filter((s) => s.exposure === "direct").map((s) => s.name),
    ]);
    return this.order.filter((name) => directNames.has(name) && !connected.has(name));
  }

  /** Per-server outcomes of the latest `"direct"` connect phase; empty before it completed, and after a phase that had nothing to connect. */
  connectResults(): McpServerConnectResult[] {
    return this.results;
  }

  /**
   * Replaces the server list for a new model context, keeping what it can: a server whose
   * resolved config is unchanged keeps its live connection and discovered tools — no
   * respawn, no re-discovery — a removed or changed server is closed, and a new or changed
   * one connects lazily on the next listTools() (for `"direct"`) or on demand (for `"on-demand"`).
   */
  reconfigure(entries: MCPServerConfig[], vault: Readonly<Record<string, string>> = {}): void {
    this.configGeneration += 1;
    this.configure(entries, vault);
    const wanted = new Map(this.servers.map((s) => [s.name, JSON.stringify(s)]));
    const kept: McpConnection[] = [];
    for (const conn of this.connections) {
      if (wanted.get(conn.server.name) === JSON.stringify(conn.server)) {
        kept.push(conn);
      } else {
        this.clearIdleTimer(conn);
        void conn.client.close().catch(() => {});
      }
    }
    for (const [name, cached] of this.discoveredByServer.entries()) {
      if (wanted.get(name) !== JSON.stringify(cached.server)) {
        this.discoveredByServer.delete(name);
      }
    }
    this.connections = kept;
    for (const inFlight of this.inFlightOnDemand.values()) {
      inFlight.abort.abort();
    }
    this.inFlightOnDemand.clear();
    this.reservedAliases.clear();
    this.onDemandErrors.clear();
    this.ensurePromise = null;
    this.results = [];
    this.rebuildRegistry();
  }

  /** Resolves a server list against the vault into the connectable servers, the skipped ones and the config warnings, keeping config order across both. */
  private configure(entries: MCPServerConfig[], vault: Readonly<Record<string, string>>): void {
    const resolved = resolveMCPServers(entries, vault);
    this.vault = vault;
    this.servers = resolved.servers;
    this.skipped = resolved.skipped;
    this.configWarnings = resolved.warnings;
    this.warningsEmitted = false;
    const rank = new Map<string, number>();
    entries.forEach((entry, index) => {
      if (typeof entry?.name === "string" && !rank.has(entry.name)) rank.set(entry.name, index);
    });
    this.order = [...this.servers.map((s) => s.name), ...this.skipped.map((s) => s.name)].sort(
      (a, b) => rank.get(a)! - rank.get(b)!,
    );
  }

  /** The vault values `server` was given, longest first (see redactVaultValues). */
  private vaultValuesOf(server: ResolvedMCPServer): VaultValues {
    return (server.vaultKeys ?? [])
      .filter((key) => Object.hasOwn(this.vault, key))
      .map((key) => [key, this.vault[key]!] as const)
      .sort((a, b) => b[1].length - a[1].length);
  }

  /**
   * Resolves an executable wrapper by full tool name (`mcp__<server>__<tool>`).
   * - `surface === "direct"` (default): connects `"direct"` servers only; rejects `"on-demand"` tools without connecting them.
   * - `surface === "codemode"` or `"cli"`: also resolves `"on-demand"` tools, connecting the owning `"on-demand"` server on demand if needed.
   */
  async resolveTool(
    name: string,
    options?: { surface?: "direct" | "codemode" | "cli"; signal?: AbortSignal },
  ): Promise<BuiltinTool | undefined> {
    if (!name.startsWith(MCP_TOOL_PREFIX)) return undefined;
    const surface = options?.surface ?? "direct";
    await this.ensure();
    if (surface === "direct") {
      return this.directByName.get(name);
    }
    const existing = this.byName.get(name);
    if (existing) return existing;

    // Check if the alias belongs to a configured `"on-demand"` server that has not been discovered yet.
    for (const server of this.servers) {
      if (server.exposure !== "on-demand") continue;
      const prefix = `${MCP_TOOL_PREFIX}${server.name}__`;
      if (name.startsWith(prefix)) {
        await this.ensureServerConnected(server, options?.signal).catch(() => null);
        break;
      }
    }
    return this.byName.get(name);
  }

  /** Resolves an MCP tool by explicit `(server, tool)` tuple (used by `penguin mcp call <server> <tool>`). */
  async resolveServerTool(
    serverName: string,
    toolName: string,
    signal?: AbortSignal,
  ): Promise<
    | { ok: true; tool: BuiltinTool; discovered: McpDiscoveredTool }
    | { ok: false; code: string; message: string }
  > {
    this.emitConfigWarningsOnce();
    const skipped = this.skipped.find((s) => s.name === serverName);
    if (skipped) {
      const code =
        skipped.skip.reason === "needs_setup" ? "mcp_needs_setup" : "mcp_sign_in_required";
      return {
        ok: false,
        code,
        message: `MCP server "${serverName}" ${mcpSkipMessage(skipped.skip)}.`,
      };
    }
    const server = this.servers.find((s) => s.name === serverName);
    if (!server) {
      return {
        ok: false,
        code: "mcp_unknown_server",
        message: `Unknown MCP server "${serverName}".`,
      };
    }
    try {
      const conn = await this.ensureServerConnected(server, signal);
      const wrapper = conn.byRemoteToolName.get(toolName);
      const discovered = conn.discoveredTools.find((d) => d.tool === toolName);
      if (!wrapper || !discovered) {
        const suggestions = conn.discoveredTools
          .map((d) => d.tool)
          .filter(
            (t) =>
              t.toLowerCase().includes(toolName.toLowerCase()) ||
              toolName.toLowerCase().includes(t.toLowerCase()),
          )
          .slice(0, 5);
        const hint = suggestions.length > 0 ? ` Did you mean: ${suggestions.join(", ")}?` : "";
        return {
          ok: false,
          code: "mcp_unknown_tool",
          message: `Unknown tool "${toolName}" on MCP server "${serverName}".${hint}`,
        };
      }
      return { ok: true, tool: wrapper, discovered };
    } catch (err) {
      const detail = redactVaultValues(describeError(err), this.vaultValuesOf(server));
      return {
        ok: false,
        code: "connect_failed",
        message: `MCP server "${serverName}" unavailable: ${detail}`,
      };
    }
  }

  /** Warms pending `"on-demand"` servers with bounded concurrency (4) and wall-clock ceiling (30s) before a CodeMode run or unscoped search. */
  async warmOnDemandServers(
    signal?: AbortSignal,
    targetServer?: string,
  ): Promise<{ warnings: string[] }> {
    this.emitConfigWarningsOnce();
    await this.ensure();
    const warnings: string[] = [];
    const candidates = this.servers.filter((s) => {
      if (targetServer !== undefined) return s.name === targetServer;
      return s.exposure === "on-demand" && !this.discoveredByServer.has(s.name);
    });
    if (candidates.length === 0) return { warnings };

    const timeoutSignal = AbortSignal.timeout(ON_DEMAND_DISCOVERY_CEILING_MS);
    const combinedSignal = signal ? AbortSignal.any([signal, timeoutSignal]) : timeoutSignal;

    let cursor = 0;
    const workerCount = Math.min(ON_DEMAND_DISCOVERY_CONCURRENCY, candidates.length);
    await Promise.all(
      Array.from({ length: workerCount }, async () => {
        while (cursor < candidates.length && !combinedSignal.aborted) {
          const server = candidates[cursor++]!;
          try {
            await this.ensureServerConnected(server, combinedSignal);
          } catch (err) {
            const detail = redactVaultValues(describeError(err), this.vaultValuesOf(server));
            warnings.push(`MCP server "${server.name}" unavailable: ${detail}`);
          }
        }
      }),
    );
    return { warnings };
  }

  /** Lists configured MCP servers and their status in config order (`penguin mcp servers`). */
  async listServerStatuses(opts?: {
    connect?: boolean;
    signal?: AbortSignal;
  }): Promise<McpServerStatusEntry[]> {
    this.emitConfigWarningsOnce();
    if (opts?.connect) {
      await this.ensure();
      await this.warmOnDemandServers(opts.signal);
    }
    const byLive = new Map(this.connections.map((c) => [c.server.name, c]));
    const byServer = new Map(this.servers.map((s) => [s.name, s]));
    const bySkipped = new Map(this.skipped.map((s) => [s.name, s]));
    const byDirectResult = new Map(this.results.map((r) => [r.server, r]));

    return this.order.map((name): McpServerStatusEntry => {
      const skipped = bySkipped.get(name);
      if (skipped) {
        const message = mcpSkipMessage(skipped.skip);
        return {
          server: name,
          exposure: skipped.exposure,
          transport: skipped.transport,
          status: skipped.skip.reason === "needs_setup" ? "needs_setup" : "sign_in_required",
          ...(skipped.description !== undefined ? { description: skipped.description } : {}),
          error_code:
            skipped.skip.reason === "needs_setup" ? "mcp_needs_setup" : "mcp_sign_in_required",
          error_message: message,
        };
      }
      const server = byServer.get(name)!;
      const live = byLive.get(name);
      const cached = this.discoveredByServer.get(name);
      if (live || cached) {
        const toolsCount = (live ?? cached)!.discoveredTools.length;
        return {
          server: name,
          exposure: server.exposure,
          transport: server.transport.kind,
          status: "connected",
          ...(server.description !== undefined ? { description: server.description } : {}),
          tools: toolsCount,
        };
      }
      const directResult = byDirectResult.get(name);
      if (directResult && directResult.status === "fatal") {
        return {
          server: name,
          exposure: server.exposure,
          transport: server.transport.kind,
          status: "unavailable",
          ...(server.description !== undefined ? { description: server.description } : {}),
          ...(directResult.error_code ? { error_code: directResult.error_code } : {}),
          ...(directResult.error_message ? { error_message: directResult.error_message } : {}),
        };
      }
      const onDemandErr = this.onDemandErrors.get(name);
      if (onDemandErr) {
        return {
          server: name,
          exposure: server.exposure,
          transport: server.transport.kind,
          status: "unavailable",
          ...(server.description !== undefined ? { description: server.description } : {}),
          error_code: onDemandErr.code,
          error_message: onDemandErr.message,
        };
      }
      return {
        server: name,
        exposure: server.exposure,
        transport: server.transport.kind,
        status: "pending",
        ...(server.description !== undefined ? { description: server.description } : {}),
      };
    });
  }

  /** Searches discovered tools across one or all configured MCP servers (`penguin mcp search`). */
  async searchTools(
    query: string,
    opts?: { server?: string; limit?: number; signal?: AbortSignal },
  ): Promise<
    | { ok: true; matches: McpToolSearchMatch[]; warnings: string[] }
    | { ok: false; code: string; message: string }
  > {
    this.emitConfigWarningsOnce();
    const limit = Math.min(100, Math.max(1, opts?.limit ?? 20));
    const warnings: string[] = [];

    if (opts?.server !== undefined) {
      const targetName = opts.server;
      const skipped = this.skipped.find((s) => s.name === targetName);
      if (skipped) {
        return {
          ok: false,
          code: skipped.skip.reason === "needs_setup" ? "mcp_needs_setup" : "mcp_sign_in_required",
          message: `MCP server "${targetName}" ${mcpSkipMessage(skipped.skip)}.`,
        };
      }
      const server = this.servers.find((s) => s.name === targetName);
      if (!server) {
        return {
          ok: false,
          code: "mcp_unknown_server",
          message: `Unknown MCP server "${targetName}".`,
        };
      }
      try {
        await this.ensureServerConnected(server, opts.signal);
      } catch (err) {
        const detail = redactVaultValues(describeError(err), this.vaultValuesOf(server));
        return {
          ok: false,
          code: "connect_failed",
          message: `MCP server "${targetName}" unavailable: ${detail}`,
        };
      }
    } else {
      const warmed = await this.warmOnDemandServers(opts?.signal);
      warnings.push(...warmed.warnings);
    }

    const scored: Array<{
      score: number;
      serverOrder: number;
      toolOrder: number;
      match: McpToolSearchMatch;
    }> = [];

    for (let sIdx = 0; sIdx < this.servers.length; sIdx++) {
      const srv = this.servers[sIdx]!;
      if (opts?.server !== undefined && srv.name !== opts.server) continue;
      const discovered = this.discoveredByServer.get(srv.name)?.discoveredTools ?? [];
      for (let tIdx = 0; tIdx < discovered.length; tIdx++) {
        const d = discovered[tIdx]!;
        const score = scoreMcpToolCandidate(query, d);
        if (score <= 0) continue;
        scored.push({
          score,
          serverOrder: sIdx,
          toolOrder: tIdx,
          match: {
            server: d.server,
            tool: d.tool,
            ...(d.alias ? { alias: d.alias } : {}),
            permission: d.permission,
            description: d.description,
          },
        });
      }
    }

    scored.sort(
      (a, b) => b.score - a.score || a.serverOrder - b.serverOrder || a.toolOrder - b.toolOrder,
    );

    return {
      ok: true,
      matches: scored.slice(0, limit).map((s) => s.match),
      warnings,
    };
  }

  /** Inspects the full schema of one MCP tool (`penguin mcp schema <server> <tool>`). */
  async getToolSchema(
    serverName: string,
    toolName: string,
    signal?: AbortSignal,
  ): Promise<
    | {
        ok: true;
        schema: {
          server: string;
          tool: string;
          alias?: string;
          permission: ToolPermission;
          description: string;
          inputSchema: Record<string, unknown>;
          outputSchema?: Record<string, unknown>;
        };
      }
    | { ok: false; code: string; message: string }
  > {
    const resolved = await this.resolveServerTool(serverName, toolName, signal);
    if (!resolved.ok) return resolved;
    const d = resolved.discovered;
    return {
      ok: true,
      schema: {
        server: d.server,
        tool: d.tool,
        ...(d.alias ? { alias: d.alias } : {}),
        permission: d.permission,
        description: d.description,
        inputSchema: d.inputSchema,
        ...(d.outputSchema !== undefined ? { outputSchema: d.outputSchema } : {}),
      },
    };
  }

  /** Lists MCP resources and URI templates across one or all servers (`penguin mcp resources`). */
  async listResources(opts?: {
    server?: string;
    signal?: AbortSignal;
  }): Promise<
    | { ok: true; resources: McpResourceEntry[]; warnings: string[] }
    | { ok: false; code: string; message: string }
  > {
    this.emitConfigWarningsOnce();
    const warnings: string[] = [];
    const targetServers: ResolvedMCPServer[] = [];

    if (opts?.server !== undefined) {
      const targetName = opts.server;
      const skipped = this.skipped.find((s) => s.name === targetName);
      if (skipped) {
        return {
          ok: false,
          code: skipped.skip.reason === "needs_setup" ? "mcp_needs_setup" : "mcp_sign_in_required",
          message: `MCP server "${targetName}" ${mcpSkipMessage(skipped.skip)}.`,
        };
      }
      const server = this.servers.find((s) => s.name === targetName);
      if (!server) {
        return {
          ok: false,
          code: "mcp_unknown_server",
          message: `Unknown MCP server "${targetName}".`,
        };
      }
      targetServers.push(server);
    } else {
      targetServers.push(...this.servers);
    }

    const resources: McpResourceEntry[] = [];
    for (const server of targetServers) {
      let conn: McpConnection;
      try {
        conn = await this.ensureServerConnected(server, opts?.signal);
      } catch (err) {
        const detail = redactVaultValues(describeError(err), this.vaultValuesOf(server));
        if (opts?.server !== undefined) {
          return {
            ok: false,
            code: "connect_failed",
            message: `MCP server "${server.name}" unavailable: ${detail}`,
          };
        }
        warnings.push(`MCP server "${server.name}" unavailable: ${detail}`);
        continue;
      }
      if (!conn.hasResourcesCapability) continue;
      const values = this.vaultValuesOf(server);
      this.beginInFlight(conn);
      try {
        let listed: { resources?: Array<Record<string, unknown>> };
        try {
          listed = await conn.client.listResources(undefined, {
            timeout: server.timeoutMs ?? server.connectTimeoutMs,
            ...(opts?.signal ? { signal: opts.signal } : {}),
          });
        } catch (err) {
          const detail = redactVaultValues(describeError(err), values);
          if (opts?.server !== undefined) {
            return {
              ok: false,
              code: "mcp_resource_error",
              message: `MCP server "${server.name}" failed to list resources: ${detail}`,
            };
          }
          warnings.push(`MCP server "${server.name}" failed to list resources: ${detail}`);
          continue;
        }
        const serverItems: McpResourceEntry[] = [];
        for (const r of listed.resources ?? []) {
          serverItems.push({
            server: server.name,
            uri: redactVaultValues(String(r.uri ?? ""), values),
            name: redactVaultValues(String(r.name ?? r.uri ?? ""), values),
            ...(typeof r.description === "string"
              ? { description: redactVaultValues(r.description, values) }
              : {}),
            ...(typeof r.mimeType === "string" ? { mimeType: r.mimeType } : {}),
            kind: "resource",
          });
        }
        const templates = await conn.client
          .listResourceTemplates(undefined, {
            timeout: server.timeoutMs ?? server.connectTimeoutMs,
            ...(opts?.signal ? { signal: opts.signal } : {}),
          })
          .catch(() => ({ resourceTemplates: [] }));
        for (const t of templates.resourceTemplates ?? []) {
          serverItems.push({
            server: server.name,
            uriTemplate: redactVaultValues(String(t.uriTemplate ?? ""), values),
            name: redactVaultValues(String(t.name ?? t.uriTemplate ?? ""), values),
            ...(typeof t.description === "string"
              ? { description: redactVaultValues(t.description, values) }
              : {}),
            ...(typeof t.mimeType === "string" ? { mimeType: t.mimeType } : {}),
            kind: "template",
          });
        }
        if (conn.discoveredTools.length + serverItems.length > MAX_DISCOVERED_ITEMS_PER_SERVER) {
          const msg = `MCP server "${server.name}" exceeded the ${MAX_DISCOVERED_ITEMS_PER_SERVER}-item discovery cap.`;
          if (opts?.server !== undefined) {
            return { ok: false, code: "mcp_discovery_cap_exceeded", message: msg };
          }
          warnings.push(msg);
          continue;
        }
        resources.push(...serverItems);
      } finally {
        this.endInFlight(conn);
      }
    }

    return { ok: true, resources, warnings };
  }

  /** Reads an MCP resource by URI from a configured server (`penguin mcp read-resource <server> <uri>`). */
  async readResource(
    serverName: string,
    uri: string,
    signal?: AbortSignal,
  ): Promise<
    | {
        ok: true;
        text: string;
        contents: JsonValue[];
        permission: ToolPermission;
      }
    | { ok: false; code: string; message: string }
  > {
    this.emitConfigWarningsOnce();
    const skipped = this.skipped.find((s) => s.name === serverName);
    if (skipped) {
      return {
        ok: false,
        code: skipped.skip.reason === "needs_setup" ? "mcp_needs_setup" : "mcp_sign_in_required",
        message: `MCP server "${serverName}" ${mcpSkipMessage(skipped.skip)}.`,
      };
    }
    const server = this.servers.find((s) => s.name === serverName);
    if (!server) {
      return {
        ok: false,
        code: "mcp_unknown_server",
        message: `Unknown MCP server "${serverName}".`,
      };
    }
    let conn: McpConnection;
    try {
      conn = await this.ensureServerConnected(server, signal);
    } catch (err) {
      const detail = redactVaultValues(describeError(err), this.vaultValuesOf(server));
      return {
        ok: false,
        code: "connect_failed",
        message: `MCP server "${serverName}" unavailable: ${detail}`,
      };
    }
    const values = this.vaultValuesOf(server);
    this.beginInFlight(conn);
    try {
      const res = await conn.client.readResource(
        { uri },
        {
          timeout: server.timeoutMs ?? MAX_SDK_TIMEOUT_MS,
          ...(signal ? { signal } : {}),
        },
      );
      const rawContents = Array.isArray(res.contents) ? res.contents : [];
      const sanitizedContents: JsonValue[] = [];
      const textParts: string[] = [];
      for (const item of rawContents) {
        const rec: Record<string, unknown> = isPlainRecord(item) ? item : {};
        const itemUri = redactVaultValues(String(rec["uri"] ?? uri), values);
        const mimeType = typeof rec["mimeType"] === "string" ? rec["mimeType"] : undefined;
        if (typeof rec["text"] === "string") {
          let cleaned = redactVaultValues(rec["text"], values);
          const truncated =
            server.maxOutputLength !== undefined &&
            server.maxOutputLength > 0 &&
            cleaned.length > server.maxOutputLength;
          if (truncated) cleaned = cleaned.slice(0, server.maxOutputLength);
          sanitizedContents.push({
            uri: itemUri,
            ...(mimeType ? { mimeType } : {}),
            text: cleaned,
            ...(truncated ? { truncated: true } : {}),
          });
          textParts.push(cleaned);
        } else if (typeof rec["blob"] === "string") {
          const bytes = decodedBase64ByteLength(rec["blob"]);
          sanitizedContents.push({
            uri: itemUri,
            ...(mimeType ? { mimeType } : {}),
            byteLength: bytes,
          });
          textParts.push(`[binary resource: ${itemUri} (${bytes} bytes)]`);
        } else {
          sanitizedContents.push({
            uri: itemUri,
            ...(mimeType ? { mimeType } : {}),
          });
        }
      }
      const serialized = JSON.stringify(sanitizedContents);
      const byteLength = Buffer.byteLength(serialized, "utf8");
      if (byteLength > MAX_MCP_STRUCTURED_RESULT_BYTES) {
        return {
          ok: false,
          code: "mcp_result_too_large",
          message: `MCP resource "${uri}" on "${serverName}" (${byteLength} bytes) exceeds the 2 MiB limit.`,
        };
      }
      return {
        ok: true,
        text: textParts.join("\n"),
        contents: sanitizedContents,
        permission: server.permission ?? "r",
      };
    } catch (err) {
      const detail = redactVaultValues(describeError(err), values);
      return {
        ok: false,
        code: "mcp_resource_error",
        message: detail,
      };
    } finally {
      this.endInFlight(conn);
    }
  }

  /** Permission for reading resources on `serverName` (`server.permission ?? "r"`). */
  resourcePermission(serverName: string): ToolPermission {
    const server = this.servers.find((s) => s.name === serverName);
    return server?.permission ?? "r";
  }

  /** Permission of a discovered MCP tool (undefined before discovery or for unknown names). */
  toolPermission(name: string): ToolPermission | undefined {
    const def = this.byName.get(name)?.definition;
    if (def) return def.permission;
    for (const source of this.discoveredByServer.values()) {
      for (const d of source.discoveredTools) {
        if (d.alias === name || `${MCP_TOOL_PREFIX}${d.server}__${d.tool}` === name) {
          return d.permission;
        }
      }
    }
    return undefined;
  }

  /** Closes every connected client (stdio child processes included). Idempotent. */
  async close(): Promise<void> {
    this.closed = true;
    for (const inFlight of this.inFlightOnDemand.values()) {
      inFlight.abort.abort();
    }
    this.inFlightOnDemand.clear();
    const open = this.connections.splice(0);
    for (const conn of open) this.clearIdleTimer(conn);
    await Promise.allSettled(open.map((conn) => conn.client.close()));
  }

  /** Fire-and-forget close for Environment's synchronous dispose(). */
  closeQuietly(): void {
    void this.close().catch(() => {});
  }

  private clearIdleTimer(conn: McpConnection): void {
    if (conn.idleTimer !== undefined) {
      clearTimeout(conn.idleTimer);
      conn.idleTimer = undefined;
    }
  }

  private beginInFlight(conn: McpConnection): void {
    conn.inFlight += 1;
    this.clearIdleTimer(conn);
  }

  private endInFlight(conn: McpConnection): void {
    conn.inFlight = Math.max(0, conn.inFlight - 1);
    if (conn.inFlight > 0 || conn.server.exposure !== "on-demand" || this.closed) return;
    const idleMs = conn.server.idleTimeoutMs ?? DEFAULT_MCP_IDLE_TIMEOUT_MS;
    if (idleMs <= 0) return;
    this.clearIdleTimer(conn);
    const timer = setTimeout(() => {
      conn.idleTimer = undefined;
      if (conn.inFlight > 0) return;
      const idx = this.connections.indexOf(conn);
      if (idx >= 0) this.connections.splice(idx, 1);
      void conn.client.close().catch(() => {});
    }, idleMs);
    timer.unref?.();
    conn.idleTimer = timer;
  }

  private async ensureServerConnected(
    server: ResolvedMCPServer,
    signal?: AbortSignal,
  ): Promise<McpConnection> {
    if (server.exposure === "direct") {
      await this.ensure();
      const live = this.connections.find((c) => c.server.name === server.name);
      if (live) return live;
      throw new Error(`MCP server "${server.name}" is not connected`);
    }
    const existing = this.connections.find((c) => c.server.name === server.name);
    if (existing) return existing;

    if (signal?.aborted) {
      throw (
        signal.reason ??
        Object.assign(new Error("This operation was aborted"), { name: "AbortError" })
      );
    }

    let inFlight = this.inFlightOnDemand.get(server.name);
    if (!inFlight) {
      const gen = this.configGeneration;
      const abort = new AbortController();
      const promise = (async () => {
        try {
          const conn = await this.connectServer(server, abort.signal);
          if (this.closed || gen !== this.configGeneration) {
            void conn.client.close().catch(() => {});
            throw new Error("MCP connect superseded by reconfigure or close");
          }
          this.onDemandErrors.delete(server.name);
          this.connections.push(conn);
          this.discoveredByServer.set(server.name, {
            server,
            wrappers: conn.wrappers,
            discoveredTools: conn.discoveredTools,
            byRemoteToolName: conn.byRemoteToolName,
            hasResourcesCapability: conn.hasResourcesCapability,
          });
          this.rebuildRegistry();
          this.endInFlight(conn);
          return conn;
        } catch (err) {
          const detail = redactVaultValues(describeError(err), this.vaultValuesOf(server));
          if (!abort.signal.aborted) {
            this.onDemandErrors.set(server.name, { code: "connect_failed", message: detail });
          }
          throw err;
        } finally {
          this.inFlightOnDemand.delete(server.name);
        }
      })();
      // Prevent unhandled rejection when all waiters detach before the promise settles.
      promise.catch(() => {});
      inFlight = { promise, abort, waiters: 0 };
      this.inFlightOnDemand.set(server.name, inFlight);
    }

    const active = inFlight;
    active.waiters += 1;
    if (!signal) {
      try {
        return await active.promise;
      } finally {
        active.waiters -= 1;
      }
    }

    return await new Promise<McpConnection>((resolve, reject) => {
      let settled = false;
      const onAbort = () => {
        if (settled) return;
        settled = true;
        active.waiters -= 1;
        if (active.waiters <= 0) {
          active.abort.abort(signal.reason);
        }
        reject(
          signal.reason ??
            Object.assign(new Error("This operation was aborted"), { name: "AbortError" }),
        );
      };
      signal.addEventListener("abort", onAbort, { once: true });
      active.promise.then(
        (conn) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbort);
          active.waiters -= 1;
          resolve(conn);
        },
        (err) => {
          if (settled) return;
          settled = true;
          signal.removeEventListener("abort", onAbort);
          active.waiters -= 1;
          reject(err);
        },
      );
    });
  }

  private ensure(): Promise<void> {
    this.ensurePromise ??= this.connectAll();
    return this.ensurePromise;
  }

  /**
   * Cancels the in-flight connect attempt (a user abort mid-connect): pending SDK
   * connects are aborted, connections the attempt already established are closed, and
   * the provider resets to the unconnected state — the next listTools() reconnects from
   * scratch. A no-op when no attempt is in flight (an already-connected provider keeps
   * its toolset).
   */
  cancelConnect(): void {
    if (this.ensurePromise === null || this.connectAbort === null) return;
    this.attempt += 1;
    this.connectAbort.abort();
    this.connectAbort = null;
    this.ensurePromise = null;
    this.results = [];
    // Connections the cancelled attempt established are closed by connectAll itself once it
    // settles (it sees the stale attempt token); the ones kept from an earlier phase stay.
    this.rebuildRegistry();
  }

  private async connectAll(): Promise<void> {
    this.emitConfigWarningsOnce();
    const connected = new Set(this.connections.map((c) => c.server.name));
    const pending = this.servers.filter((s) => s.exposure === "direct" && !connected.has(s.name));
    const attempt = ++this.attempt;
    const ac = new AbortController();
    this.connectAbort = ac;
    // Connect the pending `"direct"` servers in parallel, then register in config order so tool listing
    // order is stable. `"on-demand"` servers never handshake during shard open (PRFC-0047).
    const settled = await Promise.all(
      pending.map(
        async (server): Promise<{ conn: McpConnection | null; result: McpServerConnectResult }> => {
          const startedAt = performance.now();
          const durationMs = (): number => Math.round(performance.now() - startedAt);
          try {
            const conn = await this.connectServer(server, ac.signal);
            return {
              conn,
              result: {
                server: server.name,
                transport: server.transport.kind,
                status: "completed",
                duration_ms: durationMs(),
                // What actually joined the toolset (duplicates and LLM-unusable names are
                // skipped), keeping the count consistent with tool_list_ready.
                tools: conn.wrappers.length,
              },
            };
          } catch (err) {
            const aborted = ac.signal.aborted;
            // The failure may repeat what the server was sent: its vault values go back to
            // their references before the text is printed or recorded.
            const detail = redactVaultValues(describeError(err), this.vaultValuesOf(server));
            if (!aborted) {
              this.warn(`MCP server "${server.name}" unavailable: ${detail}`);
            }
            return {
              conn: null,
              result: {
                server: server.name,
                transport: server.transport.kind,
                status: aborted ? "aborted" : "fatal",
                duration_ms: durationMs(),
                ...(aborted
                  ? {}
                  : { error_code: "connect_failed" as const, error_message: detail }),
              },
            };
          }
        },
      ),
    );
    if (attempt !== this.attempt) {
      // Cancelled while settling: close whatever connected and register nothing — the
      // next attempt starts from scratch.
      for (const { conn } of settled) {
        if (conn) void conn.client.close().catch(() => {});
      }
      throw new Error("MCP connect cancelled");
    }
    this.connectAbort = null;
    // A skipped `"direct"` server is a failed result of every phase, with its reason — key names only —
    // and no time spent: nothing was contacted.
    const skippedResults = this.skipped
      .filter((server) => server.exposure === "direct")
      .map((server): McpServerConnectResult => {
        const message = mcpSkipMessage(server.skip);
        this.warn(`MCP server "${server.name}" skipped: ${message}`);
        return {
          server: server.name,
          transport: server.transport,
          status: "fatal",
          duration_ms: 0,
          error_code:
            server.skip.reason === "needs_setup" ? "mcp_needs_setup" : "mcp_sign_in_required",
          error_message: message,
        };
      });
    this.results = [...settled.map((s) => s.result), ...skippedResults].sort(
      (a, b) => this.order.indexOf(a.server) - this.order.indexOf(b.server),
    );
    for (const { conn } of settled) {
      if (!conn) continue;
      if (this.closed) {
        void conn.client.close().catch(() => {});
        continue;
      }
      this.connections.push(conn);
      this.discoveredByServer.set(conn.server.name, {
        server: conn.server,
        wrappers: conn.wrappers,
        discoveredTools: conn.discoveredTools,
        byRemoteToolName: conn.byRemoteToolName,
        hasResourcesCapability: conn.hasResourcesCapability,
      });
    }
    this.rebuildRegistry();
  }

  /** Rebuilds the name → wrapper map and the `"direct"` definition list from live and cached discoveries, in config order. */
  private rebuildRegistry(): void {
    this.byName.clear();
    this.directByName.clear();
    this.defs = [];
    const byServer = new Map(this.connections.map((c) => [c.server.name, c]));

    // 1. Register `"direct"` servers first in configuration order, reserving their `mcp__*` aliases.
    for (const server of this.servers) {
      if (server.exposure !== "direct") continue;
      const conn = byServer.get(server.name);
      if (!conn) continue;
      for (const d of conn.discoveredTools) {
        if (!d.alias || !d.wrapper) continue;
        const reserved = this.reservedAliases.get(d.alias);
        if (reserved && (reserved.server !== server.name || reserved.tool !== d.tool)) {
          this.warn(
            `MCP server "${server.name}" tool "${d.tool}" flat alias "${d.alias}" collides with already-reserved alias on "${reserved.server}"; skipping flat alias.`,
          );
          delete d.alias;
          continue;
        }
        this.reservedAliases.set(d.alias, { server: server.name, tool: d.tool });
        this.byName.set(d.alias, d.wrapper);
        this.directByName.set(d.alias, d.wrapper);
        this.defs.push({
          name: d.alias,
          description: d.wrapper.definition.description,
          ...(d.wrapper.definition.parameters !== undefined
            ? { parameters: d.wrapper.definition.parameters }
            : {}),
        });
      }
    }

    // 2. Register discovered `"on-demand"` servers in `byName` (for CodeMode / CLI) without adding them to `this.defs`.
    for (const server of this.servers) {
      if (server.exposure !== "on-demand") continue;
      const source = byServer.get(server.name) ?? this.discoveredByServer.get(server.name);
      if (!source) continue;
      for (const d of source.discoveredTools) {
        if (!d.alias || !d.wrapper) continue;
        const reserved = this.reservedAliases.get(d.alias);
        if (reserved && (reserved.server !== server.name || reserved.tool !== d.tool)) {
          this.warn(
            `MCP server "${server.name}" tool "${d.tool}" flat alias "${d.alias}" collides with already-reserved alias on "${reserved.server}"; skipping flat alias.`,
          );
          delete d.alias;
          continue;
        }
        if (this.byName.has(d.alias)) continue;
        this.reservedAliases.set(d.alias, { server: server.name, tool: d.tool });
        this.byName.set(d.alias, d.wrapper);
      }
    }
  }

  private async connectServer(
    server: ResolvedMCPServer,
    signal?: AbortSignal,
  ): Promise<McpConnection> {
    const client = new Client(clientInfo());
    let stderrTail = "";
    let transport: Transport;
    const t = server.transport;
    if (t.kind === "stdio") {
      const cwd = t.cwd ?? this.workspaceDir;
      // The server's argv under the Session's sandbox, exactly as a command's: confined
      // before anything starts, so a policy nothing can enforce is this server's connect
      // failure and not a server running outside the sandbox.
      const confined = this.confine([t.command, ...t.args], cwd);
      const [command, ...args] = confined.argv;
      if (command === undefined) throw new Error("sandbox: the confiner returned an empty argv");
      const stdio = new StdioClientTransport({
        command,
        args,
        // Safe inherited defaults plus the entry's own env — and nothing else: the Agent
        // vault is deliberately NOT injected into MCP server processes (unlike command
        // subprocesses); a variable a server needs must be listed in the entry's env, where
        // a `${KEY}` reference names the vault value it takes (filled in by the resolver).
        // The SDK defaults are an allowlist (HOME/PATH/SHELL-class names only), so the
        // harness's own configuration — every PENGUIN_* variable, PORT/HOST and the rest —
        // never reaches a server: the same outcome the command-session strip enforces,
        // by the opposite mechanism. Widening this base (e.g. to process.env) would undo
        // that; the "harness variables never reach a stdio server" test pins it. A
        // sandbox runner's own entries lie over the result.
        env: { ...getDefaultEnvironment(), ...t.env, ...confined.env },
        ...(cwd !== undefined ? { cwd } : {}),
        stderr: "pipe",
      });
      // The tail makes spawn/startup failures diagnosable ("command not found", stack
      // traces); after a successful connect it keeps draining into the ring, never printed.
      stdio.stderr?.on("data", (chunk: unknown) => {
        stderrTail = (stderrTail + String(chunk)).slice(-STDERR_TAIL_LIMIT);
      });
      transport = stdio;
    } else if (t.kind === "http") {
      transport = new StreamableHTTPClientTransport(new URL(t.url), {
        fetch: fetchWithHeaders(t.headers),
      });
    } else {
      transport = new SSEClientTransport(new URL(t.url), { fetch: fetchWithHeaders(t.headers) });
    }
    try {
      const startedAt = Date.now();
      await client.connect(transport, {
        timeout: server.connectTimeoutMs,
        ...(signal ? { signal } : {}),
      });
      const caps = (
        client as unknown as { getServerCapabilities?: () => Record<string, unknown> | undefined }
      ).getServerCapabilities?.();
      const hasToolsCapability = caps === undefined || caps["tools"] !== undefined;
      const hasResourcesCapability = caps !== undefined && caps["resources"] !== undefined;

      // One budget covers connect + discovery: the SDK's `timeout` is per-request, so
      // discovery gets whatever the handshake left over — granting the full value to
      // both calls would let the worst case run to twice the documented total.
      const remainingMs = Math.max(1, server.connectTimeoutMs - (Date.now() - startedAt));
      const listed = hasToolsCapability
        ? await client.listTools(undefined, {
            timeout: remainingMs,
            ...(signal ? { signal } : {}),
          })
        : { tools: [] };
      if (listed.tools.length > MAX_DISCOVERED_ITEMS_PER_SERVER) {
        throw new Error(
          `MCP server "${server.name}" returned ${listed.tools.length} tools, exceeding the ${MAX_DISCOVERED_ITEMS_PER_SERVER}-item discovery cap`,
        );
      }
      // Wrappers are built once, here — the usable-name check and its warning fire at
      // connect time, not at every registry rebuild a later context triggers.
      const wrappers: BuiltinTool[] = [];
      const discoveredTools: McpDiscoveredTool[] = [];
      const byRemoteToolName = new Map<string, BuiltinTool>();
      const seen = new Set<string>();
      const seenRemote = new Set<string>();
      const values = this.vaultValuesOf(server);
      for (const tool of listed.tools) {
        if (
          typeof tool.name !== "string" ||
          tool.name.trim() === "" ||
          /[\s\p{Cc}\p{Cf}]/u.test(tool.name)
        ) {
          this.warn(
            `MCP server "${server.name}" skipped invalid tool name ${JSON.stringify(tool.name)}.`,
          );
          continue;
        }
        if (seenRemote.has(tool.name)) {
          this.warn(
            `MCP server "${server.name}" listed tool "${tool.name}" twice; keeping the first.`,
          );
          continue;
        }
        seenRemote.add(tool.name);
        const built = this.wrap(server, client, tool, seen, values);
        if (built.wrapper) {
          byRemoteToolName.set(tool.name, built.wrapper);
          if (built.discovered.alias) {
            wrappers.push(built.wrapper);
          }
        }
        discoveredTools.push(built.discovered);
      }
      return {
        server,
        client,
        wrappers,
        discoveredTools,
        byRemoteToolName,
        hasResourcesCapability,
        inFlight: 0,
      };
    } catch (err) {
      await client.close().catch(() => {});
      await transport.close().catch(() => {});
      const detail = describeError(err);
      throw new Error(stderrTail ? `${detail}; server stderr: ${stderrTail.trim()}` : detail);
    }
  }

  /**
   * The argv a stdio server is started with under the Session's sandbox: the confiner's
   * answer, with the server's working directory as `cwd` and the Session's Workspace and
   * scratchpad as scope; the argv itself when the Session has no confiner. A throw is the
   * server's connect failure.
   */
  private confine(argv: readonly string[], cwd: string | undefined): ConfinedSpawn {
    const confiner = this.confineSpawn?.() ?? null;
    if (confiner === null) return { argv };
    try {
      return confiner(argv, {
        cwd: cwd ?? process.cwd(),
        workspaceDir: this.workspaceDir ?? cwd ?? process.cwd(),
        ...(this.scratchpadDir !== undefined ? { scratchpadDir: this.scratchpadDir } : {}),
      });
    } catch (err) {
      throw new Error(`sandbox: ${describeError(err)}`);
    }
  }

  /**
   * Builds the executable wrapper of one discovered tool; null when it cannot join the toolset
   * (skips are warned, never thrown). `seen` holds the names already taken on this server, and
   * `values` the vault values it was given: a call that fails with an answer repeating them
   * reports their references instead.
   */
  private wrap(
    server: ResolvedMCPServer,
    initialClient: Client,
    tool: Tool,
    seen: Set<string>,
    values: VaultValues,
  ): { wrapper: BuiltinTool | null; discovered: McpDiscoveredTool } {
    const provider = this;
    const candidateAlias = mcpToolName(server.name, tool.name);
    const aliasValid = LLM_TOOL_NAME_PATTERN.test(candidateAlias) && !seen.has(candidateAlias);
    if (!LLM_TOOL_NAME_PATTERN.test(candidateAlias) && server.exposure === "direct") {
      this.warn(
        `MCP server "${server.name}" tool "${tool.name}" skipped: the prefixed name ` +
          `is not usable as an LLM tool name (allowed: letters, digits, _ and -, ≤128 chars total).`,
      );
    } else if (seen.has(candidateAlias)) {
      this.warn(`MCP server "${server.name}" listed tool "${tool.name}" twice; keeping the first.`);
    }
    if (aliasValid) seen.add(candidateAlias);

    const name = aliasValid ? candidateAlias : `${MCP_TOOL_PREFIX}${server.name}__${tool.name}`;
    const description =
      tool.description ?? tool.title ?? `MCP tool "${tool.name}" on server "${server.name}".`;
    // The entry's own permission wins over the annotation for every tool of the server;
    // without one, readOnlyHint is an untrusted hint and only an explicit true relaxes to "r".
    const permission: ToolPermission =
      server.permission ?? (tool.annotations?.readOnlyHint === true ? "r" : "rw");
    const inputSchema = (tool.inputSchema as Record<string, unknown>) ?? {
      type: "object",
      properties: {},
    };
    const outputSchema = isPlainRecord((tool as { outputSchema?: unknown }).outputSchema)
      ? ((tool as { outputSchema?: Record<string, unknown> }).outputSchema as Record<
          string,
          unknown
        >)
      : undefined;

    const wrapper: BuiltinTool = {
      name,
      definition: {
        name,
        description,
        parameters: inputSchema,
        permission,
        ...(outputSchema !== undefined ? { outputSchema } : {}),
        ...(server.timeoutMs !== undefined ? { timeoutMs: server.timeoutMs } : {}),
        ...(server.maxOutputLength !== undefined
          ? { maxOutputLength: server.maxOutputLength }
          : {}),
      },
      execute: async function* (args, ctx): AsyncGenerator<AmspRecord, ToolResult> {
        let activeConn: McpConnection | undefined;
        let client = initialClient;
        if (server.exposure === "on-demand") {
          activeConn = await provider
            .ensureServerConnected(server, ctx.signal)
            .catch((err: unknown) => {
              throw redactError(err, values);
            });
          client = activeConn.client;
          provider.beginInFlight(activeConn);
        }
        try {
          const result = await client
            .callTool(
              { name: tool.name, arguments: args },
              {
                timeout: MAX_SDK_TIMEOUT_MS,
                ...(ctx.signal ? { signal: ctx.signal } : {}),
              },
            )
            .catch((err: unknown) => {
              if (activeConn && !ctx.signal?.aborted) {
                const idx = provider.connections.indexOf(activeConn);
                if (idx >= 0) provider.connections.splice(idx, 1);
                provider.clearIdleTimer(activeConn);
                void activeConn.client.close().catch(() => {});
              }
              throw redactError(err, values);
            });
          const rendered = renderCallToolResult(result);
          const projected = projectMcpCallToolResult(result, name, {
            ...(server.maxOutputLength !== undefined
              ? { maxOutputLength: server.maxOutputLength }
              : {}),
          });
          const failed =
            result.isError === true || (ctx.projection === "codemode" && !projected.ok);
          const rawText =
            rendered.text === "" && failed && rendered.images.length === 0
              ? !projected.ok
                ? redactVaultValues(projected.error.message, values)
                : "[tool reported an error with no message]"
              : rendered.text;
          const text = failed ? redactVaultValues(rawText, values) : rawText;
          if (text !== "") {
            yield partialToolCallOutput({
              eventType: "delta",
              output: text,
              toolCallId: ctx.toolCallId,
            });
          }
          return {
            status: failed ? "fatal" : "completed",
            ...(rendered.images.length > 0 ? { images: rendered.images } : {}),
            ...(projected.ok
              ? { structured: redactJsonValue(projected.structured, values) }
              : {
                  error: {
                    code: projected.error.code,
                    message: redactVaultValues(projected.error.message, values),
                  },
                  ...(projected.structured !== undefined
                    ? { structured: redactJsonValue(projected.structured, values) }
                    : {}),
                }),
          };
        } finally {
          if (activeConn) {
            provider.endInFlight(activeConn);
          }
        }
      },
    };

    return {
      wrapper,
      discovered: {
        server: server.name,
        tool: tool.name,
        ...(aliasValid ? { alias: candidateAlias } : {}),
        ...(typeof tool.title === "string" ? { title: tool.title } : {}),
        description,
        permission,
        inputSchema,
        ...(outputSchema !== undefined ? { outputSchema } : {}),
        wrapper,
      },
    };
  }
}
