/**
 * Deterministic Codex CLI `0.172.0` -> AMSP normalizer.
 * Converts all 19 ThreadItem types, native `response_item` rollout entries, `token_count`
 * events, and unknown future types using `@prismshadow/amsp/records` builders stamped strictly
 * with deterministic source timestamps. Produces content-free `omittedItems`, deduplicates
 * `functionCallOutput` and direct `ChildRef` entries, tracks unpaired tool outputs into
 * `tool_calls` visibility gaps, and backfills rollout `token_count` into app-server snapshots.
 */
import {
  assistantText,
  compactionBegin,
  compactionEnd,
  hookEvent,
  imageUrlMessage,
  inlineData,
  sessionMeta,
  subagentEvent,
  taskBegin,
  taskEnd,
  thinkingMessage,
  tokenUsage,
  toolCall,
  toolCallOutput,
  userText,
  type AmspRecord,
  type CompactionMode,
  type CompactionReason,
  type StopReason,
  type TokenCounts,
  type ToolStatus,
} from "@prismshadow/amsp/records";
import type {
  ChildRef,
  SkillEvidenceEntry,
  VisibilityGap,
  VisibilityMap,
} from "@prismshadow/rsi-protocol";
import type { CodexThreadData } from "./app-server.js";
import type { RolloutRawEntry } from "./rollout.js";

export const CODEX_NORMALIZER_VERSION = "codex-0.172.0-v1";
const MAX_GENERATED_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_DATE_MS = 8.64e15;
const EPOCH_ZERO_ISO = new Date(0).toISOString();

const VALID_STOP_REASONS = new Set<StopReason>(["completed", "aborted", "retryable", "fatal"]);

export type OmissionReason =
  | "missing_media"
  | "missing_hook_identity"
  | "missing_call_id"
  | "no_plan_payload"
  | "opaque_reasoning"
  | "missing_child_relation"
  | "no_sleep_payload"
  | "no_review_mode_payload"
  | "missing_compaction_fields"
  | "oversized_image"
  | "unknown_item_type"
  | "missing_token_counts";

export interface OmittedItemDiagnostic {
  version: string;
  session_id: string;
  turn_id: string | null;
  item_id: string | null;
  item_type: string;
  reason: OmissionReason;
  count: number;
}

export interface NormalizedCodexSession {
  sessionId: string;
  records: AmspRecord[];
  childSessions: ChildRef[];
  omittedItems: OmittedItemDiagnostic[];
  visibility: VisibilityMap;
  gaps: VisibilityGap[];
  activeSkills?: string[];
  skillEvidence?: SkillEvidenceEntry[];
}

const EXPLICIT_SKILL_INVOCATION =
  /(?:^|[\s([{"'`:,])\$([A-Za-z0-9][A-Za-z0-9_-]{0,63})(?=$|[\s.,!?;:)\]}"'`])/g;

const SKILL_MD_READ_PATH =
  /(?:^|[\s"'`(=:])(?:[^\s"'`]*[\\/])?skills[\\/]([A-Za-z0-9][A-Za-z0-9_-]{0,63})[\\/]SKILL\.md(?=$|[\s"'`),;:])/gi;

const SHELL_TOOL_NAMES = new Set([
  "shell",
  "exec_command",
  "bash",
  "powershell",
  "terminal",
  "run_command",
  "local_shell",
  "command_execution",
]);

function skillNameLooksExplicit(name: string): boolean {
  return /[a-z]/.test(name);
}

function toolNameIsShellRunner(toolName: string): boolean {
  const base = toolName.includes(".") ? toolName.slice(toolName.lastIndexOf(".") + 1) : toolName;
  return SHELL_TOOL_NAMES.has(base.toLowerCase());
}

function collectSkillEvidence(records: readonly AmspRecord[]): SkillEvidenceEntry[] {
  const byKey = new Map<string, SkillEvidenceEntry>();
  const remember = (entry: SkillEvidenceEntry): void => {
    const key = `${entry.name}\0${entry.layer}\0${entry.method}`;
    if (!byKey.has(key)) byKey.set(key, entry);
  };

  for (const record of records) {
    if (record.type !== "model_msg") continue;
    const payload = record.payload as {
      type?: unknown;
      role?: unknown;
      text?: unknown;
      name?: unknown;
      arguments?: unknown;
    };
    const payloadType = typeof payload.type === "string" ? payload.type : "";
    if (payloadType === "text" && payload.role === "user" && typeof payload.text === "string") {
      for (const match of payload.text.matchAll(EXPLICIT_SKILL_INVOCATION)) {
        const name = match[1];
        if (name !== undefined && skillNameLooksExplicit(name)) {
          remember({
            name,
            layer: "used",
            method: "explicit_invocation",
            confidence: "heuristic",
          });
        }
      }
      continue;
    }
    if (payloadType !== "tool_call" || typeof payload.name !== "string") continue;
    const argsSerialized =
      typeof payload.arguments === "string" ? payload.arguments : safeSerialize(payload.arguments);
    const method: SkillEvidenceEntry["method"] = toolNameIsShellRunner(payload.name)
      ? "shell_read"
      : "tool_read";
    for (const match of argsSerialized.matchAll(SKILL_MD_READ_PATH)) {
      const name = match[1];
      if (name !== undefined) {
        remember({
          name,
          layer: "loaded",
          method,
          confidence: "deterministic",
        });
      }
    }
  }

  return [...byKey.values()].sort((a, b) => {
    const byName = a.name.localeCompare(b.name);
    if (byName !== 0) return byName;
    const byLayer = a.layer.localeCompare(b.layer);
    if (byLayer !== 0) return byLayer;
    return a.method.localeCompare(b.method);
  });
}

function withSkillUsageEvidence(session: NormalizedCodexSession): NormalizedCodexSession {
  const skillEvidence = collectSkillEvidence(session.records);
  if (skillEvidence.length === 0) return session;
  const activeSkills = [...new Set(skillEvidence.map((entry) => entry.name))].sort((a, b) =>
    a.localeCompare(b),
  );
  return {
    ...session,
    activeSkills,
    skillEvidence,
    visibility: { ...session.visibility, skill_usage: "partial" },
  };
}

export interface NormalizeOptions {
  sourceId?: string;
  provider?: string;
  modelId?: string;
  readableChildIds?: ReadonlySet<string>;
  rolloutTokenEntries?: readonly RolloutRawEntry[];
}

function stamp<T extends AmspRecord>(record: T, timestamp: string): T {
  return { ...record, timestamp };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function nonEmptyStr(value: unknown): string | undefined {
  return typeof value === "string" && value !== "" ? value : undefined;
}

function safeSerialize(value: unknown): string {
  return typeof value === "string" ? value : JSON.stringify(value);
}

function resolveCallId(item: Record<string, unknown>): string | undefined {
  return (
    nonEmptyStr(item.call_id) ??
    nonEmptyStr(item.callId) ??
    nonEmptyStr(item.tool_call_id) ??
    nonEmptyStr(item.id)
  );
}

// Output items must reference their call explicitly; their own item id is not a call id.
function resolveOutputCallId(item: Record<string, unknown>): string | undefined {
  return nonEmptyStr(item.call_id) ?? nonEmptyStr(item.callId) ?? nonEmptyStr(item.tool_call_id);
}

function isAllowedImageUrl(url: string): boolean {
  const lower = url.toLowerCase();
  return (
    lower.startsWith("https://") || lower.startsWith("http://") || lower.startsWith("data:image/")
  );
}

export function normalizeSourceTimestamp(raw: unknown, fallback = EPOCH_ZERO_ISO): string {
  if (typeof raw === "number" && Number.isFinite(raw)) {
    const ms = Math.abs(raw) < 10_000_000_000 ? raw * 1000 : raw;
    if (Math.abs(ms) <= MAX_DATE_MS) {
      return new Date(ms).toISOString();
    }
    return fallback;
  }
  if (typeof raw === "string" && raw !== "") {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed) && Math.abs(parsed) <= MAX_DATE_MS) {
      return new Date(parsed).toISOString();
    }
  }
  return fallback;
}

function mapToolStatus(rawStatus: unknown, exitCode?: unknown): ToolStatus {
  if (typeof exitCode === "number" && Number.isFinite(exitCode) && exitCode !== 0) {
    return "fatal";
  }
  if (typeof rawStatus === "string") {
    const lower = rawStatus.toLowerCase();
    if (
      lower === "aborted" ||
      lower === "cancelled" ||
      lower === "canceled" ||
      lower === "interrupted" ||
      lower === "declined" ||
      lower === "denied"
    ) {
      return "aborted";
    }
    if (lower === "failed" || lower === "error" || lower === "fatal" || lower === "timeout") {
      return "fatal";
    }
    if (lower === "completed" || lower === "success" || lower === "succeeded" || lower === "ok") {
      return "completed";
    }
  }
  if (typeof exitCode === "number" && Number.isFinite(exitCode)) {
    return exitCode === 0 ? "completed" : "fatal";
  }
  return "completed";
}

function readNum(obj: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const v = obj[key];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

function toTokenCounts(raw: unknown): TokenCounts | null {
  if (!isRecord(raw)) return null;
  const output = readNum(raw, "output_tokens", "outputTokens", "output");
  const input = readNum(raw, "input_tokens", "inputTokens", "input") ?? 0;
  const cached =
    readNum(raw, "cached_input_tokens", "cachedInputTokens", "cache_read", "cacheRead") ?? 0;
  const cacheWrite = readNum(raw, "cache_write", "cacheWrite") ?? 0;
  const total =
    readNum(raw, "total_tokens", "totalTokens", "total") ??
    (output !== null ? input + output : null);
  if (output === null || total === null) return null;
  return {
    cache_read: cached,
    cache_write: cacheWrite,
    output,
    total,
  };
}

class NormalizerContext {
  readonly records: AmspRecord[] = [];
  readonly omitted: OmittedItemDiagnostic[] = [];
  readonly childMap = new Map<string, ChildRef>();
  readonly emittedChildIds = new Set<string>();
  readonly emittedToolCallIds = new Set<string>();
  readonly emittedToolOutputCallIds = new Set<string>();
  private lastSessionTokenSig: string | null = null;
  private hasExplicitMissingCallId = false;

  constructor(
    readonly sessionId: string,
    private readonly options: NormalizeOptions,
  ) {}

  omit(
    turnId: string | null,
    itemId: string | null,
    itemType: string,
    reason: OmissionReason,
  ): void {
    if (reason === "missing_call_id") {
      this.hasExplicitMissingCallId = true;
    }
    this.omitted.push({
      version: CODEX_NORMALIZER_VERSION,
      session_id: this.sessionId,
      turn_id: turnId,
      item_id: itemId,
      item_type: itemType,
      reason,
      count: 1,
    });
  }

  addChild(childId: string, relation = "subagent", ts: string, sourceId?: string): void {
    const crossSource =
      sourceId !== undefined &&
      this.options.sourceId !== undefined &&
      sourceId !== this.options.sourceId;
    const readable = crossSource
      ? false
      : this.options.readableChildIds === undefined || this.options.readableChildIds.has(childId);
    const reason = crossSource ? "cross_source" : readable ? undefined : "unreadable";
    const prev = this.childMap.get(childId);
    if (prev === undefined) {
      this.childMap.set(childId, {
        session_id: childId,
        ...(sourceId !== undefined ? { source_id: sourceId } : {}),
        relation,
        readable,
        ...(reason !== undefined ? { reason } : {}),
      });
    } else if (sourceId !== undefined && prev.source_id === undefined) {
      this.childMap.set(childId, {
        ...prev,
        source_id: sourceId,
        readable: crossSource ? false : prev.readable,
        ...(crossSource
          ? { reason: "cross_source" }
          : prev.reason !== undefined
            ? { reason: prev.reason }
            : {}),
      });
    }
    if (!this.emittedChildIds.has(childId)) {
      this.emittedChildIds.add(childId);
      this.records.push(stamp(subagentEvent(childId), ts));
    }
  }

  emitToolCall(name: string, argumentsJson: string, callId: string, ts: string): void {
    this.emittedToolCallIds.add(callId);
    this.records.push(
      stamp(
        toolCall({
          name,
          arguments: argumentsJson,
          toolCallId: callId,
        }),
        ts,
      ),
    );
  }

  emitToolOutputOnce(
    callId: string,
    output: string,
    status: ToolStatus,
    ts: string,
    images?: string[],
  ): void {
    if (this.emittedToolOutputCallIds.has(callId)) return;
    this.emittedToolOutputCallIds.add(callId);
    this.records.push(
      stamp(
        toolCallOutput({
          toolCallId: callId,
          output,
          status,
          ...(images !== undefined && images.length > 0 ? { images } : {}),
        }),
        ts,
      ),
    );
  }

  emitTokenCount(rawUsage: unknown, ts: string, turnId: string | null): void {
    if (!isRecord(rawUsage)) {
      this.omit(turnId, null, "token_count", "missing_token_counts");
      return;
    }
    const totalCounts = toTokenCounts(
      rawUsage.total_token_usage ?? rawUsage.totalTokenUsage ?? rawUsage.session ?? rawUsage,
    );
    const lastCounts = toTokenCounts(
      rawUsage.last_token_usage ?? rawUsage.lastTokenUsage ?? rawUsage.request,
    );
    if (totalCounts === null || lastCounts === null) {
      this.omit(turnId, null, "token_count", "missing_token_counts");
      return;
    }
    const sig = JSON.stringify({ totalCounts, lastCounts });
    if (this.lastSessionTokenSig === sig) {
      return;
    }
    this.lastSessionTokenSig = sig;
    this.records.push(stamp(tokenUsage(totalCounts, lastCounts), ts));
  }

  buildResult(): NormalizedCodexSession {
    let unpairedCall = false;
    for (const id of this.emittedToolCallIds) {
      if (!this.emittedToolOutputCallIds.has(id)) {
        unpairedCall = true;
        break;
      }
    }
    const gaps: VisibilityGap[] = [];
    const hasToolGap = this.hasExplicitMissingCallId || unpairedCall;
    const toolCallsVis: VisibilityMap["tool_calls"] = hasToolGap ? "partial" : "available";
    if (hasToolGap) {
      gaps.push({
        domain: "tool_calls",
        reason: "unreported",
        detail: {
          note: this.hasExplicitMissingCallId ? "missing_call_id" : "missing_tool_output",
        },
      });
    }
    return withSkillUsageEvidence({
      sessionId: this.sessionId,
      records: this.records,
      childSessions: [...this.childMap.values()],
      omittedItems: this.omitted,
      visibility: {
        messages: "available",
        tool_calls: toolCallsVis,
        skill_usage: "unknown",
        subagents: "available",
        raw_log: "available",
      },
      gaps,
    });
  }
}

export function normalizeThreadSnapshot(
  thread: CodexThreadData,
  options: NormalizeOptions = {},
): NormalizedCodexSession {
  const ctx = new NormalizerContext(thread.id, options);
  const threadTs = normalizeSourceTimestamp(thread.createdAt, EPOCH_ZERO_ISO);
  ctx.records.push(
    stamp(
      sessionMeta({
        session_id: thread.id,
        provider: thread.modelProvider ?? options.provider ?? "openai",
        model_id: thread.model ?? options.modelId ?? "codex",
        model_context_window: "unknown",
        system_prompt: "",
        agent_state: "",
        workspace: thread.cwd ?? "",
        source: "user",
      }),
      threadTs,
    ),
  );

  const turns = thread.turns ?? [];
  for (const turn of turns) {
    const turnTs = normalizeSourceTimestamp(
      turn.startedAt ?? turn.timestamp ?? turn.completedAt,
      threadTs,
    );
    ctx.records.push(stamp(taskBegin(), turnTs));
    for (const item of turn.items) {
      normalizeThreadItem(ctx, item, turn.id, turnTs);
    }
    const endTs = normalizeSourceTimestamp(turn.completedAt ?? turn.timestamp, turnTs);
    if (turn.tokenUsage !== undefined) {
      ctx.emitTokenCount(turn.tokenUsage, endTs, turn.id);
    }
    ctx.records.push(stamp(taskEnd(), endTs));
  }

  const normalized = ctx.buildResult();
  return options.rolloutTokenEntries !== undefined
    ? backfillRolloutTokenCounts(normalized, options.rolloutTokenEntries)
    : normalized;
}

export function backfillRolloutTokenCounts(
  normalized: NormalizedCodexSession,
  rolloutEntries: readonly RolloutRawEntry[],
): NormalizedCodexSession {
  const existingSigs = new Set<string>();
  for (const rec of normalized.records) {
    if (rec.type === "event_msg" && (rec.payload as { type?: unknown }).type === "token_usage") {
      const p = rec.payload as { session?: unknown; request?: unknown };
      existingSigs.add(JSON.stringify({ totalCounts: p.session, lastCounts: p.request }));
    }
  }
  const helperCtx = new NormalizerContext(normalized.sessionId, {});
  const extraRecords: AmspRecord[] = [];
  for (const entry of rolloutEntries) {
    if (entry.type === "event_msg" && nonEmptyStr(entry.payload.type) === "token_count") {
      const ts = normalizeSourceTimestamp(entry.timestamp, EPOCH_ZERO_ISO);
      const before = helperCtx.records.length;
      helperCtx.emitTokenCount(entry.payload.info ?? entry.payload, ts, null);
      if (helperCtx.records.length > before) {
        const emitted = helperCtx.records[helperCtx.records.length - 1]!;
        const p = emitted.payload as { session?: unknown; request?: unknown };
        const sig = JSON.stringify({ totalCounts: p.session, lastCounts: p.request });
        if (!existingSigs.has(sig)) {
          existingSigs.add(sig);
          extraRecords.push(emitted);
        }
      }
    }
  }
  if (extraRecords.length === 0 && helperCtx.omitted.length === 0) {
    return normalized;
  }
  return {
    ...normalized,
    records: [...normalized.records, ...extraRecords],
    omittedItems: [...normalized.omittedItems, ...helperCtx.omitted],
  };
}

function collectStructuredMessageCounts(entries: readonly RolloutRawEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  const bump = (role: string, text: string): void => {
    const key = `${role}\0${text}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  };
  for (const entry of entries) {
    if (entry.type === "response_item") {
      if (nonEmptyStr(entry.payload.type) === "message") {
        const role = nonEmptyStr(entry.payload.role);
        const content = Array.isArray(entry.payload.content) ? entry.payload.content : [];
        if (role === "user" || role === "assistant") {
          for (const part of content) {
            if (isRecord(part) && typeof part.text === "string") bump(role, part.text);
          }
        }
      } else {
        extractStructuredMessageKeys(entry.payload, bump);
      }
    } else if (entry.type === "thread_item") {
      extractStructuredMessageKeys(entry.payload, bump);
    } else if (
      entry.type === "event_msg" &&
      nonEmptyStr(entry.payload.type) === "item_completed" &&
      isRecord(entry.payload.item)
    ) {
      extractStructuredMessageKeys(entry.payload.item, bump);
    }
  }
  return counts;
}

function extractStructuredMessageKeys(
  item: Record<string, unknown>,
  bump: (role: string, text: string) => void,
): void {
  const t = nonEmptyStr(item.type);
  if (t === "userMessage" && Array.isArray(item.content)) {
    for (const part of item.content) {
      if (
        isRecord(part) &&
        (part.type === "text" || part.type === "input_text") &&
        typeof part.text === "string"
      ) {
        bump("user", part.text);
      }
    }
  } else if (t === "agentMessage") {
    const txt = nonEmptyStr(item.text) ?? nonEmptyStr(item.message);
    if (txt !== undefined) bump("assistant", txt);
  }
}

export function normalizeRolloutEntries(
  entries: readonly RolloutRawEntry[],
  sessionId: string,
  options: NormalizeOptions = {},
): NormalizedCodexSession {
  // Capture session_meta + turn_context fallback model/cwd in a quick pass before emitting records.
  let metaSessionId = sessionId;
  let metaProvider = options.provider ?? "openai";
  let metaModel = options.modelId ?? "codex";
  let metaCwd = "";
  let metaTs = EPOCH_ZERO_ISO;
  let sawMeta = false;

  for (const entry of entries) {
    if (entry.type === "session_meta" && !sawMeta) {
      sawMeta = true;
      metaSessionId =
        nonEmptyStr(entry.payload.id) ?? nonEmptyStr(entry.payload.session_id) ?? sessionId;
      metaProvider = nonEmptyStr(entry.payload.model_provider) ?? metaProvider;
      metaModel = nonEmptyStr(entry.payload.model) ?? metaModel;
      metaCwd = nonEmptyStr(entry.payload.cwd) ?? metaCwd;
      metaTs = normalizeSourceTimestamp(entry.payload.timestamp ?? entry.timestamp, EPOCH_ZERO_ISO);
    } else if (entry.type === "turn_context") {
      if (
        metaModel === (options.modelId ?? "codex") &&
        nonEmptyStr(entry.payload.model) !== undefined
      ) {
        metaModel = nonEmptyStr(entry.payload.model)!;
      }
      if (metaCwd === "" && nonEmptyStr(entry.payload.cwd) !== undefined) {
        metaCwd = nonEmptyStr(entry.payload.cwd)!;
      }
    }
  }

  const structuredMsgCounts = collectStructuredMessageCounts(entries);
  const ctx = new NormalizerContext(metaSessionId, options);
  ctx.records.push(
    stamp(
      sessionMeta({
        session_id: metaSessionId,
        provider: metaProvider,
        model_id: metaModel,
        model_context_window: "unknown",
        system_prompt: "",
        agent_state: "",
        workspace: metaCwd,
        source: "user",
      }),
      metaTs,
    ),
  );

  for (const entry of entries) {
    if (entry.type === "session_meta" || entry.type === "turn_context") {
      continue;
    }
    const ts = normalizeSourceTimestamp(entry.timestamp, EPOCH_ZERO_ISO);
    if (entry.type === "event_msg") {
      const evType = nonEmptyStr(entry.payload.type) ?? "";
      if (evType === "user_message" && typeof entry.payload.message === "string") {
        const key = `user\0${entry.payload.message}`;
        const dup = structuredMsgCounts.get(key) ?? 0;
        if (dup > 0) {
          structuredMsgCounts.set(key, dup - 1);
          continue;
        }
        ctx.records.push(stamp(userText(entry.payload.message), ts));
      } else if (evType === "agent_message" && typeof entry.payload.message === "string") {
        const key = `assistant\0${entry.payload.message}`;
        const dup = structuredMsgCounts.get(key) ?? 0;
        if (dup > 0) {
          structuredMsgCounts.set(key, dup - 1);
          continue;
        }
        ctx.records.push(stamp(assistantText(entry.payload.message), ts));
      } else if (evType === "task_started") {
        ctx.records.push(stamp(taskBegin(), ts));
      } else if (evType === "task_complete") {
        ctx.records.push(stamp(taskEnd(), ts));
      } else if (evType === "token_count") {
        ctx.emitTokenCount(entry.payload.info ?? entry.payload, ts, null);
      } else if (evType === "item_completed" && isRecord(entry.payload.item)) {
        normalizeThreadItem(
          ctx,
          entry.payload.item,
          nonEmptyStr(entry.payload.turn_id) ?? null,
          ts,
        );
      }
      continue;
    }
    if (entry.type === "response_item") {
      normalizeResponseItem(ctx, entry.payload, ts);
      continue;
    }
    if (entry.type === "thread_item") {
      normalizeThreadItem(ctx, entry.payload, nonEmptyStr(entry.payload.turn_id) ?? null, ts);
    }
  }
  return ctx.buildResult();
}

function normalizeResponseItem(
  ctx: NormalizerContext,
  payload: Record<string, unknown>,
  ts: string,
): void {
  const kind = nonEmptyStr(payload.type) ?? "unknown";
  if (kind === "message") {
    const role = nonEmptyStr(payload.role);
    const content = Array.isArray(payload.content) ? payload.content : [];
    if (role === "user") {
      normalizeThreadItem(ctx, { type: "userMessage", content, id: payload.id }, null, ts);
    } else if (role === "assistant") {
      const texts = content
        .map((c) => (isRecord(c) && typeof c.text === "string" ? c.text : ""))
        .filter((s) => s !== "")
        .join("\n");
      if (texts !== "") ctx.records.push(stamp(assistantText(texts), ts));
    }
    return;
  }
  if (kind === "function_call" || kind === "custom_tool_call") {
    const callId = resolveCallId(payload) ?? `call-${ctx.records.length}`;
    const name = nonEmptyStr(payload.name) ?? kind;
    const args =
      typeof payload.arguments === "string"
        ? payload.arguments
        : typeof payload.input === "string"
          ? payload.input
          : JSON.stringify(payload.arguments ?? payload.input ?? {});
    ctx.emitToolCall(name, args, callId, ts);
    return;
  }
  if (kind === "function_call_output" || kind === "custom_tool_call_output") {
    const callId = resolveOutputCallId(payload);
    if (callId === undefined || !hasValue(payload.output)) {
      ctx.omit(null, nonEmptyStr(payload.id) ?? null, kind, "missing_call_id");
      return;
    }
    ctx.emitToolOutputOnce(
      callId,
      safeSerialize(payload.output),
      mapToolStatus(payload.status ?? "completed", payload.exitCode),
      ts,
    );
    return;
  }
  normalizeThreadItem(ctx, payload, nonEmptyStr(payload.turn_id) ?? null, ts);
}

function normalizeThreadItem(
  ctx: NormalizerContext,
  item: Record<string, unknown>,
  turnId: string | null,
  fallbackTs: string,
): void {
  const itemType = nonEmptyStr(item.type) ?? "unknown";
  const itemId = resolveCallId(item) ?? null;
  const ts = normalizeSourceTimestamp(item.timestamp ?? item.createdAt, fallbackTs);

  switch (itemType) {
    case "userMessage": {
      const content = Array.isArray(item.content) ? item.content : [];
      for (const part of content) {
        if (!isRecord(part)) continue;
        const pType = nonEmptyStr(part.type);
        if (pType === "text" || pType === "input_text") {
          if (typeof part.text === "string") {
            ctx.records.push(stamp(userText(part.text), ts));
          }
          continue;
        }
        if (pType === "localImage" || pType === "local_image") {
          ctx.omit(turnId, itemId, itemType, "missing_media");
          continue;
        }
        if (pType === "image" || pType === "input_image" || pType === "image_url") {
          const url = nonEmptyStr(part.url) ?? nonEmptyStr(part.image_url);
          const data = nonEmptyStr(part.data);
          const mimeType = nonEmptyStr(part.mimeType) ?? nonEmptyStr(part.mime_type) ?? "image/png";
          if (url !== undefined && isAllowedImageUrl(url)) {
            if (
              url.toLowerCase().startsWith("data:") &&
              Buffer.byteLength(url, "utf8") > MAX_GENERATED_IMAGE_BYTES
            ) {
              ctx.omit(turnId, itemId, itemType, "oversized_image");
            } else {
              ctx.records.push(stamp(imageUrlMessage(url), ts));
            }
          } else if (data !== undefined) {
            if (Buffer.byteLength(data, "utf8") > MAX_GENERATED_IMAGE_BYTES) {
              ctx.omit(turnId, itemId, itemType, "oversized_image");
            } else {
              ctx.records.push(stamp(inlineData("user", data, mimeType), ts));
            }
          } else {
            ctx.omit(turnId, itemId, itemType, "missing_media");
          }
        }
      }
      return;
    }

    case "hookPrompt": {
      const hookPoint = nonEmptyStr(item.hook) ?? nonEmptyStr(item.hookEvent);
      const hookName =
        nonEmptyStr(item.name) ?? nonEmptyStr(item.hookName) ?? nonEmptyStr(item.hook_id);
      const validPoint =
        hookPoint === "stop" || hookPoint === "pre_tool_use" || hookPoint === "user_prompt"
          ? hookPoint
          : undefined;
      if (validPoint === undefined || hookName === undefined) {
        ctx.omit(turnId, itemId, itemType, "missing_hook_identity");
        return;
      }
      const reason = nonEmptyStr(item.reason);
      // Do not infer stop decision from injected text alone.
      ctx.records.push(
        stamp(
          hookEvent({
            hook: validPoint,
            name: hookName,
            ...(reason !== undefined ? { reason } : {}),
          }),
          ts,
        ),
      );
      return;
    }

    case "agentMessage": {
      const text = nonEmptyStr(item.text) ?? nonEmptyStr(item.message);
      if (text !== undefined) {
        ctx.records.push(stamp(assistantText(text), ts));
      }
      return;
    }

    case "functionCallOutput": {
      const callId = resolveOutputCallId(item);
      const hasOutput = hasValue(item.output) || hasValue(item.error);
      const hasStatus = hasValue(item.status) || hasValue(item.exitCode) || hasValue(item.success);
      if (callId === undefined || !hasOutput || !hasStatus) {
        ctx.omit(turnId, itemId, itemType, "missing_call_id");
        return;
      }
      const outText = hasValue(item.error) ? safeSerialize(item.error) : safeSerialize(item.output);
      const status =
        item.success === false || hasValue(item.error)
          ? "fatal"
          : mapToolStatus(item.status, item.exitCode);
      ctx.emitToolOutputOnce(callId, outText, status, ts);
      return;
    }

    case "plan": {
      ctx.omit(turnId, itemId, itemType, "no_plan_payload");
      return;
    }

    case "reasoning": {
      const summaryArr = Array.isArray(item.summary) ? item.summary : [];
      const contentArr = Array.isArray(item.content) ? item.content : [];
      const visibleParts = [...summaryArr, ...contentArr]
        .map((p) =>
          typeof p === "string" ? p : isRecord(p) && typeof p.text === "string" ? p.text : "",
        )
        .filter((s) => s !== "");
      const directText = nonEmptyStr(item.text);
      const combined = visibleParts.length > 0 ? visibleParts.join("\n") : directText;
      if (combined !== undefined && combined !== "") {
        ctx.records.push(stamp(thinkingMessage(combined), ts));
      } else {
        ctx.omit(turnId, itemId, itemType, "opaque_reasoning");
      }
      return;
    }

    case "commandExecution": {
      const callId = itemId ?? `cmd-${ctx.records.length}`;
      const argsObj: Record<string, unknown> = {
        ...(hasValue(item.command) ? { command: item.command } : {}),
        ...(hasValue(item.cwd) ? { cwd: item.cwd } : {}),
        ...(hasValue(item.commandActions) ? { commandActions: item.commandActions } : {}),
      };
      ctx.emitToolCall("command_execution", JSON.stringify(argsObj), callId, ts);
      const hasOutput =
        typeof item.aggregatedOutput === "string" ||
        typeof item.output === "string" ||
        typeof item.exitCode === "number";
      if (hasOutput && String(item.status ?? "completed") !== "inProgress") {
        const outputText =
          typeof item.aggregatedOutput === "string"
            ? item.aggregatedOutput
            : typeof item.output === "string"
              ? item.output
              : `exit_code=${String(item.exitCode)}`;
        ctx.emitToolOutputOnce(callId, outputText, mapToolStatus(item.status, item.exitCode), ts);
      }
      return;
    }

    case "fileChange": {
      const callId = itemId ?? `file-${ctx.records.length}`;
      const changes = Array.isArray(item.changes) ? item.changes : [];
      ctx.emitToolCall("file_change", JSON.stringify({ changes }), callId, ts);
      if (hasValue(item.status) && String(item.status) !== "inProgress") {
        const status = mapToolStatus(item.status);
        ctx.emitToolOutputOnce(
          callId,
          typeof item.summary === "string" ? item.summary : `file_change:${String(item.status)}`,
          status,
          ts,
        );
      }
      return;
    }

    case "mcpToolCall": {
      const callId = itemId ?? `mcp-${ctx.records.length}`;
      const server = nonEmptyStr(item.server) ?? "mcp";
      const tool = nonEmptyStr(item.tool) ?? "unknown";
      ctx.emitToolCall(`${server}.${tool}`, JSON.stringify(item.arguments ?? {}), callId, ts);
      if (
        (hasValue(item.result) || hasValue(item.error)) &&
        String(item.status ?? "completed") !== "inProgress"
      ) {
        const out = hasValue(item.error) ? safeSerialize(item.error) : safeSerialize(item.result);
        const status = hasValue(item.error) ? "fatal" : mapToolStatus(item.status ?? "completed");
        ctx.emitToolOutputOnce(callId, out, status, ts);
      }
      return;
    }

    case "dynamicToolCall": {
      const callId = itemId ?? `dyn-${ctx.records.length}`;
      const toolName = nonEmptyStr(item.tool) ?? nonEmptyStr(item.name) ?? "dynamic_tool";
      ctx.emitToolCall(toolName, JSON.stringify(item.arguments ?? {}), callId, ts);
      if (
        (hasValue(item.contentItems) || hasValue(item.output) || hasValue(item.error)) &&
        String(item.status ?? "completed") !== "inProgress"
      ) {
        const out = hasValue(item.error)
          ? safeSerialize(item.error)
          : safeSerialize(item.contentItems ?? item.output);
        const status =
          item.success === false || hasValue(item.error)
            ? "fatal"
            : mapToolStatus(item.status ?? "completed");
        ctx.emitToolOutputOnce(callId, out, status, ts);
      }
      return;
    }

    case "collabAgentToolCall": {
      const callId = itemId ?? `collab-${ctx.records.length}`;
      const toolName = nonEmptyStr(item.tool) ?? "collab_agent";
      ctx.emitToolCall(
        toolName,
        JSON.stringify({
          ...(hasValue(item.action) ? { action: item.action } : {}),
          ...(hasValue(item.prompt) ? { prompt: item.prompt } : {}),
          ...(hasValue(item.receiverThreadIds)
            ? { receiverThreadIds: item.receiverThreadIds }
            : {}),
        }),
        callId,
        ts,
      );
      const isCreation =
        item.action === "spawn" ||
        nonEmptyStr(item.spawnedThreadId) !== undefined ||
        nonEmptyStr(item.newThreadId) !== undefined ||
        toolName === "spawn_agent";
      if (isCreation) {
        const directChildId =
          nonEmptyStr(item.spawnedThreadId) ??
          nonEmptyStr(item.newThreadId) ??
          (Array.isArray(item.receiverThreadIds) && typeof item.receiverThreadIds[0] === "string"
            ? item.receiverThreadIds[0]
            : undefined);
        if (directChildId !== undefined && directChildId !== ctx.sessionId) {
          ctx.addChild(
            directChildId,
            "subagent",
            ts,
            nonEmptyStr(item.sourceId) ?? nonEmptyStr(item.source_id),
          );
        }
      }
      if (
        hasValue(item.status) &&
        String(item.status) !== "inProgress" &&
        (hasValue(item.agentsStates) || hasValue(item.result))
      ) {
        ctx.emitToolOutputOnce(
          callId,
          safeSerialize(item.agentsStates ?? item.result),
          mapToolStatus(item.status),
          ts,
        );
      }
      return;
    }

    case "subAgentActivity": {
      const directChildId =
        nonEmptyStr(item.childThreadId) ??
        nonEmptyStr(item.child_session_id) ??
        nonEmptyStr(item.threadId);
      const parentId = nonEmptyStr(item.parentThreadId) ?? nonEmptyStr(item.parent_session_id);
      const hasRelation =
        item.isDirectChild !== false &&
        (parentId === undefined || parentId === ctx.sessionId) &&
        directChildId !== undefined &&
        directChildId !== ctx.sessionId;
      if (!hasRelation) {
        ctx.omit(turnId, itemId, itemType, "missing_child_relation");
        return;
      }
      ctx.addChild(
        directChildId,
        "subagent",
        ts,
        nonEmptyStr(item.sourceId) ?? nonEmptyStr(item.source_id),
      );
      return;
    }

    case "webSearch": {
      const callId = itemId ?? `web-${ctx.records.length}`;
      ctx.emitToolCall(
        "web_search",
        JSON.stringify({
          ...(hasValue(item.query) ? { query: item.query } : {}),
          ...(hasValue(item.action) ? { action: item.action } : {}),
        }),
        callId,
        ts,
      );
      if (hasValue(item.results) && hasValue(item.status) && String(item.status) !== "inProgress") {
        ctx.emitToolOutputOnce(callId, safeSerialize(item.results), mapToolStatus(item.status), ts);
      }
      return;
    }

    case "imageView": {
      const callId = itemId ?? `imgview-${ctx.records.length}`;
      const source = nonEmptyStr(item.source) ?? nonEmptyStr(item.path) ?? "unknown";
      ctx.emitToolCall("image_view", JSON.stringify({ source }), callId, ts);
      if (hasValue(item.result) && hasValue(item.status) && String(item.status) !== "inProgress") {
        ctx.emitToolOutputOnce(callId, safeSerialize(item.result), mapToolStatus(item.status), ts);
      }
      return;
    }

    case "sleep": {
      ctx.omit(turnId, itemId, itemType, "no_sleep_payload");
      return;
    }

    case "imageGeneration": {
      const callId = itemId ?? `imggen-${ctx.records.length}`;
      ctx.emitToolCall(
        "image_generation",
        JSON.stringify({
          ...(hasValue(item.prompt) ? { prompt: item.prompt } : {}),
        }),
        callId,
        ts,
      );
      if (hasValue(item.status) && String(item.status) !== "inProgress") {
        const resultUrl = nonEmptyStr(item.result);
        const images: string[] = [];
        if (resultUrl !== undefined) {
          if (!resultUrl.toLowerCase().startsWith("data:image/")) {
            ctx.omit(turnId, itemId, itemType, "missing_media");
          } else if (Buffer.byteLength(resultUrl, "utf8") > MAX_GENERATED_IMAGE_BYTES) {
            ctx.omit(turnId, itemId, itemType, "oversized_image");
          } else {
            images.push(resultUrl);
          }
        }
        const summary =
          images.length > 0
            ? "image_generated"
            : hasValue(item.revisedPrompt)
              ? safeSerialize(item.revisedPrompt)
              : safeSerialize(item.status);
        ctx.emitToolOutputOnce(callId, summary, mapToolStatus(item.status), ts, images);
      }
      return;
    }

    case "enteredReviewMode":
    case "exitedReviewMode": {
      ctx.omit(turnId, itemId, itemType, "no_review_mode_payload");
      return;
    }

    case "contextCompaction": {
      const phase = nonEmptyStr(item.phase);
      const reason = nonEmptyStr(item.reason) as CompactionReason | undefined;
      const mode = nonEmptyStr(item.mode) as CompactionMode | undefined;
      const validReason = reason === "context" || reason === "turns" || reason === "manual";
      const validMode = mode === "summarize" || mode === "discard";
      if (!validReason || !validMode) {
        ctx.omit(turnId, itemId, itemType, "missing_compaction_fields");
        return;
      }
      if (
        phase === "begin" &&
        typeof item.context === "number" &&
        Number.isFinite(item.context) &&
        typeof item.turns === "number" &&
        Number.isFinite(item.turns)
      ) {
        ctx.records.push(
          stamp(
            compactionBegin({
              reason,
              mode,
              context: item.context,
              turns: item.turns,
            }),
            ts,
          ),
        );
        return;
      }
      const statusRaw = nonEmptyStr(item.status) as StopReason | undefined;
      if (phase === "end" && statusRaw !== undefined && VALID_STOP_REASONS.has(statusRaw)) {
        ctx.records.push(
          stamp(
            compactionEnd({
              reason,
              mode,
              status: statusRaw,
            }),
            ts,
          ),
        );
        return;
      }
      ctx.omit(turnId, itemId, itemType, "missing_compaction_fields");
      return;
    }

    default: {
      ctx.omit(turnId, itemId, itemType, "unknown_item_type");
    }
  }
}
