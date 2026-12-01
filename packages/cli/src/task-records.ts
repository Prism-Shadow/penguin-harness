/**
 * Pure AMSP record classification, run slicing, live-tail hydration, bounded HTTP helpers,
 * and terminal outcome evaluation shared by `watchTask`, `penguin run`, and `penguin session input`.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import type {
  AbortPayload,
  AmspRecord,
  CompactionEndPayload,
  RequestEndPayload,
} from "@prismshadow/penguin-core";
import {
  isEventMessage,
  isHookContinue,
  isHookInput,
  isModelMessage,
  isPartialPayload,
  parseUserSteeringText,
  stripLeadingMarkerBlocks,
} from "@prismshadow/penguin-core";
import type {
  GoalResponse,
  MessagesLiveTail,
  MessagesResponse,
} from "@prismshadow/penguin-server/api";
import { ApiError, type GoalServerEvent, type ServerClient } from "@prismshadow/penguin-server/cli";

/** Node timers clamp anything above 2^31 - 1 ms to 1 ms; slice longer deadlines in chunks. */
const MAX_TIMEOUT_SLICE_MS = 2_147_483_647;

type GoalFinishedEvent = Extract<GoalServerEvent, { type: "goal_finished" }>;

/** How a goal ended plus its counters, as the server's goal_finished event or stop-hook record reports them. */
export interface GoalOutcome {
  outcome: GoalFinishedEvent["outcome"];
  /** Rounds actually run (the wrap-up round counts). */
  rounds: number;
  tokensUsed: number;
}

/** Terminal failure of a watched task (a non-recoverable LLM, compaction, or infrastructure failure). */
export interface TaskFailure {
  /** Machine-readable error code (`error_code` on the terminal record, or `"compaction_failed"` / `"llm_fatal"` / `"llm_failed"` / `"internal"` / `"steering_not_delivered"`). */
  code: string;
  /** Human-readable error detail (`error_message` on the terminal record, or a descriptive fallback). */
  message: string;
}

/** Result of one watched task. */
export interface WatchTaskResult {
  /** The task ended with a main-session abort (user interrupt, max_turns, or aborted request/compaction). */
  aborted: boolean;
  /** The task ended with a terminal main-session failure (fatal LLM request, exhausted retries, failed compaction, or unclosed task). */
  failed: boolean;
  /** Error code and message when `failed` is true. */
  error?: TaskFailure;
  /** True when `failed` is true and no streamed record already printed the terminal failure line on `StreamRenderer`. */
  errorNeedsPrint?: boolean;
  /** The `deadlineMs` budget expired before the task ended: the watch detached, the task runs on. */
  timedOut: boolean;
  /** Goal-mode outcome (absent when the stream ended before the terminal event). */
  goal?: GoalOutcome;
}

/** Lightweight bookmark captured via `GET /messages?live=run&tailLimit=1` before submitting to an existing Session. */
export interface PrePostHistoryAnchor {
  readonly empty: boolean;
  readonly unpagedCount?: number;
  readonly lastTracePosition?: { fileIndex: number; ordinal: number };
  readonly beforeTracePosition?: { fileIndex: number; ordinal: number };
  readonly lastEnvelopeKey?: string;
  readonly excludeAllWithoutPosition?: boolean;
  /** Digest of the active live run's leading record at pre-POST time so a predecessor run is not mistaken for our newly submitted run once completed. */
  readonly preLiveRunDigest?: string;
}

const fetchSignalStore = new AsyncLocalStorage<AbortSignal>();

type SignalWrappedFetch = typeof globalThis.fetch & {
  __penguinSignalWrapped?: true;
};

function ensureSignalAwareFetch(): void {
  const current = globalThis.fetch as SignalWrappedFetch;
  if (current.__penguinSignalWrapped) return;
  const underlying = current;
  const wrapped = ((input: string | URL | Request, init?: RequestInit) => {
    const sig = fetchSignalStore.getStore();
    if (sig !== undefined && init?.signal === undefined) {
      return underlying(input, { ...init, signal: sig });
    }
    return underlying(input, init);
  }) as SignalWrappedFetch;
  wrapped.__penguinSignalWrapped = true;
  globalThis.fetch = wrapped;
}

/** Runs `fn` with `signal` propagated into `ServerClient`'s underlying `fetch` calls. */
export function runWithFetchSignal<T>(signal: AbortSignal, fn: () => Promise<T>): Promise<T> {
  ensureSignalAwareFetch();
  return fetchSignalStore.run(signal, fn);
}

/**
 * Races `promise` against a soft-yield `deadlineMs` and an optional `interruptSignal`
 * (chunking timers past 2^31 - 1 ms, and calling `onCancel` when the race ends early).
 */
export async function raceDeadline<T>(
  promise: Promise<T>,
  deadlineMs: number | undefined,
  opts?: { interruptSignal?: AbortSignal; onCancel?: () => void },
): Promise<
  | { timedOut: false; interrupted: false; value: T }
  | { timedOut: true; interrupted: false }
  | { timedOut: false; interrupted: true }
> {
  const interruptSignal = opts?.interruptSignal;
  if (interruptSignal?.aborted) {
    opts?.onCancel?.();
    void promise.catch(() => undefined);
    return { timedOut: false, interrupted: true };
  }
  if (deadlineMs === undefined && interruptSignal === undefined) {
    return { timedOut: false, interrupted: false, value: await promise };
  }
  if (deadlineMs !== undefined && deadlineMs - Date.now() <= 0) {
    opts?.onCancel?.();
    void promise.catch(() => undefined);
    return { timedOut: true, interrupted: false };
  }

  const wrapped = promise.then((value) => ({ kind: "done" as const, value }));
  let onAbort: (() => void) | undefined;
  const abortPromise =
    interruptSignal !== undefined
      ? new Promise<{ kind: "interrupted" }>((resolve) => {
          if (interruptSignal.aborted) {
            resolve({ kind: "interrupted" });
            return;
          }
          onAbort = () => resolve({ kind: "interrupted" });
          interruptSignal.addEventListener("abort", onAbort, { once: true });
        })
      : null;

  try {
    for (;;) {
      if (interruptSignal?.aborted) {
        opts?.onCancel?.();
        void wrapped.catch(() => undefined);
        return { timedOut: false, interrupted: true };
      }
      if (deadlineMs === undefined) {
        const raced = await Promise.race([wrapped, abortPromise!]);
        if (raced.kind === "done") {
          return { timedOut: false, interrupted: false, value: raced.value };
        }
        opts?.onCancel?.();
        void wrapped.catch(() => undefined);
        return { timedOut: false, interrupted: true };
      }
      const remaining = deadlineMs - Date.now();
      if (remaining <= 0) {
        opts?.onCancel?.();
        void wrapped.catch(() => undefined);
        return { timedOut: true, interrupted: false };
      }
      let timer: ReturnType<typeof setTimeout> | undefined;
      const sliceMs = Math.min(remaining, MAX_TIMEOUT_SLICE_MS);
      const expiry = new Promise<{ kind: "slice_expired" }>((resolve) => {
        timer = setTimeout(() => resolve({ kind: "slice_expired" }), sliceMs);
      });
      try {
        const racers: Array<
          Promise<{ kind: "done"; value: T } | { kind: "slice_expired" } | { kind: "interrupted" }>
        > = abortPromise !== null ? [wrapped, expiry, abortPromise] : [wrapped, expiry];
        const raced = await Promise.race(racers);
        if (raced.kind === "done") {
          return { timedOut: false, interrupted: false, value: raced.value };
        }
        if (raced.kind === "interrupted") {
          opts?.onCancel?.();
          void wrapped.catch(() => undefined);
          return { timedOut: false, interrupted: true };
        }
      } finally {
        clearTimeout(timer);
      }
    }
  } finally {
    if (interruptSignal !== undefined && onAbort !== undefined) {
      interruptSignal.removeEventListener("abort", onAbort);
    }
  }
}

/** Issues `client.request` with transport-level `AbortController` cancellation on deadline or interrupt. */
export async function requestBounded<T>(
  client: ServerClient,
  method: string,
  apiPath: string,
  body: unknown,
  opts?: { deadlineMs?: number; interruptSignal?: AbortSignal },
): Promise<
  | { timedOut: false; interrupted: false; value: T }
  | { timedOut: true; interrupted: false }
  | { timedOut: false; interrupted: true }
> {
  const controller = new AbortController();
  const reqPromise = runWithFetchSignal(controller.signal, () =>
    client.request<T>(method, apiPath, body),
  );
  return raceDeadline(reqPromise, opts?.deadlineMs, {
    ...(opts?.interruptSignal !== undefined ? { interruptSignal: opts.interruptSignal } : {}),
    onCancel: () => controller.abort(),
  });
}

/** Composite approval identity matching AMSP (`origin` chain + `tool_call_id`). */
export function approvalIdentityKey(
  origin: readonly string[] | undefined,
  toolCallId: string,
): string {
  return `${origin && origin.length > 0 ? origin.join("/") : ""}\0${toolCallId}`;
}

/** A channel event id, `<epoch>-<seq>`; null for anything else. */
export function parseEventId(id: string): { epoch: string; seq: number } | null {
  const sep = id.lastIndexOf("-");
  if (sep <= 0) return null;
  const seq = Number.parseInt(id.slice(sep + 1), 10);
  return Number.isInteger(seq) ? { epoch: id.slice(0, sep), seq } : null;
}

/** Canonical record envelope key without `GET /messages`'s `tracePosition` tag (`session-history.ts`). */
export function recordEnvelopeKey(message: AmspRecord): string {
  const { tracePosition: _tracePosition, ...envelope } = message as AmspRecord & {
    tracePosition?: unknown;
  };
  return JSON.stringify(envelope);
}

/** Fixed-size SHA-256 digest of a record envelope (`session-history.ts`), retaining O(1) memory per record. */
export function recordEnvelopeDigest(message: AmspRecord): string {
  return createHash("sha256").update(recordEnvelopeKey(message)).digest("hex");
}

/** Identity of a streamed `partial_*` `start` fragment before/after server delta folding (`live-tail.ts`). */
export function partialStartSlotKey(message: AmspRecord): string | null {
  if (!isModelMessage(message) || !isPartialPayload(message.payload)) return null;
  const p = message.payload as { event_type?: string; type?: string; tool_call_id?: string };
  if (p.event_type !== "start") return null;
  const origin = message.origin && message.origin.length > 0 ? message.origin.join("/") : "";
  return `${origin}\0${p.type ?? ""}\0${p.tool_call_id ?? ""}\0${message.timestamp}`;
}

export function isPlainMainUserText(msg: AmspRecord, expectedText?: string): boolean {
  if ((msg.origin?.length ?? 0) > 0 || !isModelMessage(msg)) return false;
  const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
  if (p.type !== "text" || p.role !== "user" || p.sender === "harness") return false;
  if (typeof p.text !== "string" || parseUserSteeringText(p.text) !== null) return false;
  return expectedText === undefined || p.text === expectedText;
}

export function isMainDeliveredSteering(msg: AmspRecord, expectedText?: string): boolean {
  if ((msg.origin?.length ?? 0) > 0 || !isModelMessage(msg)) return false;
  const p = msg.payload as { type?: string; role?: string; text?: string };
  if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") return false;
  const parsed = parseUserSteeringText(p.text);
  if (parsed === null) return false;
  if (expectedText === undefined) return true;
  return parsed === expectedText || parsed === expectedText.trim();
}

export function isAnyMainUserMessage(msg: AmspRecord): boolean {
  if ((msg.origin?.length ?? 0) === 0 && isModelMessage(msg)) {
    return (msg.payload as { role?: string }).role === "user";
  }
  return false;
}

const GOAL_OUTCOME_SET = new Set<GoalOutcome["outcome"]>([
  "complete",
  "blocked",
  "budget_limited",
  "aborted",
]);

/** Extracts the terminal outcome recorded on the main Session's `goal` stop-hook event (`goal-events.ts`). */
export function goalHookOutcomeOf(msg: AmspRecord): GoalOutcome | undefined {
  if ((msg.origin?.length ?? 0) > 0) return undefined;
  if (!isEventMessage(msg) || msg.payload.type !== "hook") return undefined;
  const p = msg.payload as {
    name?: string;
    decision?: string;
    output?: Record<string, string | number | boolean>;
  };
  if (p.name !== "goal" || p.decision !== "stop" || !p.output) return undefined;
  const status = String(p.output.status ?? "") as GoalOutcome["outcome"];
  if (!GOAL_OUTCOME_SET.has(status)) return undefined;
  return {
    outcome: status,
    rounds: Number(p.output.round ?? 0),
    tokensUsed: Number(p.output.tokens_used ?? 0),
  };
}

function formatRequestFailure(
  p: { error_code?: string; error_message?: string; attempt?: number },
  kind: "fatal" | "retryable",
): string {
  const raw = typeof p.error_message === "string" ? p.error_message.trim() : "";
  if (raw !== "") return p.error_message!;
  if (kind === "fatal") {
    return p.error_code
      ? `LLM request failed (${p.error_code}).`
      : "LLM request failed with a non-retryable error.";
  }
  const attempts = typeof p.attempt === "number" && p.attempt > 0 ? p.attempt : 1;
  return `LLM request failed after ${attempts} attempt${attempts === 1 ? "" : "s"}${
    p.error_code ? ` (${p.error_code})` : ""
  }.`;
}

function formatCompactionFailure(p: {
  mode?: string;
  error_code?: string;
  error_message?: string;
}): string {
  const raw = typeof p.error_message === "string" ? p.error_message.trim() : "";
  if (raw !== "") return p.error_message!;
  const mode = p.mode ?? "summarize";
  return `${mode} compaction failed${p.error_code ? ` (${p.error_code})` : ""}.`;
}

export interface TaskWatchState {
  inCompaction: boolean;
  sawAbortEvent: boolean;
  pendingAbort: boolean;
  failure: TaskFailure | undefined;
  failureExplicitMessage: boolean;
  failureRenderedByStream: boolean;
  pendingRetryFailure: TaskFailure | undefined;
  taskLifecycle: "none" | "open" | "closed";
  hookGoalOutcome: GoalOutcome | undefined;
  texts: string[];
}

export function createTaskWatchState(init?: {
  inCompaction?: boolean;
  taskLifecycle?: "none" | "open" | "closed";
}): TaskWatchState {
  return {
    inCompaction: init?.inCompaction === true,
    sawAbortEvent: false,
    pendingAbort: false,
    failure: undefined,
    failureExplicitMessage: false,
    failureRenderedByStream: false,
    pendingRetryFailure: undefined,
    taskLifecycle: init?.taskLifecycle ?? "none",
    hookGoalOutcome: undefined,
    texts: [],
  };
}

export function advanceLifecycleState(
  cur: { inCompaction: boolean; taskLifecycle: "none" | "open" | "closed" },
  msg: AmspRecord,
): void {
  if ((msg.origin?.length ?? 0) > 0) return;
  if (msg.type === "session_meta") {
    cur.inCompaction = false;
    return;
  }
  if (!isEventMessage(msg)) return;
  const type = msg.payload.type;
  if (type === "task_begin") {
    cur.taskLifecycle = "open";
    cur.inCompaction = false;
  } else if (type === "task_end") {
    cur.taskLifecycle = "closed";
    cur.inCompaction = false;
  } else if (type === "compaction_begin") {
    cur.inCompaction = true;
  } else if (type === "compaction_end") {
    cur.inCompaction = false;
  }
}

export function observeTaskRecord(
  state: TaskWatchState,
  msg: AmspRecord,
  opts: {
    collectText: boolean;
    renderedToStream?: boolean;
    onAssistantText?: (text: string) => void;
  },
): void {
  const isMain = (msg.origin?.length ?? 0) === 0;
  if (!isMain) return;
  if (msg.type === "session_meta") {
    state.inCompaction = false;
    return;
  }
  if (isEventMessage(msg)) {
    const hookOutcome = goalHookOutcomeOf(msg);
    if (hookOutcome !== undefined) state.hookGoalOutcome = hookOutcome;

    const payload = msg.payload;
    const rendered = opts.renderedToStream === true;
    if (payload.type === "task_begin") {
      state.taskLifecycle = "open";
      state.inCompaction = false;
      state.sawAbortEvent = false;
      state.pendingAbort = false;
      state.failure = undefined;
      state.failureExplicitMessage = false;
      state.failureRenderedByStream = false;
      state.pendingRetryFailure = undefined;
    } else if (payload.type === "task_end") {
      state.taskLifecycle = "closed";
      state.inCompaction = false;
    } else if (payload.type === "compaction_begin") {
      state.inCompaction = true;
      state.pendingRetryFailure = undefined;
    } else if (payload.type === "compaction_end") {
      const p = payload as CompactionEndPayload;
      const endStatus = p.status as string;
      state.inCompaction = false;
      state.pendingRetryFailure = undefined;
      if (endStatus === "completed") {
        state.failure = undefined;
        state.failureExplicitMessage = false;
        state.failureRenderedByStream = false;
        state.pendingAbort = false;
      } else if (endStatus === "aborted") {
        state.pendingAbort = true;
        state.failure = undefined;
        state.failureExplicitMessage = false;
        state.failureRenderedByStream = false;
      } else if (endStatus === "fatal" || endStatus === "retryable" || endStatus === "failed") {
        state.pendingAbort = false;
        state.failureExplicitMessage =
          typeof p.error_message === "string" && p.error_message.trim() !== "";
        state.failureRenderedByStream = rendered;
        state.failure = {
          code: p.error_code ?? "compaction_failed",
          message: formatCompactionFailure(p),
        };
      }
    } else if (payload.type === "abort") {
      const p = payload as AbortPayload & { reason?: string };
      const rawReason = typeof p.reason === "string" ? p.reason.trim() : "";
      const isLegacyFailureAbort =
        p.error_code === undefined && rawReason !== "" && !/^aborted\b/i.test(rawReason);
      state.pendingRetryFailure = undefined;
      if (isLegacyFailureAbort) {
        state.pendingAbort = false;
        if (state.failure !== undefined) {
          if (!state.failureExplicitMessage) {
            state.failure = { code: state.failure.code, message: rawReason };
            state.failureExplicitMessage = true;
          }
          if (rendered) state.failureRenderedByStream = true;
        } else {
          state.failure = { code: "llm_failed", message: rawReason };
          state.failureExplicitMessage = true;
          state.failureRenderedByStream = rendered;
        }
      } else {
        state.sawAbortEvent = true;
        state.pendingAbort = false;
        state.failure = undefined;
        state.failureExplicitMessage = false;
        state.failureRenderedByStream = false;
      }
    } else if (!state.inCompaction && payload.type === "request_begin") {
      state.failure = undefined;
      state.failureExplicitMessage = false;
      state.failureRenderedByStream = false;
      state.pendingAbort = false;
      state.pendingRetryFailure = undefined;
    } else if (!state.inCompaction && payload.type === "request_end") {
      const p = payload as RequestEndPayload;
      const endStatus = p.status as string;
      const explicit = typeof p.error_message === "string" && p.error_message.trim() !== "";
      if (endStatus === "completed") {
        state.failure = undefined;
        state.failureExplicitMessage = false;
        state.failureRenderedByStream = false;
        state.pendingAbort = false;
        state.pendingRetryFailure = undefined;
      } else if (endStatus === "aborted") {
        state.pendingAbort = true;
        state.failure = undefined;
        state.failureExplicitMessage = false;
        state.failureRenderedByStream = false;
        state.pendingRetryFailure = undefined;
      } else if (endStatus === "fatal") {
        state.pendingAbort = false;
        state.pendingRetryFailure = undefined;
        state.failureExplicitMessage = explicit;
        state.failureRenderedByStream = rendered;
        state.failure = {
          code: p.error_code ?? "llm_fatal",
          message: formatRequestFailure(p, "fatal"),
        };
      } else if (
        endStatus === "retryable" ||
        endStatus === "failed" ||
        endStatus === "timeout" ||
        endStatus === "malformed"
      ) {
        const defaultCode = endStatus === "retryable" ? "llm_failed" : endStatus;
        const nextFailure: TaskFailure = {
          code: p.error_code ?? defaultCode,
          message: formatRequestFailure(p, "retryable"),
        };
        if (p.retry_in_ms === undefined) {
          state.pendingAbort = false;
          state.pendingRetryFailure = undefined;
          state.failureExplicitMessage = explicit;
          state.failureRenderedByStream = rendered && endStatus === "retryable";
          state.failure = nextFailure;
        } else {
          state.pendingRetryFailure = nextFailure;
        }
      }
    }
    return;
  }
  if (opts.collectText && !state.inCompaction && isModelMessage(msg)) {
    const p = msg.payload as { type?: string; role?: string; text?: string };
    if (p.type === "text" && p.role !== "user" && typeof p.text === "string") {
      state.texts.push(p.text);
      opts.onAssistantText?.(p.text);
    }
  }
}

export function finalizeWatchState(
  state: TaskWatchState,
  timedOut: boolean,
  outcome?: GoalOutcome,
  opts?: {
    requireNonEmptyTranscript?: boolean;
    recordCount?: number;
    undeliveredSteering?: boolean;
    fallbackFailure?: TaskFailure;
  },
): WatchTaskResult {
  const effectiveOutcome = outcome ?? state.hookGoalOutcome;
  let finalFailure = state.failure;
  let errorNeedsPrint = finalFailure !== undefined ? !state.failureRenderedByStream : false;

  if (!timedOut && finalFailure === undefined && opts?.fallbackFailure !== undefined) {
    finalFailure = opts.fallbackFailure;
    errorNeedsPrint = true;
  } else if (
    !timedOut &&
    opts?.requireNonEmptyTranscript === true &&
    (opts.recordCount ?? 0) === 0 &&
    finalFailure === undefined
  ) {
    finalFailure = { code: "internal", message: "The run began no Task." };
    errorNeedsPrint = true;
  } else if (!timedOut && state.taskLifecycle === "open" && finalFailure === undefined) {
    finalFailure =
      !state.sawAbortEvent && !state.pendingAbort && state.pendingRetryFailure !== undefined
        ? state.pendingRetryFailure
        : {
            code: "internal",
            message: "Task ended unexpectedly before completion.",
          };
    errorNeedsPrint = true;
  } else if (
    !timedOut &&
    finalFailure === undefined &&
    !state.sawAbortEvent &&
    !state.pendingAbort &&
    state.pendingRetryFailure !== undefined
  ) {
    finalFailure = state.pendingRetryFailure;
    errorNeedsPrint = true;
  } else if (
    !timedOut &&
    finalFailure === undefined &&
    !state.sawAbortEvent &&
    !state.pendingAbort &&
    opts?.undeliveredSteering === true
  ) {
    finalFailure = {
      code: "steering_not_delivered",
      message: "The running Task ended before delivering the steering message.",
    };
    errorNeedsPrint = true;
  }

  const failed = !timedOut && finalFailure !== undefined;
  const aborted = !timedOut && !failed && (state.sawAbortEvent || state.pendingAbort);
  return {
    aborted,
    failed,
    ...(failed && finalFailure !== undefined ? { error: finalFailure, errorNeedsPrint } : {}),
    timedOut,
    ...(effectiveOutcome !== undefined ? { goal: effectiveOutcome } : {}),
  };
}

interface TracePosLike {
  readonly fileIndex?: number;
  readonly file?: number;
  readonly ordinal?: number;
}

function normalizeTracePos(
  tp: TracePosLike | undefined,
): { fileIndex: number; ordinal: number } | undefined {
  if (tp === undefined || typeof tp.ordinal !== "number") return undefined;
  const fileIndex = typeof tp.fileIndex === "number" ? tp.fileIndex : tp.file;
  if (typeof fileIndex !== "number") return undefined;
  return { fileIndex, ordinal: tp.ordinal };
}

function decodePageBeforeCursor(
  raw: string | undefined,
): { fileIndex: number; ordinal: number } | undefined {
  if (raw === undefined) return undefined;
  const m = /^(\d{1,9}):(\d{1,9})$/.exec(raw);
  if (m === null) return undefined;
  return { fileIndex: Number(m[1]), ordinal: Number(m[2]) };
}

/** Resolves the start index of records persisted strictly after `anchor` (`tailLimit=1` pre-POST bookmark). */
export function messagesAfterPreAnchor(
  messages: readonly AmspRecord[],
  anchor: PrePostHistoryAnchor | undefined,
): AmspRecord[] {
  if (anchor === undefined || anchor.empty || messages.length === 0) {
    return [...messages];
  }
  if (anchor.lastTracePosition !== undefined) {
    const targetFile = anchor.lastTracePosition.fileIndex;
    const targetOrd = anchor.lastTracePosition.ordinal;
    let cutIdx = 0;
    let sawAnyPos = false;
    for (let i = 0; i < messages.length; i++) {
      const tp = normalizeTracePos(
        (messages[i] as AmspRecord & { tracePosition?: TracePosLike }).tracePosition,
      );
      if (tp !== undefined) {
        sawAnyPos = true;
        if (tp.fileIndex < targetFile || (tp.fileIndex === targetFile && tp.ordinal <= targetOrd)) {
          cutIdx = i + 1;
        }
      }
    }
    if (sawAnyPos) return messages.slice(cutIdx);
  }
  if (anchor.beforeTracePosition !== undefined) {
    const beforeFile = anchor.beforeTracePosition.fileIndex;
    const beforeOrd = anchor.beforeTracePosition.ordinal;
    let cutIdx = 0;
    let sawAnyPos = false;
    for (let i = 0; i < messages.length; i++) {
      const tp = normalizeTracePos(
        (messages[i] as AmspRecord & { tracePosition?: TracePosLike }).tracePosition,
      );
      if (tp !== undefined) {
        sawAnyPos = true;
        if (tp.fileIndex < beforeFile || (tp.fileIndex === beforeFile && tp.ordinal < beforeOrd)) {
          cutIdx = i + 1;
        }
      }
    }
    if (sawAnyPos) return messages.slice(cutIdx);
  }
  if (anchor.lastEnvelopeKey !== undefined) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (recordEnvelopeDigest(messages[i]!) === anchor.lastEnvelopeKey) {
        return messages.slice(i + 1);
      }
    }
  }
  if (anchor.unpagedCount !== undefined) {
    return messages.slice(Math.max(0, anchor.unpagedCount));
  }
  if (anchor.excludeAllWithoutPosition === true) {
    return [];
  }
  return [...messages];
}

/**
 * Partitions a Session transcript (`GET /messages`) into top-level Runs (`session.run` calls).
 * Stop-hook continuation rounds (`isHookContinue` followed by a `task_begin` whose first input
 * is `isHookInput`) stay inside the same Run; standalone manual compactions after `task_end`
 * are excluded from finished Runs.
 */
function partitionIntoRuns(messages: readonly AmspRecord[]): AmspRecord[][] {
  const hasTaskBegin = messages.some(
    (m) => (m.origin?.length ?? 0) === 0 && isEventMessage(m) && m.payload.type === "task_begin",
  );
  if (!hasTaskBegin) {
    const runs: AmspRecord[][] = [];
    let current: AmspRecord[] = [];
    for (const msg of messages) {
      if (isPlainMainUserText(msg) && current.length > 0) {
        runs.push(current);
        current = [msg];
      } else {
        current.push(msg);
      }
    }
    if (current.length > 0) runs.push(current);
    return runs;
  }

  const runs: AmspRecord[][] = [];
  let current: AmspRecord[] | null = null;
  let taskOpen = false;
  let sawHookContinue = false;

  const isContinuationAt = (taskBeginIndex: number): boolean => {
    if (!sawHookContinue) return false;
    for (let j = taskBeginIndex + 1; j < messages.length; j++) {
      const m = messages[j]!;
      if ((m.origin?.length ?? 0) > 0) continue;
      if (isEventMessage(m)) {
        if (m.payload.type === "task_begin" || m.payload.type === "task_end") return false;
        continue;
      }
      if (isModelMessage(m) && (m.payload as { role?: string }).role === "user") {
        return isHookInput(m);
      }
    }
    return false;
  };

  for (let i = 0; i < messages.length; i++) {
    const msg = messages[i]!;
    const isMain = (msg.origin?.length ?? 0) === 0;
    if (isMain && isEventMessage(msg) && msg.payload.type === "task_begin") {
      const continuation = current !== null && isContinuationAt(i);
      sawHookContinue = false;
      if (!continuation) {
        current = [msg];
        runs.push(current);
      } else {
        current!.push(msg);
      }
      taskOpen = true;
      continue;
    }
    if (current === null) {
      if (
        isMain &&
        (msg.type === "session_meta" || (isEventMessage(msg) && msg.payload.type === "task_end"))
      ) {
        continue;
      }
      // A tail-paged history slice can start at the turn's `user` record right after `task_begin`.
      current = [msg];
      runs.push(current);
      taskOpen = true;
      if (isHookContinue(msg)) sawHookContinue = true;
      continue;
    }
    if (taskOpen) {
      if (isHookContinue(msg)) sawHookContinue = true;
      current.push(msg);
      if (isMain && isEventMessage(msg) && msg.payload.type === "task_end") {
        taskOpen = false;
      }
    }
  }
  return runs;
}

/** Filters out a predecessor run that was already active in `live.records` before our submission. */
export function excludePreLiveRun(
  runs: readonly AmspRecord[][],
  anchor: PrePostHistoryAnchor | undefined,
  keepPreLiveForSteer = false,
): AmspRecord[][] {
  if (keepPreLiveForSteer || anchor?.preLiveRunDigest === undefined) {
    return [...runs];
  }
  const predDigest = anchor.preLiveRunDigest;
  return runs.filter((r) => !r.some((m) => recordEnvelopeDigest(m) === predDigest));
}

/** Returns completed-run records strictly after `anchor`, excluding any pre-POST live predecessor run. */
export function completedPostMessages(
  messages: readonly AmspRecord[],
  anchor: PrePostHistoryAnchor | undefined,
  keepPreLiveForSteer = false,
): AmspRecord[] {
  const window = messagesAfterPreAnchor(messages, anchor);
  if (window.length === 0 || keepPreLiveForSteer || anchor?.preLiveRunDigest === undefined) {
    return window;
  }
  return excludePreLiveRun(partitionIntoRuns(window), anchor, false).flat();
}

/**
 * Selects the target Run's records from `GET /messages` (filtering after `preAnchor`, preferring
 * `observedRunAnchorKey` when the watcher already observed its own Run start on SSE, and scanning
 * forward from `preAnchor` for direct submissions so a later caller's identical prompt never
 * overrides ours).
 */
export function sliceTargetRunRecords(
  messages: readonly AmspRecord[],
  opts?: {
    expectedInputText?: string;
    afterSteeringText?: string;
    preAnchor?: PrePostHistoryAnchor;
    anchorFailed?: boolean;
    observedRunAnchorKey?: string;
    preferEarliestAfterAnchor?: boolean;
    allowInputlessFallback?: boolean;
  },
): AmspRecord[] {
  const window = messagesAfterPreAnchor(messages, opts?.preAnchor);
  if (window.length === 0) return [];
  const allRuns = partitionIntoRuns(window);
  if (allRuns.length === 0) return [];

  if (opts?.observedRunAnchorKey !== undefined) {
    for (let i = 0; i < allRuns.length; i++) {
      if (allRuns[i]!.some((m) => recordEnvelopeDigest(m) === opts.observedRunAnchorKey)) {
        return allRuns[i]!;
      }
    }
  }

  const filtered = excludePreLiveRun(
    allRuns,
    opts?.preAnchor,
    opts?.afterSteeringText !== undefined,
  );
  if (filtered.length === 0) return [];
  // When the pre-submit history GET failed (`anchorFailed`), never scan back into older historical runs.
  const runs = opts?.anchorFailed === true ? [filtered[filtered.length - 1]!] : filtered;

  if (opts?.afterSteeringText !== undefined) {
    if (opts.preferEarliestAfterAnchor && opts.preAnchor !== undefined) {
      for (let i = 0; i < runs.length; i++) {
        if (runs[i]!.some((m) => isMainDeliveredSteering(m, opts.afterSteeringText))) {
          return runs[i]!;
        }
      }
    } else {
      for (let i = runs.length - 1; i >= 0; i--) {
        if (runs[i]!.some((m) => isMainDeliveredSteering(m, opts.afterSteeringText))) {
          return runs[i]!;
        }
      }
    }
    return [];
  }
  if (opts?.expectedInputText !== undefined) {
    if (opts.preferEarliestAfterAnchor && opts.preAnchor !== undefined) {
      for (let i = 0; i < runs.length; i++) {
        if (runs[i]!.some((m) => isPlainMainUserText(m, opts.expectedInputText))) {
          return runs[i]!;
        }
      }
    } else {
      for (let i = runs.length - 1; i >= 0; i--) {
        if (runs[i]!.some((m) => isPlainMainUserText(m, opts.expectedInputText))) {
          return runs[i]!;
        }
      }
    }
    const last = runs[runs.length - 1]!;
    if (
      (opts.allowInputlessFallback === true || opts.anchorFailed === true) &&
      !last.some((m) => isPlainMainUserText(m))
    ) {
      return last;
    }
    return [];
  }
  return runs[runs.length - 1]!;
}

export function buildStateFromRecords(
  records: readonly AmspRecord[],
  afterSteeringText?: string,
  collectText = true,
  renderedToStream = false,
  minSteeringCollectIndex?: number,
): TaskWatchState {
  const state = createTaskWatchState();
  let startCollectingAt = collectText ? 0 : records.length;
  if (collectText && afterSteeringText !== undefined) {
    if (minSteeringCollectIndex !== undefined) {
      startCollectingAt = minSteeringCollectIndex;
    } else {
      startCollectingAt = records.length;
      for (let i = records.length - 1; i >= 0; i--) {
        if (isMainDeliveredSteering(records[i]!, afterSteeringText)) {
          startCollectingAt = i + 1;
          break;
        }
      }
    }
  }
  for (let i = 0; i < records.length; i++) {
    observeTaskRecord(state, records[i]!, {
      collectText: i >= startCollectingAt,
      renderedToStream,
    });
  }
  return state;
}

/** Evaluates a completed Run's records (`sliceTargetRunRecords`) into a `WatchTaskResult` and assistant texts. */
export function evaluateTaskRecords(
  records: readonly AmspRecord[],
  opts?: {
    afterSteeringText?: string;
    minSteeringIndex?: number;
    minSteeringCount?: number;
    minDeliveredSteeringCount?: number;
    sawReturnedSteering?: boolean;
    requireNonEmptyTranscript?: boolean;
  },
): { result: WatchTaskResult; texts: string[]; inCompaction: boolean } {
  let minSteeringCollectIndex: number | undefined;
  let sawSteer = true;
  if (opts?.afterSteeringText !== undefined) {
    if (opts.sawReturnedSteering === true) {
      sawSteer = false;
      minSteeringCollectIndex = records.length;
    } else {
      const searchFrom = opts.minSteeringIndex ?? 0;
      const requiredCount = Math.max(1, opts.minSteeringCount ?? 1);
      const matches: number[] = [];
      for (let i = searchFrom; i < records.length; i++) {
        if (isMainDeliveredSteering(records[i]!, opts.afterSteeringText)) {
          matches.push(i);
        }
      }
      if (matches.length >= requiredCount) {
        sawSteer = true;
        minSteeringCollectIndex = matches[requiredCount - 1]! + 1;
      } else if (
        opts.minDeliveredSteeringCount !== undefined &&
        matches.length >= opts.minDeliveredSteeringCount
      ) {
        sawSteer = true;
        minSteeringCollectIndex = matches[matches.length - 1]! + 1;
      } else {
        sawSteer = false;
        minSteeringCollectIndex = records.length;
      }
    }
  }
  const state = buildStateFromRecords(
    records,
    opts?.afterSteeringText,
    true,
    false,
    minSteeringCollectIndex,
  );
  return {
    result: finalizeWatchState(state, false, undefined, {
      ...(opts?.requireNonEmptyTranscript === true
        ? { requireNonEmptyTranscript: true, recordCount: records.length }
        : {}),
      ...(opts?.afterSteeringText !== undefined &&
      (opts.sawReturnedSteering === true || (records.length > 0 && !sawSteer))
        ? { undeliveredSteering: true }
        : {}),
    }),
    texts: state.texts,
    inCompaction: state.inCompaction,
  };
}

/**
 * Reconstructs the full active run's records when `live.omitted > 0` evicted older records from
 * the 8 MiB live-tail buffer: prepends ONLY persisted records strictly preceding `live.records[0]`
 * (never appending records written after `live.cursor` that SSE will also deliver!).
 */
export async function hydrateLiveRunRecords(
  client: ServerClient,
  sessionId: string,
  live: MessagesLiveTail,
  opts?: {
    preAnchor?: PrePostHistoryAnchor;
    anchorFailed?: boolean;
    observedRunAnchorKey?: string;
    expectedInputText?: string;
    afterSteeringText?: string;
    deadlineMs?: number;
    interruptSignal?: AbortSignal;
  },
): Promise<
  | { timedOut: true; interrupted?: boolean }
  | { timedOut: false; records: AmspRecord[]; omitted: number }
> {
  const liveRecords = (live.records ?? []) as AmspRecord[];
  const omitted = live.omitted ?? 0;
  if (omitted <= 0) {
    return { timedOut: false, records: liveRecords, omitted: 0 };
  }
  try {
    const encId = encodeURIComponent(sessionId);
    const fullRaced = await requestBounded<MessagesResponse>(
      client,
      "GET",
      `/api/sessions/${encId}/messages`,
      undefined,
      {
        ...(opts?.deadlineMs !== undefined ? { deadlineMs: opts.deadlineMs } : {}),
        ...(opts?.interruptSignal !== undefined ? { interruptSignal: opts.interruptSignal } : {}),
      },
    );
    if (fullRaced.interrupted) return { timedOut: true, interrupted: true };
    if (fullRaced.timedOut) return { timedOut: true };
    const fullMessages = fullRaced.value.messages as unknown as AmspRecord[];
    const afterPre = messagesAfterPreAnchor(fullMessages, opts?.preAnchor);
    const persisted = sliceTargetRunRecords(fullMessages, {
      ...(opts?.preAnchor !== undefined ? { preAnchor: opts.preAnchor } : {}),
      ...(opts?.anchorFailed === true ? { anchorFailed: true } : {}),
      ...(opts?.observedRunAnchorKey !== undefined
        ? { observedRunAnchorKey: opts.observedRunAnchorKey }
        : {}),
      ...(opts?.expectedInputText !== undefined
        ? {
            expectedInputText: opts.expectedInputText,
            preferEarliestAfterAnchor: true,
            allowInputlessFallback: true,
          }
        : {}),
      ...(opts?.afterSteeringText !== undefined &&
      afterPre.some((m) => isMainDeliveredSteering(m, opts.afterSteeringText))
        ? { afterSteeringText: opts.afterSteeringText }
        : {}),
    });
    if (persisted.length > 0) {
      if (liveRecords.length === 0) {
        return { timedOut: false, records: persisted, omitted };
      }
      // Find the earliest shared non-partial record in `liveRecords` inside `persisted` so we
      // prepend ONLY the evicted prefix strictly preceding `liveRecords` (never newer records
      // persisted after `live.cursor`).
      let overlapPersistedIdx = -1;
      let overlapLiveIdx = -1;
      const persistedIndexByDigest = new Map<string, number>();
      for (let i = 0; i < persisted.length; i++) {
        persistedIndexByDigest.set(recordEnvelopeDigest(persisted[i]!), i);
      }
      for (let j = 0; j < liveRecords.length; j++) {
        const idx = persistedIndexByDigest.get(recordEnvelopeDigest(liveRecords[j]!));
        if (idx !== undefined) {
          overlapPersistedIdx = idx;
          overlapLiveIdx = j;
          break;
        }
      }
      if (overlapPersistedIdx >= 0 && overlapLiveIdx >= 0) {
        const liveDigestSet = new Set(liveRecords.map(recordEnvelopeDigest));
        const evictedPrefix = persisted
          .slice(0, overlapPersistedIdx)
          .filter((r) => !liveDigestSet.has(recordEnvelopeDigest(r)));
        return { timedOut: false, records: [...evictedPrefix, ...liveRecords], omitted };
      }
      // All `liveRecords` are synthetic folded `partial_*` fragments not in `persisted`:
      // keep only `persisted` records stamped at or before `liveRecords[0].timestamp`.
      const firstLiveTs = Date.parse(liveRecords[0]!.timestamp);
      const liveDigestSet = new Set(liveRecords.map(recordEnvelopeDigest));
      const evictedPrefix = persisted.filter((r) => {
        if (liveDigestSet.has(recordEnvelopeDigest(r))) return false;
        const ts = Date.parse(r.timestamp);
        if (Number.isFinite(firstLiveTs) && Number.isFinite(ts)) {
          return ts <= firstLiveTs;
        }
        return true;
      });
      return { timedOut: false, records: [...evictedPrefix, ...liveRecords], omitted };
    }
  } catch {
    if (opts?.interruptSignal?.aborted) return { timedOut: true, interrupted: true };
    // Fall back to `liveRecords` with `omitted > 0` preserved for `taskLifecycle` fallback.
  }
  return { timedOut: false, records: liveRecords, omitted };
}

/** Computes the suffix of `records` not yet passed to `StreamRenderer`, plus compaction state at that cut. */
export function unseenSuffixAfter(
  records: readonly AmspRecord[],
  seenEnvelopeDigests: ReadonlySet<string>,
  seenPartialStartSlots: ReadonlySet<string>,
  minStartIndex = 0,
): { startIndex: number; inCompactionAtStart: boolean; matchedPartialSlotAt: number } {
  let lastSeen = -1;
  let matchedPartialSlotAt = -1;
  for (let i = 0; i < records.length; i++) {
    const rec = records[i]!;
    if (seenEnvelopeDigests.has(recordEnvelopeDigest(rec))) {
      lastSeen = i;
      continue;
    }
    const slot = partialStartSlotKey(rec);
    if (slot !== null && seenPartialStartSlots.has(slot)) {
      lastSeen = i;
      matchedPartialSlotAt = i;
    }
  }
  const startIndex = Math.max(minStartIndex, lastSeen + 1);
  const prefix = buildStateFromRecords(records.slice(0, startIndex), undefined, false, false);
  return { startIndex, inCompactionAtStart: prefix.inCompaction, matchedPartialSlotAt };
}

/**
 * Lightweight pre-POST bookmark (`GET /messages?live=run&tailLimit=1`): transfers at most 1 turn
 * (never historical inline images) and cancels immediately via `interruptSignal` on Ctrl-C.
 */
export async function capturePrePostAnchor(
  client: ServerClient,
  sessionId: string,
  interruptSignal?: AbortSignal,
): Promise<
  | { interrupted: true }
  | {
      interrupted: false;
      anchor?: PrePostHistoryAnchor;
      anchorFailed?: boolean;
      liveCursor?: string;
      liveStatus?: "idle" | "running" | "compacting";
      liveRecords: AmspRecord[];
    }
> {
  const encId = encodeURIComponent(sessionId);
  let res: MessagesResponse | undefined;
  let lastErr: unknown;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const raced = await requestBounded<MessagesResponse>(
        client,
        "GET",
        `/api/sessions/${encId}/messages?live=run&tailLimit=1`,
        undefined,
        { ...(interruptSignal !== undefined ? { interruptSignal } : {}) },
      );
      if (raced.interrupted) return { interrupted: true };
      if (raced.timedOut) {
        return { interrupted: false, anchorFailed: true, liveRecords: [] };
      }
      res = raced.value;
      break;
    } catch (err) {
      if (interruptSignal?.aborted) return { interrupted: true };
      if (err instanceof ApiError && err.status === 404) {
        return { interrupted: false, anchor: { empty: true }, liveRecords: [] };
      }
      lastErr = err;
      if (attempt === 0) {
        const waitRaced = await raceDeadline(
          new Promise<void>((r) => setTimeout(r, 150)),
          undefined,
          { ...(interruptSignal !== undefined ? { interruptSignal } : {}) },
        );
        if (waitRaced.interrupted) return { interrupted: true };
      }
    }
  }
  if (res === undefined) {
    void lastErr;
    return { interrupted: false, anchorFailed: true, liveRecords: [] };
  }
  const msgs = Array.isArray(res.messages) ? (res.messages as unknown as AmspRecord[]) : [];
  const liveCursor = res.live?.cursor;
  const liveStatus = res.live?.status;
  const liveRecords = Array.isArray(res.live?.records)
    ? (res.live.records as unknown as AmspRecord[])
    : [];
  const preLiveLead =
    liveRecords.find(
      (m) =>
        (m.origin?.length ?? 0) === 0 &&
        ((isEventMessage(m) && m.payload.type === "task_begin") || isPlainMainUserText(m)),
    ) ?? liveRecords[0];
  const preLiveRunDigest =
    liveStatus !== undefined && liveStatus !== "idle" && preLiveLead !== undefined
      ? recordEnvelopeDigest(preLiveLead)
      : undefined;
  const liveMeta = {
    ...(liveCursor !== undefined ? { liveCursor } : {}),
    ...(liveStatus !== undefined ? { liveStatus } : {}),
    liveRecords,
  };
  const extraAnchor = preLiveRunDigest !== undefined ? { preLiveRunDigest } : {};
  if (res.page !== undefined) {
    if (msgs.length === 0 && res.page.earlierTurns === 0 && res.page.before === undefined) {
      return {
        interrupted: false,
        anchor: { empty: preLiveRunDigest === undefined, ...extraAnchor },
        ...liveMeta,
      };
    }
    const last = msgs.at(-1) as (AmspRecord & { tracePosition?: TracePosLike }) | undefined;
    if (last !== undefined) {
      const lastPos = normalizeTracePos(last.tracePosition);
      return {
        interrupted: false,
        anchor: {
          empty: false,
          ...(lastPos !== undefined ? { lastTracePosition: lastPos } : {}),
          lastEnvelopeKey: recordEnvelopeDigest(last),
          ...extraAnchor,
        },
        ...liveMeta,
      };
    }
    const beforePos = decodePageBeforeCursor(res.page.before);
    return {
      interrupted: false,
      anchor: {
        empty: false,
        ...(beforePos !== undefined ? { beforeTracePosition: beforePos } : {}),
        excludeAllWithoutPosition: true,
        ...extraAnchor,
      },
      ...liveMeta,
    };
  }
  return {
    interrupted: false,
    anchor: {
      empty: msgs.length === 0 && preLiveRunDigest === undefined,
      unpagedCount: msgs.length,
      ...(msgs.length > 0 ? { lastEnvelopeKey: recordEnvelopeDigest(msgs.at(-1)!) } : {}),
      ...extraAnchor,
    },
    ...liveMeta,
  };
}

function normalizeGoalObjective(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return stripLeadingMarkerBlocks(trimmed).trim() || trimmed;
}

/**
 * Reads `GET /api/sessions/:id/goal` (bounded by `deadlineMs` with transport cancellation) when
 * `goal_finished` and the stop-hook record were missed, matching normalized `goal.objective`.
 */
export async function recoverGoalOutcome(
  client: ServerClient,
  sessionId: string,
  expectedObjective: string,
  deadlineMs?: number,
): Promise<{ timedOut: true } | { timedOut: false; goal?: GoalOutcome }> {
  try {
    const raced = await requestBounded<GoalResponse>(
      client,
      "GET",
      `/api/sessions/${encodeURIComponent(sessionId)}/goal`,
      undefined,
      { ...(deadlineMs !== undefined ? { deadlineMs } : {}) },
    );
    if (raced.timedOut || raced.interrupted) return { timedOut: true };
    const g = raced.value.goal;
    if (
      g !== null &&
      normalizeGoalObjective(g.objective) === normalizeGoalObjective(expectedObjective) &&
      (g.status === "complete" ||
        g.status === "blocked" ||
        g.status === "budget_limited" ||
        g.status === "aborted")
    ) {
      return {
        timedOut: false,
        goal: { outcome: g.status, rounds: g.rounds, tokensUsed: g.used },
      };
    }
  } catch {
    // Goal endpoint optional on minimal test doubles.
  }
  return { timedOut: false };
}
