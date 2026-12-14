/**
 * One request to a Project model outside a chat turn — a tool a plugin offers (an image, a
 * transcription, a web search) — made with the client chat builds for the same model.
 *
 * The client is built the way GenerativeModel builds a Session's: the entry's connection (its own
 * values, then its group's `[providers.<id>]` table, never the catalog's — resolveEntryCredential),
 * PenguinHarness's User-Agent and the endpoint's app attribution (attributionHeaders, with the
 * Session's id for the gateways that name a conversation), and MMSP's refusal of a keyless base
 * URL worded as a ModelCredentialError (newAutoLLMClient). What it leaves out is the chat turn's:
 * no history, no harness tools, no retries. A request is its MMSP events and how it ended.
 *
 * How it ended is reported once, through `onEnd`, with the usage the provider reported: the stop
 * event's, or — for a response MMSP rejects after it was paid for (EmptyResponseError,
 * IncompleteStreamError, either directly or inside a remote MMSP server's error envelope) — the
 * usage the error carries. It comes twice: one number per bucket (`usage`, the shape plugins have
 * always read) and MMSP's split by modality beside it (`usageByModality`). The host records it;
 * core only reports it.
 */
import {
  EmptyResponseError,
  emptyModalityCounts,
  IncompleteStreamError,
  sumModalityCounts,
  textCounts,
  UpstreamError,
  type AutoLLMClient,
  type ModalityCounts,
  type UniConfig,
  type UniEvent,
  type UniMessage,
  type UsageMetadata,
} from "@prismshadow/mmsp";
import { userAgent } from "../index.js";
import { getModel, formatModelRef } from "../state/project-config.js";
import type { ModelEntry, ModelRef, ProjectConfig } from "../state/project-config.js";
import { providerConnectionShape, resolveEntryCredential } from "../state/model-connection.js";
import { attributionHeaders } from "./app-attribution.js";
import { newAutoLLMClient } from "./model-client.js";
import { withholdsThinking } from "./thinking-registry.js";

/** What a request outside a chat turn needs to reach a Project model. */
export interface ProjectModelClientOptions {
  /** The Project config the entry and its group's connection are read from. */
  config: ProjectConfig;
  model: ModelRef;
  /**
   * A key the host resolved for this one request (a managed credential it refreshes); it wins
   * over the file's, as a Session's per-request key does. Absent: the file's connection only.
   */
  apiKey?: string;
  /** The Session the request is made for: the conversation id the gateways that key one read. */
  sessionId?: string;
}

/**
 * The MMSP client for a configured model, built as chat builds it. Throws when the pair names no
 * configured model, and a ModelCredentialError when MMSP refuses a keyless base URL.
 */
export function projectModelClient(opts: ProjectModelClientOptions): AutoLLMClient {
  const { entry, credential } = projectModelConnection(opts);
  return newAutoLLMClient(
    {
      model: entry.model_id,
      ...credential,
      defaultHeaders: {
        "User-Agent": userAgent(),
        ...attributionHeaders(credential.baseUrl, opts.sessionId),
      },
    },
    entry.model_id,
  );
}

/** The configured entry a request names, and the connection chat would reach it with. */
function projectModelConnection(opts: ProjectModelClientOptions): {
  entry: ModelEntry;
  credential: { apiKey?: string; baseUrl?: string; clientType?: string };
} {
  const entry = getModel(opts.config, opts.model);
  if (entry === undefined) {
    throw new Error(`Model is not in the Project config: ${formatModelRef(opts.model)}.`);
  }
  const credential = resolveEntryCredential(
    entry,
    providerConnectionShape(opts.config.providers?.[entry.provider]),
    opts.apiKey !== undefined ? { apiKey: opts.apiKey } : {},
  );
  return { entry, credential };
}

/**
 * A request's config as it may go out to this row: without a thinking level on a row not opted
 * in to its client's thinking parameter (withholdsThinking), as chat sends none there either.
 */
function gatedConfig(opts: ProjectModelClientOptions, config: UniConfig): UniConfig {
  if (config.thinking_level === undefined) return config;
  const { entry, credential } = projectModelConnection(opts);
  if (
    !withholdsThinking(
      entry.model_id,
      entry.thinking_levels,
      credential.clientType,
      credential.baseUrl,
    )
  ) {
    return config;
  }
  const { thinking_level: _withheld, ...rest } = config;
  return rest;
}

/** The longest wait between two upstream events, as a chat request's (`model.timeoutMs`'s default). */
export const PROJECT_MODEL_IDLE_TIMEOUT_MS = 600_000;

/** The request outlived its idle timeout: no event arrived for that long. */
export class ModelIdleTimeoutError extends Error {
  constructor(readonly timeoutMs: number) {
    super(`The model sent nothing for ${Math.round(timeoutMs / 1000)} s; the request was stopped.`);
    this.name = "ModelIdleTimeoutError";
  }
}

export interface ProjectModelRequestOptions extends ProjectModelClientOptions {
  messages: UniMessage[];
  /** MMSP's request config (modalities, tools, thinking …); `session_id` is set from `sessionId`. */
  uniConfig?: UniConfig;
  /** Stops the request; the end is reported `aborted`. */
  signal?: AbortSignal;
  /** Longest wait between two upstream events (default PROJECT_MODEL_IDLE_TIMEOUT_MS; 0 disables). */
  idleTimeoutMs?: number;
}

/**
 * One request as a plugin hands it to the host (the server's `ProjectModelRequests.stream`): the
 * MMSP messages and config, and how long it may run. Declared here, in the SDK every plugin
 * compiles against, because the host's interface passes it as an opaque value and an opaque value
 * is matched by the package that declares its type: a plugin that requires the interface must
 * name this very type, and a plugin cannot depend on the server package.
 */
export interface ProjectModelRequest {
  messages: UniMessage[];
  /** MMSP's request config (modalities, voice, thinking …). */
  config?: UniConfig;
  /** Stops the request; its usage row says `aborted` unless the provider had reported usage. */
  signal?: AbortSignal;
  /** Longest wait between two events from the model (default: chat's, 600 s; 0 disables). */
  idleTimeoutMs?: number;
}

/**
 * MMSP's usage with each bucket one number: the bucket's Tokens, text, image, video and audio
 * together. A billed tool call is not a Token and is left out (it is in `usageByModality`); a
 * bucket the provider did not report is null.
 */
export interface ProjectModelUsage {
  cached_tokens: number | null;
  prompt_tokens: number | null;
  thoughts_tokens: number | null;
  response_tokens: number | null;
}

/** How one request ended, reported once. */
export interface ProjectModelRequestEnd {
  /** `aborted`: the caller's signal, or the caller stopped reading; `failed`: anything else that ended it early. */
  status: "completed" | "failed" | "aborted";
  /** What the provider reported, one number per bucket — also for a failed request it was paid for; null when nothing was. */
  usage: ProjectModelUsage | null;
  /** The same usage split by modality, as MMSP reports it (each bucket text / image / video / audio Tokens and billed tool calls); null exactly when `usage` is. */
  usageByModality: UsageMetadata | null;
}

/** A usage split by modality, one number per bucket (its Tokens; null stays null). */
function numericUsage(usage: UsageMetadata): ProjectModelUsage {
  const n = (b: ModalityCounts | null): number | null => (b === null ? null : sumModalityCounts(b));
  return {
    cached_tokens: n(usage.cached_tokens),
    prompt_tokens: n(usage.prompt_tokens),
    thoughts_tokens: n(usage.thoughts_tokens),
    response_tokens: n(usage.response_tokens),
  };
}

/**
 * A value shaped as MMSP's usage, each bucket a modality split of non-negative integers or null;
 * null otherwise. A bare count is read as that many text Tokens: a remote MMSP server (the
 * `mmsp` protocol, a relay's error envelope) may still speak the shape before 0.6.0.
 */
function usageOf(value: unknown): UsageMetadata | null {
  if (value === null || typeof value !== "object") return null;
  const v = value as Partial<Record<keyof UsageMetadata, unknown>>;
  const count = (n: unknown): number | undefined =>
    typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : undefined;
  // null for an absent bucket, undefined for one that is not a bucket at all.
  const field = (b: unknown): ModalityCounts | null | undefined => {
    if (b === undefined || b === null) return null;
    if (typeof b === "number") return count(b) === undefined ? undefined : textCounts(b);
    if (typeof b !== "object") return undefined;
    const o = b as Record<string, unknown>;
    const out = emptyModalityCounts();
    for (const m of ["text", "image", "video", "audio", "tool"] as const) {
      if (o[m] === undefined) continue;
      const n = count(o[m]);
      if (n === undefined) return undefined;
      out[m] = n;
    }
    return out;
  };
  const usage = {
    cached_tokens: field(v.cached_tokens),
    prompt_tokens: field(v.prompt_tokens),
    thoughts_tokens: field(v.thoughts_tokens),
    response_tokens: field(v.response_tokens),
  };
  if (Object.values(usage).some((n) => n === undefined)) return null;
  if (Object.values(usage).every((n) => n === null)) return null;
  return usage as UsageMetadata;
}

/** The usage a rejected-but-paid response carries: MMSP's typed errors, or a remote server's envelope of them. */
function errorUsage(err: unknown): UsageMetadata | null {
  if (err instanceof EmptyResponseError || err instanceof IncompleteStreamError) {
    return usageOf(err.usageMetadata);
  }
  if (
    err instanceof UpstreamError &&
    (err.errorType === "EmptyResponseError" || err.errorType === "IncompleteStreamError")
  ) {
    return usageOf(err.error.usage_metadata);
  }
  return null;
}

/**
 * Streams one request to a Project model, yielding MMSP's events as they arrive, and calls `onEnd`
 * (which must not throw) exactly once when it is over: completed, failed (the error is rethrown to the reader after),
 * or aborted (the signal fired, or the reader stopped early). The idle timer runs only while
 * waiting on upstream, so a slow reader never trips it; on expiry the upstream stream is aborted
 * and ModelIdleTimeoutError is thrown. The client is built before the first event is pulled, so
 * an unconfigured model or a refused key surfaces from the first `next()` — and is reported
 * `failed` with no usage, since nothing was sent.
 */
export async function* streamProjectModel(
  opts: ProjectModelRequestOptions,
  onEnd: (end: ProjectModelRequestEnd) => void | Promise<void>,
): AsyncGenerator<UniEvent, void, undefined> {
  const timeoutMs = opts.idleTimeoutMs ?? PROJECT_MODEL_IDLE_TIMEOUT_MS;
  const ac = new AbortController();
  const onAbort = (): void => ac.abort();
  opts.signal?.addEventListener("abort", onAbort, { once: true });
  let usage: UsageMetadata | null = null;
  let status: ProjectModelRequestEnd["status"] = "aborted";
  let timedOut = false;
  try {
    if (opts.signal?.aborted) return;
    const client = projectModelClient(opts);
    const config: UniConfig = gatedConfig(opts, {
      ...opts.uniConfig,
      ...(opts.sessionId !== undefined ? { session_id: opts.sessionId } : {}),
    });
    const upstream = client
      .streamingResponse({ messages: opts.messages, config, signal: ac.signal })
      [Symbol.asyncIterator]();
    // Settles as soon as the request must stop, whatever upstream is doing: a provider SDK that
    // ignores its AbortSignal would otherwise leave `next()` pending forever (GenerativeModel's
    // `stopped` race, for the same reason).
    const stopped = new Promise<"stopped">((resolve) => {
      if (ac.signal.aborted) resolve("stopped");
      else ac.signal.addEventListener("abort", () => resolve("stopped"), { once: true });
    });
    for (;;) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      if (timeoutMs > 0) {
        timer = setTimeout(() => {
          timedOut = true;
          ac.abort();
        }, timeoutMs);
      }
      let step: IteratorResult<UniEvent> | "stopped";
      try {
        step = await Promise.race([upstream.next(), stopped]);
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
      if (step === "stopped") {
        void upstream.return?.(undefined).catch(() => undefined);
        if (timedOut) throw new ModelIdleTimeoutError(timeoutMs);
        return;
      }
      if (step.done) break;
      const event = step.value;
      if (event.event_type === "stop") usage = usageOf(event.usage_metadata) ?? usage;
      yield event;
    }
    status = "completed";
  } catch (err) {
    usage ??= errorUsage(err);
    // An abort the caller asked for reads as such even when upstream answers it with an error.
    status = opts.signal?.aborted && !timedOut ? "aborted" : "failed";
    if (status === "aborted") return;
    throw err;
  } finally {
    opts.signal?.removeEventListener("abort", onAbort);
    ac.abort();
    await onEnd({
      status,
      usage: usage === null ? null : numericUsage(usage),
      usageByModality: usage,
    });
  }
}
