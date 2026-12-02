/**
 * Cross-provider wire projection for lossless in-session model switching and Trace replay
 * (PRFC-0043).
 *
 * Committed Trace records stay immutable on disk and in canonical engine memory. Before seeding
 * or driving a target LLM client, wire projection builds a non-mutating view over canonical
 * committed history and pending carry-over:
 *
 * - Turns whose origin `(provider, modelId)`, protocol connection, system prompt, and toolset
 *   prefix match the target pass native `thinking`, `inline_thinking`, `tool_call_id`, and
 *   `fidelity` through untouched; when any compatibility precondition cannot be established,
 *   opaque reasoning and `fidelity` are stripped.
 * - Foreign-origin (or prefix-invalidated) turns omit `thinking` and `inline_thinking`, strip
 *   `fidelity` from `text`, `tool_call`, and supported `inline_data`, drop foreign empty signed
 *   `text` stubs, and synthesize a minimal non-empty assistant `text` placeholder if an
 *   assistant turn would otherwise have zero serializable items.
 * - Uncommitted `thinking` segments inside foreign interrupted `[turn_aborted]` /
 *   `[turn_retried]` carry-over blocks are filtered structurally by attempt origin so partial
 *   reasoning never crosses model boundaries while user text stays untouched.
 * - Every `tool_call` and `tool_call_output` pair across committed history and pending
 *   carry-over passes through one deterministic, collision-free ID mapping: ID-paired targets
 *   normalize incompatible or `#n`-disambiguated IDs injectively to valid `[a-zA-Z0-9_-]{1,64}`
 *   identifiers without colliding with existing IDs, while name-paired targets preserve 1-to-1
 *   pairing across parallel calls.
 * - Unsupported `image_url`, `inline_data`, and `tool_call_output.images` media fold in memory
 *   to deterministic text notes when the target lacks vision or inline-data replay support.
 *
 * Pure and vendor-independent: zero model IDs, provider IDs, or vendor hostnames live here.
 */
import {
  buildTurnAbortedBlock,
  buildTurnRetriedBlock,
  transcribeText,
  transcribeThinking,
  transcribeToolCall,
  transcribeToolCallOutput,
  transcribeUserInput,
} from "@prismshadow/amsp/markers";
import { assistantText, isModelMessage, userText } from "@prismshadow/amsp/records";
import type {
  AmspRecord,
  CompleteModelPayload,
  ImageUrlPayload,
  InlineDataPayload,
  TextPayload,
  ThinkingPayload,
  ToolCallOutputPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import { stripToolCallIdSuffix } from "./tool-call-ids.js";

/** Origin model identity recorded for a committed Request span (or uncommitted carry-over turn). */
export interface TurnOriginIdentity {
  provider: string;
  modelId: string;
  /** Resolved protocol connection fingerprint (`clientType` + `baseUrl`), when verified. */
  connectionKey?: string;
  /** Effective system prompt active when the turn ran, when known. */
  systemPrompt?: string;
  /** Serialized tool definitions (`JSON.stringify(tools)`) active when the turn ran, when known. */
  toolsJson?: string;
  /** Zero-based model-span ordinal inside the open Trace shard (`0` = `session_meta`, `1+` = `session_update`). */
  spanIndex?: number;
  /** Zero-based committed `request_end("completed")` ordinal inside the open Trace shard. */
  requestIndex?: number;
}

/** Wire capabilities of the target LLM client, probed behaviorally without vendor names. */
export interface WireTargetCapabilities {
  provider: string;
  modelId: string;
  /** Resolved protocol connection fingerprint (`clientType` + `baseUrl`), when known. */
  connectionKey?: string;
  /** Effective system prompt active on the target context, when known. */
  systemPrompt?: string;
  /** Serialized tool definitions (`JSON.stringify(tools)`) active on the target context, when known. */
  toolsJson?: string;
  /** Whether the target model accepts image inputs (`image_url` and `tool_call_output.images`). */
  modelHasVision: boolean;
  /** Whether the target client can serialize `inline_data` records in history. */
  supportsInlineData: boolean;
  /**
   * How the target client pairs `tool_call` and `tool_call_output`:
   * - `"id"`: every call needs a distinct valid `[a-zA-Z0-9_-]{1,64}` identifier on the wire;
   * - `"name"`: legacy name-only pairing.
   */
  toolCallIdMode: "id" | "name";
}

export interface WireProjectionInput {
  /** Canonical committed history records, in chronological order. */
  history: readonly AmspRecord[];
  /** Index-aligned origin identity for each record in `history`. */
  historyOrigins?: readonly (TurnOriginIdentity | undefined)[];
  /** Pending carry-over records (including any synthesized pairing placeholders). */
  carryOver: readonly AmspRecord[];
  /** Index-aligned origin identity for each record in `carryOver`, when known. */
  carryOverOrigins?: readonly (TurnOriginIdentity | undefined)[];
  /** Target model and adapter capabilities. */
  target: WireTargetCapabilities;
}

export interface WireProjectionResult {
  history: AmspRecord[];
  carryOver: AmspRecord[];
  /** Raw and projected `tool_call_id`s to register in `ToolCallIdAllocator` so future live turns never collide. */
  usedToolCallIds: string[];
}

/** Structured representation of a synthetic `[turn_aborted]` or `[turn_retried]` message so foreign uncommitted reasoning is stripped structurally without touching user input. */
export interface SyntheticTurnAttempt {
  origin: TurnOriginIdentity | undefined;
  assistantSegments: AmspRecord[];
  toolCalls: AmspRecord<ToolCallPayload>[];
  toolOutputs: AmspRecord[];
}

export interface SyntheticTurnRecord {
  kind: "turn_aborted" | "turn_retried";
  /** Pre-rendered user/prior lines in chronological order (e.g. `transcribeUserInput(...)` or unwrapped external blocks). */
  prefixLines: string[];
  attempts: SyntheticTurnAttempt[];
  errorLine: string | null;
}

const syntheticTurnMeta = new WeakMap<AmspRecord, SyntheticTurnRecord>();

export function attachSyntheticTurnMeta(record: AmspRecord, meta: SyntheticTurnRecord): AmspRecord {
  syntheticTurnMeta.set(record, meta);
  return record;
}

export function getSyntheticTurnMeta(record: AmspRecord): SyntheticTurnRecord | undefined {
  return syntheticTurnMeta.get(record);
}

export function renderSyntheticTurnRecord(
  meta: SyntheticTurnRecord,
  opts?: {
    keepThinking?: (origin: TurnOriginIdentity | undefined) => boolean;
    mapToolCallId?: (rawId: string) => string;
  },
): string | null {
  const keepThinking = opts?.keepThinking ?? (() => true);
  const mapId = opts?.mapToolCallId ?? ((id: string) => id);
  const lines: string[] = [...meta.prefixLines];
  for (const attempt of meta.attempts) {
    const allowThinking = keepThinking(attempt.origin);
    for (const seg of attempt.assistantSegments) {
      const p = seg.payload as { type?: string };
      if (p.type === "thinking") {
        if (allowThinking) {
          lines.push(transcribeThinking((seg.payload as ThinkingPayload).thinking));
        }
      } else if (p.type === "text") {
        lines.push(transcribeText((seg.payload as TextPayload).text));
      }
    }
    for (const tc of attempt.toolCalls) {
      const p = tc.payload;
      lines.push(transcribeToolCall(p.name, mapId(p.tool_call_id), p.arguments));
    }
    for (const out of attempt.toolOutputs) {
      const p = out.payload as ToolCallOutputPayload;
      lines.push(
        transcribeToolCallOutput(mapId(p.tool_call_id), p.status ?? "completed", p.output),
      );
    }
  }
  if (meta.errorLine !== null) lines.push(meta.errorLine);
  if (meta.kind === "turn_retried") {
    return lines.length === 0 ? null : buildTurnRetriedBlock(lines);
  }
  return buildTurnAbortedBlock(lines);
}

/** Strips all uncommitted `thinking` segments from a synthetic `[turn_aborted]` / `[turn_retried]` record when handing text across a closing model switch. */
export function stripUncommittedThinkingFromRecord(record: AmspRecord): AmspRecord {
  const meta = syntheticTurnMeta.get(record);
  if (meta) {
    const strippedMeta: SyntheticTurnRecord = {
      ...meta,
      attempts: meta.attempts.map((a) => ({
        ...a,
        assistantSegments: a.assistantSegments.filter(
          (s) => (s.payload as { type?: string }).type !== "thinking",
        ),
      })),
    };
    const rendered = renderSyntheticTurnRecord(strippedMeta);
    if (rendered === null) return textRecordWithEnvelope(record, "user", "");
    const next = textRecordWithEnvelope(record, "user", rendered);
    syntheticTurnMeta.set(next, strippedMeta);
    return next;
  }
  return record;
}

/** Helper to transcribe raw user input text for `SyntheticTurnRecord.prefixLines`. */
export { transcribeUserInput };

/** Portable tool-call identifier grammar accepted across strict ID-paired protocols (<= 64 chars, no `#`). */
const VALID_WIRE_TOOL_CALL_ID = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_SANITIZED_BASE_LEN = 48;
const MAX_NOTE_URL_LEN = 512;

export const OMITTED_REASONING_PLACEHOLDER = "[reasoning omitted]";
export const OMITTED_TOOL_IMAGE_NOTE =
  "[image output omitted: the active model does not support image inputs.]";

/** Builds a canonical protocol connection key from resolved clientType and baseUrl. */
export function buildConnectionKey(opts: {
  clientType?: string | null | undefined;
  baseUrl?: string | null | undefined;
}): string {
  return `${opts.clientType ?? ""}\0${opts.baseUrl ?? ""}`;
}

/**
 * Whether a recorded turn origin is wire-compatible with `target` for native reasoning and
 * signature passthrough. When connection, system-prompt, or tool-prefix compatibility cannot be
 * established, returns `false` so opaque signatures and encrypted reasoning are stripped safely.
 */
export function isNativeTurnOrigin(
  origin: TurnOriginIdentity | undefined,
  target: WireTargetCapabilities,
): boolean {
  if (!origin) return false;
  if (origin.provider !== target.provider || origin.modelId !== target.modelId) return false;
  if (
    origin.connectionKey === undefined ||
    target.connectionKey === undefined ||
    origin.connectionKey !== target.connectionKey
  ) {
    return false;
  }
  if (
    target.systemPrompt !== undefined &&
    origin.systemPrompt !== undefined &&
    origin.systemPrompt !== target.systemPrompt
  ) {
    return false;
  }
  if (
    target.toolsJson !== undefined &&
    origin.toolsJson !== undefined &&
    origin.toolsJson !== target.toolsJson
  ) {
    return false;
  }
  return true;
}

function formatOmittedImageUrlNote(url: string): string {
  if (url.startsWith("data:")) {
    const semi = url.indexOf(";");
    const mime = semi > 5 ? url.slice(5, semi) : "image";
    return `[image omitted: the active model does not support image inputs (embedded ${mime} data URL).]`;
  }
  const shown = url.length > MAX_NOTE_URL_LEN ? `${url.slice(0, MAX_NOTE_URL_LEN)}…` : url;
  return `[image omitted: the active model does not support image inputs (${shown}).]`;
}

function formatOmittedInlineDataNote(mimeType: string): string {
  return `[inline media omitted: the active model cannot replay ${mimeType || "binary"} inline_data.]`;
}

function textRecordWithEnvelope(
  base: AmspRecord,
  role: "user" | "assistant",
  text: string,
): AmspRecord {
  const built = role === "user" ? userText(text) : assistantText(text);
  const sender = (base.payload as { sender?: "parent_agent" }).sender;
  return {
    ...built,
    timestamp: base.timestamp,
    ...(base.origin !== undefined ? { origin: base.origin } : {}),
    ...(role === "user" && sender !== undefined
      ? { payload: { ...(built.payload as TextPayload), sender } }
      : {}),
  };
}

function sanitizeIdBase(rawId: string): string {
  const stripped = rawId
    .replace(/[^a-zA-Z0-9_-]+/g, "_")
    .replace(/^_+/, "")
    .replace(/_+$/, "");
  const nonEmpty = stripped || "call";
  return nonEmpty.slice(0, MAX_SANITIZED_BASE_LEN);
}

/**
 * Builds one deterministic, collision-free `rawId -> wireId` bijection/mapping across both
 * committed `history` and `carryOver`.
 */
function buildToolCallIdMapper(
  entries: ReadonlyArray<{ msg: AmspRecord; native: boolean }>,
  mode: "id" | "name",
): { mapId: (rawId: string) => string; usedIds: string[] } {
  const callNameById = new Map<string, string>();
  const idNative = new Map<string, boolean>();
  const rawOrder: string[] = [];
  const seenRaw = new Set<string>();

  const recordRaw = (rawId: string, native: boolean, name?: string): void => {
    if (name !== undefined && !callNameById.has(rawId)) {
      callNameById.set(rawId, name);
    }
    if (!idNative.has(rawId)) {
      idNative.set(rawId, native);
    }
    if (!seenRaw.has(rawId)) {
      seenRaw.add(rawId);
      rawOrder.push(rawId);
    }
  };

  for (const { msg, native } of entries) {
    if (!isModelMessage(msg)) continue;
    const p = msg.payload;
    if (p.type === "tool_call") {
      recordRaw(p.tool_call_id, native, p.name);
    } else if (p.type === "tool_call_output") {
      recordRaw(p.tool_call_id, idNative.get(p.tool_call_id) ?? native);
    }
  }

  const usedSet = new Set<string>(rawOrder);

  if (mode === "name") {
    const mapped = new Map<string, string>();
    for (const rawId of rawOrder) {
      const native = idNative.get(rawId) === true;
      const wireId = native
        ? stripToolCallIdSuffix(rawId)
        : (callNameById.get(rawId) ?? stripToolCallIdSuffix(rawId));
      mapped.set(rawId, wireId);
      usedSet.add(wireId);
    }
    return {
      mapId: (rawId: string) =>
        mapped.get(rawId) ?? callNameById.get(rawId) ?? stripToolCallIdSuffix(rawId),
      usedIds: [...usedSet],
    };
  }

  // ID-paired mode: every distinct rawId maps injectively to a distinct valid wire ID without
  // colliding with any native or already-valid foreign ID anywhere in history + carryOver.
  const reserved = new Set<string>();
  for (const rawId of rawOrder) {
    const native = idNative.get(rawId) === true;
    if (native) {
      const stripped = stripToolCallIdSuffix(rawId);
      if (stripped) reserved.add(stripped);
    } else if (VALID_WIRE_TOOL_CALL_ID.test(rawId)) {
      reserved.add(rawId);
    }
  }

  const assigned = new Set<string>();
  const mapped = new Map<string, string>();

  const allocateFresh = (rawId: string): string => {
    const base = sanitizeIdBase(rawId);
    if (!reserved.has(base) && !assigned.has(base)) {
      assigned.add(base);
      return base;
    }
    for (let n = 2; ; n++) {
      const candidate = `${base}_${n}`;
      if (!reserved.has(candidate) && !assigned.has(candidate)) {
        assigned.add(candidate);
        return candidate;
      }
    }
  };

  for (const rawId of rawOrder) {
    const native = idNative.get(rawId) === true;
    let wireId: string;
    if (native) {
      const stripped = stripToolCallIdSuffix(rawId);
      if (stripped && !assigned.has(stripped)) {
        assigned.add(stripped);
        wireId = stripped;
      } else {
        wireId = allocateFresh(rawId);
      }
    } else if (VALID_WIRE_TOOL_CALL_ID.test(rawId) && !assigned.has(rawId)) {
      assigned.add(rawId);
      wireId = rawId;
    } else {
      wireId = allocateFresh(rawId);
    }
    mapped.set(rawId, wireId);
    usedSet.add(wireId);
  }

  return {
    mapId: (rawId: string) => {
      const existing = mapped.get(rawId);
      if (existing !== undefined) return existing;
      const fresh =
        VALID_WIRE_TOOL_CALL_ID.test(rawId) && !assigned.has(rawId)
          ? (assigned.add(rawId), rawId)
          : allocateFresh(rawId);
      mapped.set(rawId, fresh);
      usedSet.add(fresh);
      return fresh;
    },
    usedIds: [...usedSet],
  };
}

function stripRecordFidelity<T extends CompleteModelPayload>(
  msg: AmspRecord,
  payload: T,
): AmspRecord {
  if (!("fidelity" in payload) || payload.fidelity === undefined) return msg;
  const clone = { ...payload };
  delete (clone as { fidelity?: unknown }).fidelity;
  return { ...msg, payload: clone };
}

function projectSingleRecord(
  msg: AmspRecord,
  native: boolean,
  target: WireTargetCapabilities,
  mapId: (rawId: string) => string,
): AmspRecord | null {
  const payload = msg.payload as CompleteModelPayload;
  switch (payload.type) {
    case "thinking":
    case "inline_thinking":
      return native ? msg : null;

    case "image_url": {
      const img = payload as ImageUrlPayload;
      if (!target.modelHasVision) {
        return textRecordWithEnvelope(msg, "user", formatOmittedImageUrlNote(img.image_url));
      }
      return msg;
    }

    case "inline_data": {
      const inline = payload as InlineDataPayload;
      const isImage = inline.mime_type.toLowerCase().startsWith("image/");
      if (!target.supportsInlineData || (isImage && !target.modelHasVision)) {
        return textRecordWithEnvelope(
          msg,
          inline.role,
          formatOmittedInlineDataNote(inline.mime_type),
        );
      }
      return native ? msg : stripRecordFidelity(msg, inline);
    }

    case "text": {
      const txt = payload as TextPayload;
      if (txt.role === "user") {
        const structuredMeta = syntheticTurnMeta.get(msg);
        if (structuredMeta) {
          const rendered = renderSyntheticTurnRecord(structuredMeta, {
            keepThinking: (attemptOrigin) => isNativeTurnOrigin(attemptOrigin, target),
            mapToolCallId: mapId,
          });
          if (rendered === null) return null;
          if (rendered === txt.text && native) return msg;
          const next = textRecordWithEnvelope(msg, "user", rendered);
          syntheticTurnMeta.set(next, structuredMeta);
          return next;
        }
      }
      if (native) return msg;
      // Foreign signed empty text stubs lose their signature and become empty text blocks that
      // strict providers reject; drop them so assistant-turn placeholder synthesis handles any
      // turn left with zero items. Genuine user text is never edited by prefix heuristics: live
      // `[turn_aborted]` / `[turn_retried]` blocks carry structured `syntheticTurnMeta` above.
      if (txt.role === "assistant" && txt.text === "") return null;
      return stripRecordFidelity(msg, txt);
    }

    case "tool_call": {
      const tc = payload as ToolCallPayload;
      const mappedId = mapId(tc.tool_call_id);
      if (native) {
        if (mappedId === tc.tool_call_id) return msg;
        return { ...msg, payload: { ...tc, tool_call_id: mappedId } };
      }
      const { fidelity: _fidelity, ...rest } = tc;
      return { ...msg, payload: { ...rest, tool_call_id: mappedId } };
    }

    case "tool_call_output": {
      const out = payload as ToolCallOutputPayload;
      const mappedId = mapId(out.tool_call_id);
      const dropImages =
        !target.modelHasVision && Array.isArray(out.images) && out.images.length > 0;
      if (!dropImages && mappedId === out.tool_call_id) return msg;
      const { images: _images, ...rest } = out;
      const nextPayload: ToolCallOutputPayload = {
        ...rest,
        tool_call_id: mappedId,
        ...(dropImages
          ? { output: out.output ? out.output : OMITTED_TOOL_IMAGE_NOTE }
          : out.images !== undefined
            ? { images: out.images }
            : {}),
      };
      return { ...msg, payload: nextPayload };
    }

    default:
      return msg;
  }
}

/**
 * Projects a sequence of role-bearing `model_msg` records, synthesizing a minimal non-empty
 * assistant `text` placeholder if omitting foreign reasoning/empty items leaves an assistant
 * role-run with zero remaining serializable items.
 */
function projectSequence(
  entries: ReadonlyArray<{ msg: AmspRecord; native: boolean }>,
  target: WireTargetCapabilities,
  mapId: (rawId: string) => string,
  synthesizeEmptyAssistantPlaceholder: boolean,
): AmspRecord[] {
  const out: AmspRecord[] = [];
  let i = 0;
  while (i < entries.length) {
    const first = entries[i]!;
    const role = (first.msg.payload as { role?: string }).role;
    if (role !== "assistant") {
      const projected = projectSingleRecord(first.msg, first.native, target, mapId);
      if (projected !== null) out.push(projected);
      i += 1;
      continue;
    }
    // Group contiguous assistant records (one committed assistant turn in MMSP).
    const runStart = i;
    const projectedRun: AmspRecord[] = [];
    while (
      i < entries.length &&
      (entries[i]!.msg.payload as { role?: string }).role === "assistant"
    ) {
      const item = entries[i]!;
      const projected = projectSingleRecord(item.msg, item.native, target, mapId);
      if (projected !== null) projectedRun.push(projected);
      i += 1;
    }
    if (projectedRun.length > 0) {
      out.push(...projectedRun);
    } else if (synthesizeEmptyAssistantPlaceholder && i > runStart) {
      out.push(textRecordWithEnvelope(first.msg, "assistant", OMITTED_REASONING_PLACEHOLDER));
    }
  }
  return out;
}

/**
 * Projects canonical committed `history` and pending `carryOver` for `target` without mutating
 * any input record.
 */
export function projectWireMessages(input: WireProjectionInput): WireProjectionResult {
  const { history, historyOrigins, carryOver, carryOverOrigins, target } = input;

  const taggedHistory = history.map((msg, idx) => ({
    msg,
    native: isNativeTurnOrigin(historyOrigins?.[idx], target),
  }));
  const taggedCarry = carryOver.map((msg, idx) => ({
    msg,
    native: isNativeTurnOrigin(carryOverOrigins?.[idx], target),
  }));

  const { mapId, usedIds } = buildToolCallIdMapper(
    [...taggedHistory, ...taggedCarry],
    target.toolCallIdMode,
  );

  return {
    history: projectSequence(taggedHistory, target, mapId, true),
    carryOver: projectSequence(taggedCarry, target, mapId, false),
    usedToolCallIds: usedIds,
  };
}
