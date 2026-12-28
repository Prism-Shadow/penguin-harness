/**
 * GenerativeModel —— the SDK's LLM interface implementation.
 *
 * Responsibilities (protocol translation):
 *   1. Merge a group of records that **share the same role** into a single MMSP `UniMessage`;
 *   2. Issue the request via `AutoLLMClient.streamingResponseStateful` (stateful — MMSP
 *      maintains history internally), translating streamed `UniEvent`s back into records.
 *      MMSP streams every item as `.delta` fragments closed by its `.done` item, one item at a
 *      time, and ends the stream with one `stop` event; the translation is one to one:
 *        - a text / thinking / tool-call `.delta` → `partial_*` (a `start` before the item's
 *          first fragment, a `stop` when it ends);
 *        - a `.done` item → the full `model_msg` (thinking / text / tool_call);
 *        - the `stop` event → a `token_usage` event_msg, produced **only on normal
 *          completion** (observability/Token) and on a response cut off; a finish reason other
 *          than `stop` / `tool_call` makes the request `retryable` (`output_truncated` at the
 *          output cap) — still metered, but the turn MMSP had already recorded is taken back out
 *          of its history.
 *   3. Interruption/error handling: `finishInterrupted` closes the item still streaming and
 *      backfills its complete message, then the output ends — never leaking a malformed
 *      structure. This interface **never retries
 *      internally** — it only classifies, and `context_engine` owns the retry policy:
 *      `retryable` rides the engine's reconnect ladder, `fatal` stops the run.
 *      The split is an allowlist of certainty: only failures a retry provably cannot fix are
 *      `fatal` — a provider 4xx rejection (408/429 excluded, see
 *      `isFatalProviderRejection`), a credentials failure (`isAuthenticationError`), MMSP's
 *      fast-mode UnsupportedParameterError (`isFastModeUnsupportedError`), and input that
 *      fails to assemble into a request at all. Everything else — network/transport drops,
 *      timeouts, 429/5xx, MMSP's stream errors and truncated streams, and every
 *      unclassifiable error — ends `retryable`, with the concrete failure on `errorMessage`.
 *      User interruption ends with `aborted`.
 *
 * `context_engine` only consumes AMSP records; all Uni* protocol details are encapsulated here.
 * Docs: /docs/interfaces § "The built-in implementation: GenerativeModel".
 */
import { ThinkingLevel, UnsupportedParameterError } from "@prismshadow/mmsp";
import type {
  AutoLLMClient,
  ContentItem,
  TextDoneItem,
  ThinkingDoneItem,
  ToolCallDeltaItem,
  ToolCallDoneItem,
  ToolSchema,
  UniConfig,
  UniEvent,
  UniMessage,
  UsageMetadata,
  ModalityCounts as MmspModalityCounts,
} from "@prismshadow/mmsp";

import {
  addModalityCounts,
  addTokenCounts,
  assistantText,
  emptyModalityCounts,
  isAudioFileReference,
  emptyTokenCounts,
  isImageFileReference,
  partialText,
  partialThinking,
  partialToolCall,
  thinkingMessage,
  tokenCountsOf,
  tokenUsage,
  toolCall,
} from "@prismshadow/amsp/records";
import type {
  CompleteModelPayload,
  Fidelity,
  AmspRecord,
  ModalityCounts,
  TokenCounts,
  ThinkingPayload,
  ToolCallPayload,
} from "@prismshadow/amsp/records";
import type {
  GenerativeModelConfig,
  GenerativeModelParameters,
  LLMInterface,
  LLMOutcome,
  ThinkingLevelName,
  ToolDefinition,
} from "../interfaces/index.js";
import { LEFT_OUT_MESSAGE, markInterruptedToolCall } from "../interfaces/llm.js";
import { userAgent } from "../internal/version.js";
import { attributionHeaders } from "./app-attribution.js";
import { newAutoLLMClient } from "./model-client.js";
import { thinkingBoundToPrefix } from "./model-registry.js";
import type { AutoLLMClientOptions } from "./model-client.js";
import { ToolCallIdAllocator, stripToolCallIdSuffix } from "./tool-call-ids.js";
import { imageReferenceDataUrl, unavailableImageNote } from "./image-references.js";
import {
  AUDIO_NOT_SENT_NOTE,
  audioReferenceBytes,
  unavailableAudioNote,
} from "./audio-references.js";
import {
  approximateMessagesTokens,
  approximateTokens,
  DEFAULT_CONTEXT_WINDOW,
  effectiveMaxOutputTokens,
  resolveContextWindow,
} from "./context-limits.js";

// ---------------------------------------------------------------------------
// Pure conversion function: AmspRecord[] → a single UniMessage (unit-testable, no network)
// ---------------------------------------------------------------------------

/** Spread helper: attach `fidelity` only when it carries at least one key. */
function fidelityProp(fidelity?: Fidelity): { fidelity?: Fidelity } {
  return fidelity != null && Object.keys(fidelity).length > 0 ? { fidelity } : {};
}

/**
 * Maps a complete AmspRecord payload to an MMSP `ContentItem` — a message holds complete
 * items only, typed with the `.done` suffix. Only complete model_msg payloads are supported;
 * `partial_*` is an output-only protocol.
 */
function payloadToContentItem(
  payload: CompleteModelPayload,
  scratchpadDir?: string,
  audioInput = true,
): ContentItem {
  // The provider-fidelity payload is opaque and restored verbatim — some models require it
  // when history is replayed back (e.g. Claude thinking signatures, GPT-5 encrypted reasoning
  // and phase segmentation, the OpenAI-compatible reasoning field name); losing it would break
  // Session recovery.
  switch (payload.type) {
    case "text":
      return { type: "text.done", text: payload.text, ...fidelityProp(payload.fidelity) };
    case "image_url":
      return imageContentItem(payload.image_url, scratchpadDir);
    case "inline_data":
      if (isAudioFileReference(payload.data)) {
        return audioReferenceContentItem(
          payload.data,
          payload.mime_type,
          scratchpadDir,
          audioInput,
        );
      }
      return {
        type: "inline_data.done",
        data: Buffer.from(payload.data, "base64"),
        mime_type: payload.mime_type,
        ...fidelityProp(payload.fidelity),
      };
    case "inline_thinking":
      return {
        type: "inline_thinking.done",
        data: Buffer.from(payload.data, "base64"),
        mime_type: payload.mime_type,
        ...fidelityProp(payload.fidelity),
      };
    case "thinking":
      return {
        type: "thinking.done",
        thinking: payload.thinking,
        ...fidelityProp(payload.fidelity),
      };
    case "tool_call":
      return {
        type: "tool_call.done",
        name: payload.name,
        // Keep the original JSON, including whitespace and integers above Number.MAX_SAFE_INTEGER.
        arguments: payload.arguments || "{}",
        // On the way back, strip the uniqueness suffix to restore the provider's original id (see tool-call-ids.ts).
        tool_call_id: stripToolCallIdSuffix(payload.tool_call_id),
        ...fidelityProp(payload.fidelity),
      };
    case "tool_call_output":
      return {
        type: "tool_result.done",
        text: payload.output,
        // Images carried by the tool output (data URL array) → MMSP tool_result.images
        // (natively supported).
        ...(payload.images && payload.images.length > 0 ? { images: payload.images } : {}),
        // A provider that pairs by function name (Gemini generateContent) needs the original id back.
        tool_call_id: stripToolCallIdSuffix(payload.tool_call_id),
      };
    default: {
      // Exhaustiveness check: compile-time error when a new payload type is added.
      const _exhaustive: never = payload;
      throw new Error(
        `streamGenerate: unsupported message type: ${(_exhaustive as { type?: string }).type}`,
      );
    }
  }
}

/**
 * A user image as MMSP takes it. A `penguin-file:` reference is encoded here, at request
 * assembly, from the file it names in the Session scratchpad (memoized per file, so the same
 * image is the same bytes on every request — see image-references.ts); a file that is gone
 * becomes one line saying so, and the request goes out without it. Any other URL — http(s),
 * or an old Trace's inline data URL — goes as it is.
 */
function imageContentItem(url: string, scratchpadDir: string | undefined): ContentItem {
  if (!isImageFileReference(url)) return { type: "image_url.done", image_url: url };
  const dataUrl = scratchpadDir !== undefined ? imageReferenceDataUrl(scratchpadDir, url) : null;
  return dataUrl !== null
    ? { type: "image_url.done", image_url: dataUrl }
    : { type: "text.done", text: unavailableImageNote(url) };
}

/**
 * A user audio clip the Session recorded by reference (PRFC-0041), as MMSP takes it: the file's
 * bytes, read at request assembly and memoized per file (audio-references.ts). A file that is
 * gone, or a context whose model takes no audio, becomes one line saying so.
 */
function audioReferenceContentItem(
  data: string,
  mimeType: string,
  scratchpadDir: string | undefined,
  audioInput: boolean,
): ContentItem {
  if (!audioInput) return { type: "text.done", text: AUDIO_NOT_SENT_NOTE };
  const bytes = scratchpadDir !== undefined ? audioReferenceBytes(scratchpadDir, data) : null;
  return bytes !== null
    ? { type: "inline_data.done", data: bytes, mime_type: mimeType }
    : { type: "text.done", text: unavailableAudioNote(data) };
}

/**
 * Groups a replayed, complete AmspRecord history into a sequence of UniMessages by
 * **adjacent same-role** runs (used for the setHistory injection during Session recovery).
 * One committed turn = a group of user-side input + a group of
 * assistant output, matching exactly the adjacent user / assistant UniMessages in MMSP history.
 */
export function groupHistoryToUniMessages(
  history: AmspRecord[],
  scratchpadDir?: string,
  audioInput = true,
): UniMessage[] {
  const groups: AmspRecord[][] = [];
  let currentRole: string | null = null;
  for (const msg of history) {
    const role = (msg.payload as { role?: string }).role;
    if (role !== "user" && role !== "assistant") {
      throw new Error(`setHistory: unsupported message without role: ${JSON.stringify(msg.type)}`);
    }
    if (role !== currentRole) {
      groups.push([]);
      currentRole = role;
    }
    groups[groups.length - 1]!.push(msg);
  }
  return groups.map((group) => mergeRecordsToUniMessage(group, scratchpadDir, audioInput));
}

/**
 * Merges a group of records into **a single** UniMessage.
 *
 * Constraint: all messages in the array must share the same
 * role; the role of the first payload is used as the UniMessage's role (a tool_call_output
 * group has role "user"). Throws if roles are mixed.
 */
export function mergeRecordsToUniMessage(
  messages: AmspRecord[],
  scratchpadDir?: string,
  audioInput = true,
): UniMessage {
  if (messages.length === 0) {
    throw new Error("streamGenerate requires at least one input message");
  }

  const payloads = messages.map((m) => m.payload as CompleteModelPayload);
  // Each payload carries its own role (tool_call_output is fixed to "user"); take the first one's role.
  const role = payloads[0]!.role;

  const contentItems: ContentItem[] = [];
  for (const payload of payloads) {
    if (payload.role !== role) {
      throw new Error(
        "streamGenerate does not accept mixed roles: all messages merged into one UniMessage must share the same role",
      );
    }
    contentItems.push(payloadToContentItem(payload, scratchpadDir, audioInput));
  }

  return { role, content_items: contentItems };
}

// ---------------------------------------------------------------------------
// Token accounting (as defined by SKILL.md)
// ---------------------------------------------------------------------------

/**
 * Converts MMSP `UsageMetadata` into PenguinHarness `TokenCounts`.
 *
 * Conversion rules (MMSP UsageMetadata → the records' TokenCounts, a null bucket treated as
 * all zeros), modality by modality:
 *   - `cache_read  = cached_tokens` (input tokens served from cache hits);
 *   - `cache_write = prompt_tokens` (input tokens on a cache miss);
 *   - `output      = thoughts_tokens + response_tokens` (tool calls are only ever in response);
 *   - each sum is its bucket's Tokens (tool calls excluded), `total = cache_read + cache_write + output`.
 * That is, `input = cache_read + cache_write = cached_tokens + prompt_tokens`,
 * and `total = input + output` (consistent with SKILL.md's input/output accounting). The
 * breakdown rides along as `modalities` only when something is not text (see tokenCountsOf).
 */
export function usageToTokenCounts(usage: UsageMetadata): TokenCounts {
  // The five keys picked one by one: a key MMSP adds later is not written into every Trace.
  // Every bucket is a modality split: MMSP's `mmsp` client reads a remote server's older bare
  // counts as text itself (MMSP 0.6.1).
  const bucket = (c: MmspModalityCounts | null): ModalityCounts =>
    c === null
      ? emptyModalityCounts()
      : { text: c.text, image: c.image, video: c.video, audio: c.audio, tool: c.tool };
  return tokenCountsOf({
    cache_read: bucket(usage.cached_tokens),
    cache_write: bucket(usage.prompt_tokens),
    output: addModalityCounts(bucket(usage.thoughts_tokens), bucket(usage.response_tokens)),
  });
}

// ---------------------------------------------------------------------------
// Pure translator: UniEvent[] → AmspRecord[] (unit-testable, no network)
// ---------------------------------------------------------------------------

/** The item streaming now, from its first visible fragment: MMSP streams one item at a time. */
interface OpenItem {
  kind: "text" | "thinking" | "tool_call";
  startedAt?: string;
  /** What its fragments carried so far — all an interrupted stream leaves of it. */
  content: string;
  /** A tool call's name and its Session-unique id (a `#n` suffix when the provider's id was already taken). */
  name: string;
  toolCallId: string;
}

/** A `partial_*` message of the open item (a tool call's name rides on its `start` alone). */
function partial(open: OpenItem, eventType: "start" | "delta" | "stop", content = ""): AmspRecord {
  if (open.kind === "tool_call") {
    const name = eventType === "start" ? open.name : "";
    return partialToolCall({ eventType, name, arguments: content, toolCallId: open.toolCallId });
  }
  return (open.kind === "text" ? partialText : partialThinking)(eventType, content);
}

/**
 * Streaming translator. Feed `UniEvent`s one at a time into `pushEvent`, which yields the
 * records they stand for. MMSP's grammar does the aggregation — an item streams as
 * `.delta` fragments closed by its `.done` item, items never interleave, and one `stop` event
 * ends the stream — so the mapping is one to one:
 *
 *   - a `.delta` becomes a `partial_*` delta, behind a `start` on the item's first fragment;
 *   - a `.done` becomes the partial `stop` and the complete `model_msg`, read off the done
 *     item alone (the streamed fragments are never reconciled against it);
 *   - the `stop` event carries the request's usage and finish reason. No record carries the
 *     finish reason: a finish other than `stop` / `tool_call` makes the request `retryable`,
 *     which the request's `request_end` records with its code.
 *
 * Docs: /docs/amsp-records § "The streaming discipline".
 */
export class EventTranslator {
  /**
   * tool_call_id uniqueness registry. By default each translator creates its own (unit tests /
   * one-off translation); in production `GenerativeModel` injects a Session-level shared instance so
   * the uniqueness scope spans Requests and survives compaction rebuilds.
   */
  constructor(private readonly toolCallIds: ToolCallIdAllocator = new ToolCallIdAllocator()) {}

  private open: OpenItem | null = null;
  private stopSeen = false;
  /** The `stop` event's finish reason when it was not a normal one (`length`, `unknown`). */
  private cutBy: string | null = null;
  private requestTokens: TokenCounts = emptyTokenCounts();

  /** Consumes one UniEvent, yielding 0..n records. */
  *pushEvent(event: UniEvent): Generator<AmspRecord> {
    if (event.event_type === "stop") {
      this.stopSeen = true;
      if (event.usage_metadata) this.requestTokens = usageToTokenCounts(event.usage_metadata);
      // "length" and "unknown" mean the provider did not finish the response the normal way:
      // the response was cut off (see `truncatedBy`), retried rather than committed.
      const normal = event.finish_reason === "stop" || event.finish_reason === "tool_call";
      if (!normal) this.cutBy = event.finish_reason ?? "unknown";
      // Every item closes with its done item before the stop. One still open ends with the
      // response: a normal finish closes it as its done item would (the turn MMSP records holds
      // it), a cut-off closes it early.
      yield* this.closeOpen(!normal);
      return;
    }
    for (const item of event.content_items) {
      switch (item.type) {
        case "text.delta":
          yield* this.fragment("text", item.text);
          break;
        case "thinking.delta":
          yield* this.fragment("thinking", item.thinking);
          break;
        case "tool_call.delta":
          yield* this.fragment("tool_call", item.arguments, item);
          break;
        case "text.done":
        case "thinking.done":
        case "tool_call.done":
          yield* this.complete(item);
          break;
        // Other items (inline data, inline thinking, embeddings) are not model streaming
        // output here.
        default:
          break;
      }
    }
  }

  /**
   * Interruption finalization: even when interrupted or on error, the structure closes as
   * `start → delta → stop → complete message` — every streamed item has its complete record.
   * The item still streaming gets its partial `stop` and a complete message holding what had
   * arrived (a tool call's raw argument text, which may not parse). No later item of the
   * response follows it, and the request ends without `completed`: its `request_end` says how,
   * the model history never holds it, and the engine never dispatches a call closed this way.
   * Produces no `token_usage` (a cut-off request's comes after it): an interrupted Request
   * has no usage to report.
   */
  *finishInterrupted(): Generator<AmspRecord> {
    yield* this.closeOpen(true);
  }

  /**
   * Closes the open item from its fragments: its partial `stop`, then a complete message holding
   * what had arrived. `early` marks a tool call closed this way with `markInterruptedToolCall`,
   * so the engine never dispatches it.
   */
  private *closeOpen(early: boolean): Generator<AmspRecord> {
    const open = this.open;
    this.open = null;
    if (!open) return;
    if (open.kind === "text") {
      yield partial(open, "stop");
      yield assistantText(open.content);
    } else if (open.kind === "thinking") yield* this.closeWork(open, thinkingMessage(open.content));
    else {
      const { name, content, toolCallId } = open;
      const call = toolCall({ name, arguments: content, toolCallId });
      yield* this.closeWork(open, early ? markInterruptedToolCall(call) : call);
    }
  }

  /** Whether the `stop` event arrived: a fully delivered response. */
  get stopped(): boolean {
    return this.stopSeen;
  }

  /** The finish reason of a delivered response the provider did not finish normally (`length`, `unknown`), else null. */
  get truncatedBy(): string | null {
    return this.cutBy;
  }

  /** Token usage for this request (the `stop` event's). */
  getRequestTokens(): TokenCounts {
    return this.requestTokens;
  }

  /**
   * One fragment of the item streaming now. The item opens on its first visible fragment — a
   * call's name (which only its first fragment carries), or any text — so one that carries
   * only fidelity (a signature, encrypted reasoning) shows nothing on screen.
   */
  private *fragment(
    kind: OpenItem["kind"],
    content: string,
    call?: ToolCallDeltaItem,
  ): Generator<AmspRecord> {
    if (!this.open) {
      if (kind === "tool_call" ? !call?.name : !content) return;
      const toolCallId = call ? this.toolCallIds.allocate(call.tool_call_id) : "";
      this.open = { kind, content: "", name: call?.name ?? "", toolCallId };
      const start = partial(this.open, "start");
      this.open.startedAt = start.timestamp;
      yield start;
    }
    if (!content) return;
    this.open.content += content;
    yield partial(this.open, "delta", content);
  }

  /** A done item: the open item's partial `stop`, then the complete message read off the done item. */
  private *complete(
    done: TextDoneItem | ThinkingDoneItem | ToolCallDoneItem,
  ): Generator<AmspRecord> {
    const open = this.open;
    this.open = null;
    if (done.type === "tool_call.done") {
      const toolCallId = open?.toolCallId ?? this.toolCallIds.allocate(done.tool_call_id);
      const { name, arguments: args, fidelity } = done;
      yield* this.closeWork(
        open,
        toolCall({ name, arguments: args, toolCallId, ...fidelityProp(fidelity) }),
      );
    } else if (done.type === "text.done") {
      if (open) yield partial(open, "stop");
      yield assistantText(done.text, done.fidelity);
    } else {
      yield* this.closeWork(open, thinkingMessage(done.thinking, done.fidelity));
    }
  }

  /** Keep the observed work interval on the complete record: Trace omits partials. */
  private *closeWork(
    open: OpenItem | null,
    record: AmspRecord<ThinkingPayload | ToolCallPayload>,
  ): Generator<AmspRecord> {
    if (open) {
      const stop = partial(open, "stop");
      if (open.startedAt !== undefined) record.payload.started_at = open.startedAt;
      record.timestamp = stop.timestamp;
      yield stop;
    }
    yield record;
  }
}

/**
 * One-shot translation: folds a batch of UniEvents into an AmspRecord sequence (including
 * complete messages and token_usage). A pure function for easy unit testing; the live streaming
 * path is wired up by `GenerativeModel.streamGenerate`.
 *
 * @param events The event sequence
 * @param sessionTokensBefore The session's cumulative tokens before this translation (used to produce token_usage.session)
 * @returns `{ messages, requestTokens, sessionTokens }`
 */
export function translateEvents(
  events: UniEvent[],
  sessionTokensBefore: TokenCounts = emptyTokenCounts(),
): {
  messages: AmspRecord[];
  requestTokens: TokenCounts;
  sessionTokens: TokenCounts;
} {
  const translator = new EventTranslator();
  const out: AmspRecord[] = [];
  for (const event of events) {
    for (const msg of translator.pushEvent(event)) out.push(msg);
  }

  const requestTokens = translator.getRequestTokens();
  const sessionTokens = addTokenCounts(sessionTokensBefore, requestTokens);
  out.push(tokenUsage(sessionTokens, requestTokens));

  return { messages: out, requestTokens, sessionTokens };
}

// ---------------------------------------------------------------------------
// Retry policy
// ---------------------------------------------------------------------------

/**
 * A fuller error string than `err.message` for the LLM request outcome. Node's `fetch`
 * wraps the real transport failure as `TypeError: terminated` and puts the actual reason
 * on `err.cause` (a socket close, `ECONNRESET`, a provider stream abort, …); taking only
 * `.message` throws that away and leaves a bare, unactionable "terminated". This walks the
 * `cause` chain and appends each level's message and error `code`, so it surfaces as e.g.
 * "terminated: other side closed (UND_ERR_SOCKET)". Segments are de-duplicated and the
 * chain walk guards against cycles; a non-Error cause tail (string/number) is still kept.
 */
export function describeError(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const parts: string[] = [];
  const seen = new Set<unknown>();
  let cur: unknown = error;
  while (cur instanceof Error && !seen.has(cur)) {
    seen.add(cur);
    const code = (cur as { code?: unknown }).code;
    let piece = cur.message || cur.name;
    if (typeof code === "string" && code && !piece.includes(code)) piece = `${piece} (${code})`;
    if (piece && !parts.includes(piece)) parts.push(piece);
    cur = (cur as { cause?: unknown }).cause;
  }
  if (cur != null && !(cur instanceof Error)) {
    const tail = String(cur);
    if (tail && !parts.includes(tail)) parts.push(tail);
  }
  return parts.join(": ") || error.message || String(error);
}

/** The errors that mean "a response arrived and cannot be used": a JSON parse failure, and MMSP's own stream errors. */
const UNUSABLE_RESPONSE_ERRORS: ReadonlySet<string> = new Set([
  "SyntaxError",
  "ToolCallArgumentParseError",
  "EmptyResponseError",
  "StreamProtocolError",
]);

/**
 * Determines whether an error means the response was delivered but cannot be used:
 *
 * - a raw `SyntaxError` from `JSON.parse` on a response body;
 * - MMSP's stream errors, thrown in place of the item or the `stop` event they spoil:
 *   `ToolCallArgumentParseError` (streamed tool-call arguments are not a JSON object — e.g. a
 *   stream truncated mid-arguments), `EmptyResponseError` (a completed response carrying
 *   thinking only, which cannot be replayed) and `StreamProtocolError` (a client broke the
 *   stream grammar);
 * - a stream a server/proxy ended early but **cleanly**, leaving MMSP no usage or finish reason
 *   to close it with: a plain `Error` MMSP gives no type, matched by its message
 *   ("Streaming response ended without usage_metadata|finish_reason", @prismshadow/mmsp 0.5.0).
 *
 * In every case the turn was **not committed** to MMSP's history: an incomplete LLM Request,
 * which ends `retryable` and is handed to the engine to reconnect and retry. Judged by the
 * error's `name` (so cross-realm or reconstructed errors match too), down the `cause` chain.
 */
export function isUnusableResponseError(error: unknown): boolean {
  return anyInCauseChain(error, (level) => {
    const { name, message } = level as { name?: unknown; message?: unknown };
    return (
      UNUSABLE_RESPONSE_ERRORS.has(String(name)) ||
      String(message ?? "").startsWith("Streaming response ended without")
    );
  });
}

/** Credentials/authentication error codes and types (OpenAI-compatible bodies / SDK errors). */
const AUTH_CODES: ReadonlySet<string> = new Set([
  "invalid_api_key",
  "authentication_error",
  "unauthorized",
]);

/**
 * Walks the error's `cause` chain (cycle-safe, same approach as `describeError`) applying
 * `probe` to each level; true as soon as one level matches. Higher layers routinely wrap the
 * real failure (Node fetch puts the transport error on `cause`), so single-level checks miss it.
 */
function anyInCauseChain(error: unknown, probe: (level: object) => boolean): boolean {
  const seen = new Set<unknown>();
  let cur: unknown = error;
  while (cur != null && typeof cur === "object" && !seen.has(cur)) {
    seen.add(cur);
    if (probe(cur)) return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Provider error-code signals at one level of an error: `code` and `type` on the error
 * itself (the OpenAI SDK exposes the parsed body's code directly), plus the parsed body
 * under `error` — both the OpenAI shape (`err.error.code`) and the Anthropic SDK shape,
 * whose `error` property holds the whole response body (`err.error.error.code`). Auth
 * signals ride on `type` in some bodies, so both fields are collected.
 */
function providerSignals(level: object): string[] {
  const err = level as {
    code?: unknown;
    type?: unknown;
    error?: { code?: unknown; type?: unknown; error?: { code?: unknown; type?: unknown } };
  };
  const body = typeof err.error === "object" && err.error !== null ? err.error : undefined;
  const inner = typeof body?.error === "object" && body.error !== null ? body.error : undefined;
  const signals = [err.code, body?.code, inner?.code, err.type, body?.type, inner?.type];
  return signals.filter((v): v is string => typeof v === "string");
}

/**
 * Determines whether an error is a credentials/authentication failure — the one class an
 * in-run retry can never fix: the request keeps going out with the same dead credential.
 * Only the model REFERENCE is fixed at Session creation; the credential is read from the
 * current Project config whenever the Session loads, so the fix is updating that model's
 * API key (Models page) — after which the Session can continue — not retrying. Signals:
 * HTTP 401 (any), a known auth code/type (on the error, its `cause` chain, or the parsed
 * provider body), or the SDK error class name `AuthenticationError` (OpenAI / Anthropic
 * SDKs). Deliberately narrow and explicit — this detector is the ONLY thing that stops a
 * request from retrying, so nothing heuristic belongs in it: a bare 403 carries no
 * credential signal, classifies like any other failure, and rides the retry ladder.
 */
export function isAuthenticationError(error: unknown): boolean {
  return anyInCauseChain(error, (level) => {
    const err = level as { status?: unknown; statusCode?: unknown; name?: unknown };
    if (err.status === 401 || err.statusCode === 401) return true;
    if (providerSignals(level).some((c) => AUTH_CODES.has(c))) return true;
    const name = typeof err.name === "string" ? err.name : "";
    return name === "AuthenticationError" || level.constructor?.name === "AuthenticationError";
  });
}

/**
 * Determines whether an error is MMSP's `UnsupportedParameterError` for `fast_mode`:
 * clients without a fast tier (and claude5 on Bedrock / Claude 4.6 ids) reject the
 * parameter by throwing **before any network I/O**, so with the same frozen config the
 * failure is deterministic — retrying the identical request can never succeed. Deliberately
 * scoped to `parameter === "fast_mode"`: other UnsupportedParameterError sources keep the
 * default `retryable` classification (and the engine's ladder) unchanged. Judged by exception
 * type with a `name` fallback (covers cross-realm or deserialization-reconstructed errors,
 * same approach as isUnusableResponseError), probing down the `cause` chain.
 */
export function isFastModeUnsupportedError(error: unknown): boolean {
  return anyInCauseChain(error, (level) => {
    const err = level as { name?: unknown; parameter?: unknown };
    const isUnsupportedParameter =
      level instanceof UnsupportedParameterError || err.name === "UnsupportedParameterError";
    return isUnsupportedParameter && err.parameter === "fast_mode";
  });
}

/**
 * Actionable tail appended to a fast-mode rejection's error text: the raw MMSP message
 * says what is unsupported ("Kimi does not support fast mode."); this says where the switch
 * lives. Exported for the outcome-classification tests.
 */
export const FAST_MODE_UNSUPPORTED_GUIDANCE =
  "Fast mode is enabled for this model; turn it off in the model settings to use this model.";

/**
 * Whether any level of the error chain is an HTTP **429** — the provider's rate limit, or a
 * quota that is exhausted for now. The outcome stays `retryable` (a short burst is exactly
 * what the reconnect ladder is for), but it is classified apart from a transport drop: the
 * code is what lets a host tell "the wire blipped" from "this model has no quota left", and
 * act on the second.
 */
export function isRateLimitError(error: unknown): boolean {
  return anyInCauseChain(error, (level) => {
    const err = level as { status?: unknown; statusCode?: unknown };
    const status = typeof err.status === "number" ? err.status : err.statusCode;
    return status === 429;
  });
}

/**
 * What Anthropic's error says when a thinking block comes back behind something else than it was
 * written behind. It has no code of its own, and its documentation names this sentence, alone, as
 * the one to match: the rest of the message can change.
 */
const BOUND_THINKING_REFUSAL = "The block is bound to a different conversation";

/** 4xx statuses that refuse the request as sent (`rejected`); other definitive 4xx are `denied`. */
const REQUEST_REFUSAL_STATUSES: ReadonlySet<number> = new Set([400, 413, 415, 422]);

/**
 * The class of the definitive provider 4xx `isFatalProviderRejection` detects, or null: the
 * first level of the cause chain with one decides, by its status alone — never the wording.
 */
export function providerRejectionCode(error: unknown): "rejected" | "denied" | null {
  let code: "rejected" | "denied" | null = null;
  anyInCauseChain(error, (level) => {
    const err = level as { status?: unknown; statusCode?: unknown };
    const status = typeof err.status === "number" ? err.status : err.statusCode;
    if (typeof status !== "number" || status < 400 || status > 499) return false;
    if (status === 408 || status === 429) return false;
    code = REQUEST_REFUSAL_STATUSES.has(status) ? "rejected" : "denied";
    return true;
  });
  return code;
}

/**
 * Determines whether an error is a definitive provider rejection of the request itself —
 * the `fatal` detector for errored requests. Only an explicit HTTP client-error status
 * counts: 4xx minus 408 (request timeout) and 429 (rate limit), which are transient by
 * definition. Deliberately an allowlist of certainty, probed down the `cause` chain
 * (SDKs wrap the real response error): everything this misses stays `retryable`, because
 * retrying a genuinely fatal error costs one ladder and ends with the same message, while
 * refusing to retry a transient one destroys the turn. Authentication is checked
 * separately (`isAuthenticationError`) and first — a 401 is fatal through that path with
 * its more specific message handling.
 */
export function isFatalProviderRejection(error: unknown): boolean {
  return providerRejectionCode(error) !== null;
}

// ---------------------------------------------------------------------------
// GenerativeModel
// ---------------------------------------------------------------------------

/**
 * A stateful LLM object attached to a Session. MMSP's `streamingResponseStateful` maintains
 * conversation history internally; this class is only responsible for protocol translation
 * and token accounting. **It never retries internally** — retries are handled by
 * `context_engine`.
 */
export class GenerativeModel implements LLMInterface {
  private client: AutoLLMClient;
  private readonly clientOptions: Omit<AutoLLMClientOptions, "apiKey">;
  private currentApiKey: string | undefined;
  private readonly resolveApiKey: (() => Promise<string | undefined>) | undefined;
  private readonly uniConfig: UniConfig;
  /**
   * Construction-time default thinking level. Kept **out of the frozen uniConfig**: the
   * effective level is resolved per request (`params.thinkingLevel ?? default`), so a turn can
   * override it without rebuilding the model object — the thinking level is a per-turn
   * parameter, not a Session invariant. Public through `LLMInterface`: the engine reads it to
   * resolve, send and record each request's effective level itself; the fallback in
   * `requestConfig` still serves callers outside the engine (titles, the vision describer).
   */
  readonly defaultThinkingLevel: ThinkingLevelName | undefined;
  /** No thinking level goes on the wire, whatever the default or a request names. */
  readonly withholdsThinking: boolean;
  /** Streaming idle timeout (milliseconds); <= 0 disables it. A timeout is treated as needing reconnection. */
  private readonly requestTimeoutMs: number;
  /**
   * tool_call_id uniqueness registry (see tool-call-ids.ts): when a name-as-id provider (e.g. Gemini)
   * calls the same tool repeatedly, it assigns a `#n` suffix to later calls so engine pairing and the
   * frontend tool cards don't collide on id. Injected via config so it can be shared across the new
   * instance rebuilt on compaction; defaults to a fresh one.
   */
  private readonly toolCallIds: ToolCallIdAllocator;
  /** Configured output cap (`GenerativeModelConfig.maxTokens`); the per-request clamp derives the effective cap from it (see effectiveMaxTokens). */
  private readonly configuredMaxTokens: number | undefined;
  /** The model's own output limit (`GenerativeModelConfig.maxOutputTokens`); a third ceiling in the per-request clamp. */
  private readonly modelOutputCap: number | undefined;
  /** Model context window; `undefined` when unconfigured (or implausibly small, see resolveContextWindow) — the per-request clamp then reasons from DEFAULT_CONTEXT_WINDOW. */
  private readonly contextWindow: number | undefined;
  /**
   * Construction-time estimate of the fixed request prefix (system prompt + tool schemas):
   * the prefix is part of every request but never part of `newMessages`. Seeds
   * `lastRequestTotal`, and re-seeds it in `setHistory`.
   */
  readonly baseInputTokens: number;
  /** See `LLMInterface.thinkingBoundToPrefix`. */
  readonly thinkingBoundToPrefix: boolean;
  /**
   * The current context's size: the most recent completed request's real
   * `token_usage.request.total` once one exists (a measured total always includes the
   * prefix, so it can only refine the seed upward from real data; providers stripping
   * historical thinking only make it an overestimate, the safe direction), the
   * `baseInputTokens` seed before that, plus the replayed-history estimate after
   * `setHistory`. The next request's input is this figure plus the newly appended
   * messages.
   */
  private lastRequestTotal: number;
  /** Last hard-clamped cap already warned about on stderr (dedupe: retries reuse the same estimate and would repeat the identical line). */
  private lastWarnedCap: number | undefined;
  /** The Session scratchpad a `penguin-file:` image reference is resolved in (`GenerativeModelConfig.scratchpadDir`). */
  private readonly scratchpadDir: string | undefined;
  /** Whether this model takes audio input (`GenerativeModelConfig.audioInput`). */
  private readonly audioInput: boolean;

  constructor(config: GenerativeModelConfig) {
    // Omit apiKey / baseUrl when undefined, letting MMSP read them from environment
    // variables. clientType determines which protocol to speak (`openai-chat` means OpenAI
    // Chat Completions compatible; the bare `openai` spelling is a deprecated upstream alias);
    // when omitted, MMSP infers it from model_id, so it only needs to be specified
    // explicitly for custom-named models. `defaultHeaders` goes on every request the routed
    // client makes. It names PenguinHarness in the User-Agent, which each provider SDK lets
    // replace its own; the name is spelled `User-Agent` exactly, because the Gemini SDK
    // merges these into its own defaults as a plain object, where `user-agent` would sit
    // beside its `User-Agent` and both values would go out joined. It also carries the app
    // attribution the configured endpoint reads (see attributionHeaders), and an endpoint with
    // no attribution scheme gets nothing beyond the User-Agent. The Session's id rides along
    // for the schemes that name the conversation rather than the app; without one,
    // attributionHeaders mints a fresh id. Computed once and kept in clientOptions, so every
    // request of this instance — across a rotated credential too — names the same
    // conversation.
    this.clientOptions = {
      model: config.modelId,
      ...(config.baseUrl !== undefined ? { baseUrl: config.baseUrl } : {}),
      ...(config.clientType !== undefined ? { clientType: config.clientType } : {}),
      defaultHeaders: {
        "User-Agent": userAgent(),
        ...attributionHeaders(config.baseUrl, config.sessionId),
      },
    };
    this.currentApiKey = config.apiKey;
    this.resolveApiKey = config.resolveApiKey;
    // MMSP refuses a keyless base URL its client's environment key may not go to here, at
    // construction; newAutoLLMClient words that refusal as a ModelCredentialError.
    this.client = newAutoLLMClient(
      {
        ...this.clientOptions,
        ...(this.currentApiKey !== undefined ? { apiKey: this.currentApiKey } : {}),
      },
      config.modelId,
    );

    this.uniConfig = buildUniConfig(config);
    this.thinkingBoundToPrefix = thinkingBoundToPrefix(config.modelId, config.clientType);
    this.defaultThinkingLevel = config.thinkingLevel;
    this.withholdsThinking = config.withholdThinking === true;
    this.requestTimeoutMs = config.requestTimeoutMs ?? 600000;
    this.toolCallIds = config.toolCallIds ?? new ToolCallIdAllocator();
    this.scratchpadDir = config.scratchpadDir;
    this.audioInput = config.audioInput ?? true;
    this.configuredMaxTokens = config.maxTokens;
    this.modelOutputCap = config.maxOutputTokens;
    this.contextWindow = resolveContextWindow(config.contextWindow);
    this.baseInputTokens =
      approximateTokens(config.systemPrompt ?? "") +
      approximateTokens(JSON.stringify(this.uniConfig.tools ?? []));
    this.lastRequestTotal = this.baseInputTokens;
  }

  /**
   * The last resort for a model that binds its thinking to what stood before it: when it refuses
   * the history for just that, the history goes on without its thinking and the request is sent
   * once more. True when there was some to leave out, so a second refusal is final.
   */
  private dropRefusedThinking(error: unknown): boolean {
    if (!this.thinkingBoundToPrefix || providerRejectionCode(error) !== "rejected") return false;
    if (!describeError(error).includes(BOUND_THINKING_REFUSAL)) return false;
    const isThinking = ({ type }: ContentItem): boolean =>
      type === "thinking.done" || type === "inline_thinking.done";
    const history = this.client.getHistory();
    if (!history.some((message) => message.content_items.some(isThinking))) return false;
    this.client.setHistory(
      history.map((message) => {
        const rest = message.content_items.filter((item) => !isThinking(item));
        const left: ContentItem = { type: "text.done", text: LEFT_OUT_MESSAGE };
        return { ...message, content_items: rest.length > 0 ? rest : [left] };
      }),
    );
    process.stderr.write(
      "[penguin] the provider refused the thinking of earlier turns; sent again without it.\n",
    );
    return true;
  }

  /** Swap a rotated credential into MMSP without losing its stateful conversation. */
  private async refreshApiKey(): Promise<void> {
    if (this.resolveApiKey === undefined) return;
    const nextApiKey = await this.resolveApiKey();
    if (nextApiKey === undefined || nextApiKey === this.currentApiKey) return;
    const history = this.client.getHistory();
    const next = newAutoLLMClient(
      { ...this.clientOptions, apiKey: nextApiKey },
      this.clientOptions.model,
    );
    if (history.length > 0) next.setHistory(history);
    this.client = next;
    this.currentApiKey = nextApiKey;
  }

  /**
   * The UniConfig for one request: the shared frozen config plus this request's effective
   * thinking level (per-request override, else the construction-time default; neither → the
   * key stays off the wire, preserving the provider default) and this request's effective
   * output cap (the window-derived clamp below; equal to the configured cap for big-window
   * models, so the frozen value goes out unchanged).
   */
  private requestConfig(
    override: ThinkingLevelName | undefined,
    newMessages: AmspRecord[],
  ): UniConfig {
    const thinking = this.withholdsThinking
      ? undefined
      : mapThinkingLevel(override ?? this.defaultThinkingLevel);
    const maxTokens = this.effectiveMaxTokens(newMessages);
    let cfg = this.uniConfig;
    if (thinking !== undefined) cfg = { ...cfg, thinking_level: thinking };
    if (maxTokens !== undefined && maxTokens !== this.uniConfig.max_tokens) {
      cfg = { ...cfg, max_tokens: maxTokens };
    }
    return cfg;
  }

  /**
   * Per-request output cap: `min(configured max_tokens, the model's own output cap,
   * context_window − estimated input − safety margin)`, the window term floored — recomputed for every request (compaction requests included:
   * they run through the same path, exactly when the context is largest) from the freshest
   * input knowledge this object has: the last completed request's real `token_usage` total
   * plus a character-heuristic estimate of the newly appended messages (no tokenizer;
   * see context-limits.ts). Fixes issue #218: a fixed cap (then the seeded 32000) that ignored
   * the input made every request to a small-window model (e.g. a 32k vLLM) fail provider
   * validation with a non-retryable 400.
   *
   * Interplay with compaction: the engine's compaction threshold is derived at
   * `context_window − compactionReserve(window)` (see effectiveMaxContextLength), so under normal
   * operation the context is summarized before the remaining window ever nears the
   * MIN_OUTPUT_TOKENS floor; the floor only binds when compaction is disabled or the window
   * is misconfigured, where a deterministic small cap beats a provider rejection.
   * `undefined` = no positive cap configured: the key stays off the wire and the provider's
   * own remaining-window default applies (the existing `-1` contract). Without a configured
   * `contextWindow` the window term uses the assumed DEFAULT_CONTEXT_WINDOW (see
   * effectiveMaxOutputTokens).
   *
   * A hard clamp — the window term dropping the cap below half of the smaller of the
   * configured cap and the model's own (the model's cap binding is the normal state, not
   * news) — is announced once per distinct value on stderr with the numbers involved, so a
   * shaved `max_tokens` is diagnosable from the log instead of surfacing only as an opaque
   * failed/short turn.
   */
  private effectiveMaxTokens(newMessages: AmspRecord[]): number | undefined {
    const estimatedInput = this.lastRequestTotal + approximateMessagesTokens(newMessages);
    const derived = effectiveMaxOutputTokens(
      this.configuredMaxTokens,
      this.contextWindow,
      estimatedInput,
      this.modelOutputCap,
    );
    // The ceiling the window term is measured against: same rule as effectiveMaxOutputTokens.
    const ceiling =
      derived === undefined
        ? undefined
        : effectiveMaxOutputTokens(this.configuredMaxTokens, Infinity, 0, this.modelOutputCap);
    if (
      derived !== undefined &&
      ceiling !== undefined &&
      derived < ceiling / 2 &&
      derived !== this.lastWarnedCap
    ) {
      this.lastWarnedCap = derived;
      const window =
        this.contextWindow !== undefined
          ? `context_window ${this.contextWindow}`
          : `assumed context_window ${DEFAULT_CONTEXT_WINDOW}`;
      process.stderr.write(
        `[penguin] output cap clamped hard: max_tokens ${ceiling} -> ${derived} ` +
          `(${window}, estimated input ${estimatedInput})\n`,
      );
    }
    return derived;
  }

  /**
   * Streaming generation (a single attempt, no internal retry). Merges
   * `params.newMessages` into one UniMessage to issue a stateful request, translating streamed
   * UniEvents into records.
   *
   * **Never throws to `context_engine`**: whether it ends normally or is interrupted/errors out,
   * every `partial_*` segment is closed as `start → delta → stop → complete message`, and the
   * terminal state is then returned as `LLMOutcome`:
   *   - **Normal completion**: the `stop` event closed every item; `token_usage` is produced
   *     (only in this case) → `completed`;
   *   - **Cut off**: the `stop` event arrived with a finish reason other than `stop` /
   *     `tool_call`: the turn MMSP recorded is removed from its history, its `token_usage` is
   *     produced (the provider billed it) → `retryable`, coded `output_truncated` for `length`
   *     (the output cap) and `malformed` for a finish reason MMSP does not map, with an
   *     `errorMessage` naming it — retried on the ladder like any other `retryable`;
   *   - **User interruption**: `finishInterrupted()` closes out, produces no usage →
   *     `aborted`;
   *   - **Fatal failure** — a definitive provider 4xx rejection (`isFatalProviderRejection`),
   *     a credentials failure (`isAuthenticationError`), a fast-mode rejection
   *     (`isFastModeUnsupportedError`, thrown deterministically before any network I/O when
   *     this config enables `fast_mode` on a model without a fast tier), or input that never
   *     assembled into a request: `finishInterrupted()` closes out, produces no usage
   *     → `fatal` (carrying `errorMessage`), which the engine stops the run on instead of
   *     retrying — the identical request can never succeed, so the ladder would only delay
   *     the actionable message. The engine answers a `rejected` request itself where it can:
   *     an input that holds images is retried with the images replaced (`image_rejected`),
   *     and a context that has completed a turn is handed off to a new one;
   *   - **Every other failure** — idle timeout, network/transport drops, 408/429/5xx,
   *     MMSP parse errors and truncated streams, and anything unclassifiable:
   *     `finishInterrupted()` closes out, produces no usage → `retryable`
   *     (carrying `errorMessage` when a concrete error was caught), reconnected by
   *     `context_engine` within the same run. Unclassifiable errors stay retryable on
   *     purpose: the fatal detector is an allowlist, and a gateway phrasing a transient
   *     fault its own way must keep its retries.
   *
   * Timeout detection: the idle timer resets on every event received; once idle exceeds
   * `requestTimeoutMs`, the underlying stream is aborted and handled as needing reconnection
   * (merged with user interruption into a single internal AbortController).
   */
  async *streamGenerate(params: GenerativeModelParameters): AsyncGenerator<AmspRecord, LLMOutcome> {
    const userSignal = params.signal;

    // Already interrupted before issuing: no streaming segment has been opened, so nothing to close out.
    if (userSignal?.aborted) return { status: "aborted" };

    // Input merging is placed inside a guarded block: build failures such as empty input /
    // mixed roles / argument JSON collapse to a fatal outcome — the same input can never
    // assemble on a retry, so burning the reconnect ladder would only delay the message —
    // and never throw to context_engine.
    let uniMessage: UniMessage;
    try {
      uniMessage = mergeRecordsToUniMessage(
        params.newMessages,
        this.scratchpadDir,
        this.audioInput,
      );
    } catch (err) {
      return { status: "fatal", errorCode: "invalid_input", errorMessage: describeError(err) };
    }

    const translator = new EventTranslator(this.toolCallIds);

    // Merges "user interruption" and "idle timeout" into a single internal AbortController: either triggering aborts the underlying stream.
    const ac = new AbortController();
    const onUserAbort = (): void => ac.abort();
    userSignal?.addEventListener("abort", onUserAbort, { once: true });

    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const clearTimer = (): void => {
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    const armTimer = (): void => {
      if (this.requestTimeoutMs <= 0) return; // Timeout disabled
      clearTimer();
      timer = setTimeout(() => {
        timedOut = true;
        ac.abort();
      }, this.requestTimeoutMs);
    };

    /**
     * Settles as soon as the run must stop, whatever upstream is doing: the user aborted, or
     * the idle timer fired (both go through `ac`). `it.next()` is raced against this because
     * an upstream that does not honour its AbortSignal leaves that promise pending **forever**
     * — and once `ac` is aborted the idle timer's own `ac.abort()` is a no-op, so nothing is
     * left to unwedge the loop. Observed against Kimi: pressing Stop mid-request left the
     * Session running with no way to send, compact or interrupt it again, short of a restart.
     *
     * The pre-loop `userSignal?.aborted` check below covers the *other* half of this (aborting
     * while suspended at a `yield`); it cannot help here, since the loop never gets back to it.
     */
    const STOPPED = Symbol("stopped");
    const stopped: Promise<typeof STOPPED> = new Promise((resolve) => {
      if (ac.signal.aborted) {
        resolve(STOPPED);
        return;
      }
      ac.signal.addEventListener("abort", () => resolve(STOPPED), { once: true });
    });

    // Terminal-state classification: retryable (transport/parse failures) / fatal (definitive
    // rejections) / aborted (user). null means it ended normally.
    let outcome: LLMOutcome | null = null;
    // The stateful history's length before this request: a response cut off is cut back to it.
    let historyLength = 0;
    let it: AsyncIterator<UniEvent> | undefined;
    const send = (): AsyncIterator<UniEvent> =>
      this.openStream(
        uniMessage,
        ac.signal,
        this.requestConfig(params.thinkingLevel, params.newMessages),
      )[Symbol.asyncIterator]();
    try {
      await this.refreshApiKey();
      historyLength = this.client.getHistory().length;
      it = send();
      for (;;) {
        // The interruption check must happen **before pulling from upstream**: the user may
        // interrupt while this generator is suspended at the `yield` below (the typical case —
        // the engine is blocked on `await approve(tc)` waiting for human approval). By then,
        // onUserAbort has already called `ac.abort()`, cutting off the upstream stream; when the
        // consumer pulls again and we come back here to call `it.next()` on an **already-aborted
        // stream**, that promise will never settle. The idle timer can't save us either: once it
        // fires, it just calls `ac.abort()` again (already aborted, a no-op), and the pending
        // `it.next()` still hangs forever. The consequence is that `run` never closes out and the
        // Session stays stuck running forever — after interruption, it can neither send messages
        // nor compact.
        if (userSignal?.aborted) {
          outcome = { status: "aborted" };
          break;
        }
        // Timing runs **only while waiting on an upstream event** (excluding consumer/yield
        // time), measuring upstream idleness — this avoids a slow consumer (e.g. a slow Trace
        // sink) falsely triggering the timeout.
        armTimer();
        let res: IteratorResult<UniEvent> | typeof STOPPED;
        try {
          res = await Promise.race([it.next(), stopped]);
        } catch (error) {
          if (ac.signal.aborted || !this.dropRefusedThinking(error)) throw error;
          it = send();
          continue;
        } finally {
          clearTimer();
        }
        if (res === STOPPED) {
          // Upstream never settled after the abort. Cleanup below is best effort and does
          // not wait on a stream that may also ignore return(). Classify by trigger.
          outcome = userSignal?.aborted
            ? { status: "aborted" }
            : { status: "retryable", errorCode: "timeout" };
          break;
        }
        if (res.done) break;
        // `stop` is always the last event, and MMSP committed the turn to its history before
        // yielding it: with that event in hand the request is complete, whatever the abort
        // signal says.
        if (userSignal?.aborted && res.value.event_type !== "stop") {
          outcome = { status: "aborted" };
          break;
        }
        for (const msg of translator.pushEvent(res.value)) yield msg;
        if (translator.stopped) break;
      }
    } catch (error) {
      const rejection = providerRejectionCode(error);
      // User interruption **takes priority**: even if the idle timer fires at the same time,
      // it's classified as aborted (user intent outweighs a coincidental timeout).
      if (userSignal?.aborted) {
        outcome = { status: "aborted" };
      } else if (timedOut) {
        outcome = { status: "retryable", errorCode: "timeout" }; // Idle timeout -> needs reconnection
      } else if (isUnusableResponseError(error)) {
        // An unusable response, or a cleanly truncated stream (MMSP had no usage or finish
        // reason to close it with): both are an incomplete LLM Request — the turn was never
        // committed, so the engine reconnects and retries. Checked before the fatal
        // detectors: these carry no HTTP status, but the explicit branch keeps the message
        // and the intent readable.
        outcome = {
          status: "retryable",
          errorCode: "malformed",
          errorMessage: describeError(error),
        };
      } else if (isAuthenticationError(error)) {
        // Credentials failure: fatal — no retry can turn a rejected credential into a
        // working one. The errorMessage tells the user to update this model's API key
        // (only the model reference is fixed at Session creation; the credential is read
        // from the current Project config on load), after which the Session continues.
        outcome = { status: "fatal", errorCode: "auth", errorMessage: describeError(error) };
      } else if (this.uniConfig.fast_mode === true && isFastModeUnsupportedError(error)) {
        // Fast mode rejected by a model without a fast tier: MMSP throws its
        // UnsupportedParameterError before any network I/O, so with this object's frozen
        // config the failure is deterministic — fatal, so the engine surfaces the message
        // immediately instead of burning the reconnect ladder on a request that can never
        // succeed. The guard on our own config keeps the special case honest: without
        // fast_mode on the wire this error cannot be ours to explain.
        outcome = {
          status: "fatal",
          errorCode: "unsupported",
          errorMessage: `${describeError(error)} ${FAST_MODE_UNSUPPORTED_GUIDANCE}`,
        };
      } else if (rejection !== null) {
        // A definitive provider 4xx rejection (408/429 excluded): the identical request
        // fails identically on every retry, so stop now with the provider's own message.
        // What a `rejected` request carried (an image, a context that has grown) is the
        // engine's knowledge, and it decides from that what to send next.
        outcome = { status: "fatal", errorCode: rejection, errorMessage: describeError(error) };
      } else if ((error as { name?: string })?.name === "AbortError") {
        outcome = { status: "aborted" }; // Fallback: an unexpected abort (neither timeout nor user)
      } else if (isRateLimitError(error)) {
        // A 429: the provider's rate limit, or a quota with nothing left in it. Retryable
        // like a transport drop — the ladder may well outlast a burst — but classified
        // apart, because a host that has somewhere else to run the Session can tell the two
        // apart and move it.
        outcome = {
          status: "retryable",
          errorCode: "rate_limited",
          errorMessage: describeError(error),
        };
      } else {
        // Everything else — network/transport drops, 5xx, and anything unclassifiable —
        // retries on the engine's ladder. The detail rides on the outcome so observability
        // (request_end -> the Cost center's errors panel) shows the real reason behind a
        // retried request.
        outcome = { status: "retryable", errorCode: "network", errorMessage: describeError(error) };
      }
    } finally {
      clearTimer();
      userSignal?.removeEventListener("abort", onUserAbort);
      // Leaving before the stop (at a yield, on an error, or abandoning an upstream that never
      // settled) must cancel generation, even without a caller-owned signal, and close the
      // upstream iterator to release it. Once the stop arrived nothing is cancelled: the turn
      // is committed and billed, and the transport may still be reading the stream's end
      // (MMSP yields the stop before `[DONE]`); closing it here would drop the connection.
      if (!translator.stopped) {
        ac.abort();
        // Do not let a broken or unresponsive cleanup replace the outcome or hold it open.
        try {
          void Promise.resolve(it?.return?.()).catch(() => undefined);
        } catch {
          // A synchronous cleanup failure is no more authoritative than a rejected promise.
        }
      }
    }

    // Defensive: a stream that ended without its `stop` event and without throwing — an
    // upstream answering an abort with a graceful end — was never committed, and must not be
    // misjudged as completed (priority matches the catch classification: user interruption >
    // timeout). The opposite mistake is ruled out above: once `stop` arrived the turn is in
    // MMSP's history, and treating it as aborted would have the engine flatten an
    // already-committed tool_use turn, leaving every later request rejected as an unanswered
    // tool_use (400) with no fix-up path that reaches the LLM history.
    if (!outcome && !translator.stopped) {
      if (userSignal?.aborted) outcome = { status: "aborted" };
      else if (timedOut) outcome = { status: "retryable", errorCode: "timeout" };
      else {
        outcome = {
          status: "retryable",
          errorCode: "malformed",
          errorMessage: "The response stream ended without a stop event.",
        };
      }
    }

    if (outcome) {
      // Interrupted/errored: close the item still streaming, producing no token_usage.
      for (const msg of translator.finishInterrupted()) yield msg;
      return outcome;
    }

    // Delivered whole but not finished the normal way (the output cap, or a finish reason MMSP
    // does not map): MMSP recorded the turn before yielding its stop, so it is taken back out —
    // only a completed request may enter the history, and the context size stays. The provider
    // billed the attempt and reported its usage, so its token_usage goes out like any finished
    // request's.
    const cutBy = translator.truncatedBy;
    if (cutBy !== null) {
      const history = this.client.getHistory();
      if (history.length > historyLength) this.client.setHistory(history.slice(0, historyLength));
      const cutTokens = translator.getRequestTokens();
      yield tokenUsage(cutTokens, cutTokens);
      return cutBy === "length"
        ? {
            status: "retryable",
            errorCode: "output_truncated",
            errorMessage: "the response stopped at the output limit (finish_reason: length)",
          }
        : {
            status: "retryable",
            errorCode: "malformed",
            errorMessage: `the response ended without a normal finish (finish_reason: ${cutBy})`,
          };
    }

    // Normal completion: the `stop` event closed every item; produce token_usage.
    const requestTokens = translator.getRequestTokens();
    // The provider-measured context size, feeding the next request's output-cap clamp
    // (see effectiveMaxTokens). Only a completed request updates it: an interrupted or
    // failed attempt was never committed, so the context did not grow.
    this.lastRequestTotal = requestTokens.total;
    // The session series is not this object's business (its lifetime is one model context):
    // the engine accumulates and stamps token_usage.session on every message it forwards.
    // The request counts stand in for consumers running a GenerativeModel without an engine.
    yield tokenUsage(requestTokens, requestTokens);
    return { status: "completed" };
  }

  /**
   * Injects the replayed history in one shot when resuming a Session: converts the complete
   * AmspRecord history, grouped by adjacent same role, into
   * MMSP UniMessages and calls MMSP's setHistory, so subsequent Requests continue from a
   * history exactly matching the original conversation. **Called only once, on a fresh context
   * object, during resumption**; not used during normal operation, where the incremental context
   * is maintained by MMSP itself.
   * Docs: /docs/sessions-and-traces § "Session recovery".
   */
  setHistory(history: AmspRecord[]): void {
    if (history.length === 0) {
      if (this.client.getHistory().length > 0) this.client.setHistory([]);
      this.lastRequestTotal = this.baseInputTokens;
      return;
    }
    // Resume seeding: register tool_call_ids already used in history into the uniqueness registry. A
    // name-as-id provider (e.g. Gemini) only gets a new suffix when it calls the same tool again after
    // resume, so it won't collide with the history tool cards the frontend already rendered.
    for (const msg of history) {
      const p = msg.payload as { type?: string; tool_call_id?: string };
      if (p.type === "tool_call" && p.tool_call_id) {
        this.toolCallIds.markUsed(p.tool_call_id);
      }
    }
    // The injected history is context this object's first request carries without any
    // token_usage having measured it: re-seed the input-size tracker (prefix + history
    // estimate) so the output-cap clamp (effectiveMaxTokens) doesn't reason from an empty
    // context on a resumed session. The first completed request replaces this with the
    // real total.
    this.lastRequestTotal = this.baseInputTokens + approximateMessagesTokens(history);
    this.client.setHistory(groupHistoryToUniMessages(history, this.scratchpadDir, this.audioInput));
  }

  /**
   * Opens the underlying MMSP stream (a testing seam): defaults to
   * `streamingResponseStateful`; unit tests can subclass and override this method, feeding in a
   * controlled UniEvent stream to verify the outcome classification for timeout/network
   * drop/interruption/error (without a real API). `config` is this request's resolved
   * UniConfig (the shared frozen config plus the per-request thinking level).
   */
  protected openStream(
    uniMessage: UniMessage,
    signal: AbortSignal,
    config: UniConfig = this.uniConfig,
  ): AsyncIterable<UniEvent> {
    return this.client.streamingResponseStateful({
      message: uniMessage,
      config,
      signal,
    });
  }
}

// ---------------------------------------------------------------------------
// UniConfig pre-construction
// ---------------------------------------------------------------------------

/** Maps a ThinkingLevelName to the MMSP ThinkingLevel enum; returns undefined if not found. */
export function mapThinkingLevel(name: ThinkingLevelName | undefined): ThinkingLevel | undefined {
  if (name === undefined) return undefined;
  const table: Record<ThinkingLevelName, ThinkingLevel> = {
    none: ThinkingLevel.NONE,
    low: ThinkingLevel.LOW,
    medium: ThinkingLevel.MEDIUM,
    high: ThinkingLevel.HIGH,
    xhigh: ThinkingLevel.XHIGH,
    max: ThinkingLevel.MAX,
  };
  return table[name];
}

/** Maps ToolDefinition[] to MMSP ToolSchema[]. */
export function toolDefinitionsToSchemas(tools: ToolDefinition[]): ToolSchema[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    ...(tool.parameters !== undefined ? { parameters: tool.parameters } : {}),
  }));
}

/**
 * Pre-builds UniConfig from GenerativeModelConfig (called once at construction time).
 *
 * When the tool list is empty (connectivity probe, bare/meta LLM, vision describer), `tools`
 * is omitted entirely instead of set to `[]`: strict OpenAI-compatible servers (e.g. vLLM)
 * reject an empty array with a 400 ("tools must not be an empty array"), and omission is the
 * protocol equivalent. `tool_choice` is likewise never set — MMSP only puts it on the wire
 * when UniConfig defines it, and leaving it off preserves the protocol default ("auto" when
 * tools are present).
 *
 * `thinkingLevel` is deliberately **not** baked in here: the effective level is resolved per
 * request (`GenerativeModelParameters.thinkingLevel ?? the construction default`, see
 * `GenerativeModel.requestConfig`), so a turn can override it on a live session.
 */
export function buildUniConfig(config: GenerativeModelConfig): UniConfig {
  const uniConfig: UniConfig = {};
  if (config.sessionId) uniConfig.session_id = config.sessionId;
  if (config.tools.length > 0) {
    uniConfig.tools = toolDefinitionsToSchemas(config.tools);
  }
  if (config.systemPrompt !== undefined) {
    uniConfig.system_prompt = config.systemPrompt;
  }
  // Non-positive (-1 per the config contract) means "no explicit cap": the key is left off
  // the wire so the provider default applies — sent literally, every provider rejects a
  // negative max_tokens with a 400 (issue #55's sibling).
  if (config.maxTokens !== undefined && config.maxTokens > 0) {
    uniConfig.max_tokens = config.maxTokens;
  }
  // Fast mode (the model entry's `fast_mode` annotation): only ever set when enabled — the
  // key stays off the config otherwise, so models without a fast tier are unaffected by
  // default (MMSP rejects the parameter wherever no fast tier exists).
  if (config.fastMode === true) {
    uniConfig.fast_mode = true;
  }
  // Thought summaries, always requested. Two things ride on it: the user gets to watch the
  // model reason, and — because the request timeout is an idle budget between upstream events
  // — a reasoning phase that reaches the wire keeps resetting that timer instead of counting
  // as one long silence. No model rejects the flag (unlike fast_mode): MMSP maps it where
  // it exists and drops it where it doesn't, so the only cost of asking is on families that
  // answer with a summarized thinking stream (Claude) instead of the raw one.
  uniConfig.thinking_summary = true;
  return uniConfig;
}
