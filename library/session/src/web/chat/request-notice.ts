/**
 * What a model request that failed says in the conversation: one notice, a title that names
 * where it stands (「正在重试」, 「已重试」) over one plain sentence, or, once the run ended on it,
 * what happened over what to do about it (failure-help.ts), with the button that does it.
 *
 * A retry ladder is one notice from its first failure on. Its attempt is the turn's, of the
 * engine's ceiling (`request_end.attempt` counts every attempt, the first request included), so
 * the sentence is about the next attempt while it waits and the one sent after:
 *
 * - waiting, a live countdown running: 「23 秒后发起第 3/10 次请求。上次失败：…」, with Retry now
 *   and Stop retrying when the caller grants them (main session only);
 * - the attempt going out: 「正在发起第 3/10 次请求。上次失败：…」;
 * - the attempt sent: 「已发起第 3/10 次请求。上次失败：…」, which stays as the record of a ladder
 *   that recovered;
 * - the run ended on it (the attempts ran out, or a stop came during a wait): the same notice a
 *   fatal error leaves, and how often it was tried.
 *
 * The provider's message itself is never on the notice: that is the failure details'
 * (`RequestFailure`, the notice's 「详情」).
 */
import { DEFAULT_MAX_TURN_ATTEMPTS } from "@prismshadow/penguin-core/interfaces";
import type { RetryAction } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type {
  CompactionItem,
  LlmErrorItem,
  ReconnectItem,
} from "@prismshadow/penguin-web/internal";

import { failureHelp } from "./failure-help";
import type { FailureHelp } from "./failure-help";
import { httpStatusOf } from "./provider-error";
import type { RequestFailure } from "./request-failure-report";

export type RequestNoticePhase = "waiting" | "trying" | "retried" | "gaveUp";

export interface RequestRetryPresses {
  /** Skips the remaining backoff wait; offered only while the countdown runs. */
  onRetryNow?: (() => void) | undefined;
  /** Stops retrying (the session abort); offered only while the countdown runs. */
  onStop?: (() => void) | undefined;
}

export interface RequestNotice {
  phase: RequestNoticePhase;
  /** Where the ladder stands, in a word or two: the notice's title. */
  title: string;
  /** The sentence as it reads; while waiting, what it says once the moment has come. */
  text: string;
  /** `waiting`: the line for a number of seconds left; null otherwise. */
  countdown: ((seconds: number) => string) | null;
  /** `waiting`: when the next attempt runs (epoch ms); null otherwise. */
  nextAt: number | null;
  /** `waiting`: Retry now, when granted; null otherwise. */
  retryNow: RetryAction | null;
  /** `waiting`: Stop retrying, when granted; null otherwise. */
  stop: RetryAction | null;
  /** `gaveUp`: what helps now; null while the request is still being tried. */
  help: FailureHelp | null;
}

const NO_WAIT = {
  countdown: null,
  nextAt: null,
  retryNow: null,
  stop: null,
  help: null,
} as const;

export function requestNotice(
  item: ReconnectItem,
  /** When the next attempt runs (epoch ms) while a live countdown runs to it; null otherwise. */
  countdownTo: number | null,
  presses: RequestRetryPresses = {},
): RequestNotice {
  const t = S.chat.requestRetry;
  const m = DEFAULT_MAX_TURN_ATTEMPTS;
  const next = item.attempt + 1;
  const why = t.why(
    t.cause(item.errorCode ?? item.status) ?? t.unknownCause,
    httpStatusOf(item.errorMessage),
  );
  if (item.gaveUp === true) {
    const help = failureHelp(failedOf(item));
    return {
      ...NO_WAIT,
      phase: "gaveUp",
      title: help.what,
      text: `${S.chat.failure.tried(item.attempt)}${help.todo}`,
      help,
    };
  }
  if (item.retrying)
    return {
      phase: "retried",
      title: t.titleRetried,
      text: t.retried(t.sent(next, m), why),
      ...NO_WAIT,
    };
  const sending = t.retrying(t.sending(next, m), why);
  if (countdownTo === null)
    return { phase: "trying", title: t.titleRetrying, text: sending, ...NO_WAIT };
  const press = (label: string, onClick: (() => void) | undefined): RetryAction | null =>
    onClick === undefined ? null : { label, onClick };
  return {
    phase: "waiting",
    title: t.titleRetrying,
    text: sending,
    countdown: (seconds) => t.retrying(t.waiting(seconds, next, m), why),
    nextAt: countdownTo,
    retryNow: press(t.retryNow, presses.onRetryNow),
    stop: press(t.stop, presses.onStop),
    help: null,
  };
}

const failedOf = (item: ReconnectItem | LlmErrorItem) => ({
  errorCode: item.errorCode,
  status: item.kind === "reconnect" ? item.status : undefined,
  message: item.errorMessage,
  model: item.model,
});

/** A fatal request's notice: what happened, what to do about it, and the button that does it. */
export function llmErrorNotice(item: LlmErrorItem): {
  title: string;
  text: string;
  help: FailureHelp;
} {
  const help = failureHelp(failedOf(item));
  return { title: help.what, text: help.todo, help };
}

/** A ladder's failure, as its details report it. */
export function ladderFailure(item: ReconnectItem, phase: RequestNoticePhase): RequestFailure {
  return {
    phase,
    attempt: item.attempt,
    maxAttempts: DEFAULT_MAX_TURN_ATTEMPTS,
    status: item.status,
    ...failureFields(item),
  };
}

/** A fatal request's failure, as its details report it. */
export function fatalFailure(item: LlmErrorItem): RequestFailure {
  return {
    phase: "fatal",
    attempt: item.attempt ?? 1,
    maxAttempts: DEFAULT_MAX_TURN_ATTEMPTS,
    status: "fatal",
    ...failureFields(item),
  };
}

/**
 * The refused request behind a hand-off, as its details report it: the compaction row carries the
 * refused request's error pair. `retryable` is that request_end's own status: the run went on, in
 * a new context.
 */
export function handoffFailure(item: CompactionItem): RequestFailure {
  return {
    phase: "handoff",
    attempt: 1,
    maxAttempts: DEFAULT_MAX_TURN_ATTEMPTS,
    status: "retryable",
    ...failureFields(item),
  };
}

function failureFields(item: ReconnectItem | LlmErrorItem | CompactionItem) {
  return {
    ...(item.errorCode !== undefined ? { errorCode: item.errorCode } : {}),
    ...(item.errorMessage !== undefined ? { message: item.errorMessage } : {}),
    ...(item.model !== undefined ? { model: item.model } : {}),
    ...(item.atMs !== undefined ? { atMs: item.atMs } : {}),
  };
}
