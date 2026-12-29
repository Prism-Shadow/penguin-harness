/**
 * What a model request that failed says in the conversation: one notice line, in the shape of
 * the stop marker 「[已中断]：在等待重试时停止」 — a bracketed label, where it stands, and why in
 * short — while the request is being retried or once it was; and, once the run ended on it, what
 * happened and what to do about it (failure-help.ts), with the button that does it.
 *
 * A retry ladder is one line from its first failure on, and for as long as it goes on it says one
 * thing: 「[重试中]」, what happened and the attempt it is at
 * (`request_end.attempt` counts every attempt, the first request included). Between one attempt
 * and the next only the count and the end of the sentence change, and its two presses, Retry now
 * and Stop retrying (granted in the main session only), stay:
 *
 * - waiting, a live countdown running: 「…。第 3 次尝试将在 23 秒后开始。」, and whose wait it is when
 *   the provider asked for it: 「…。它要求等 90 秒。第 3 次尝试将在 23 秒后开始。」;
 * - the attempt running, or its wait too short to count: 「…正在进行。」, Retry now held, since it
 *   has nothing to skip;
 * - over, something having followed it: 「[已重试]」, the record of a ladder that recovered;
 * - the run ended on it (the attempts ran out, or a stop came during a wait): the same line a
 *   fatal error leaves, and how often it was tried.
 *
 * The provider's message is the failure details' (`RequestFailure`, the line's 「[详情]」). Its
 * sentence is on the line only where a run ended on it and nobody can say for certain what
 * happened.
 */
import type { RetryAction } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import type {
  CompactionItem,
  LlmErrorItem,
  ReconnectItem,
} from "@prismshadow/penguin-web/internal";

import { failureHelp, failureWhat } from "./failure-help";
import type { FailedRequest, FailureHelp } from "./failure-help";
import { askedWaitOf } from "./provider-error";
import type { RequestFailure } from "./request-failure-report";

export type RequestNoticePhase = "waiting" | "trying" | "retried" | "gaveUp";

export interface RequestRetryPresses {
  /** Skips the remaining backoff wait. */
  onRetryNow?: (() => void) | undefined;
  /** Stops retrying (the session abort). */
  onStop?: (() => void) | undefined;
}

/** Where a failure stands in the conversation by now. */
export interface FailureStanding extends Pick<FailedRequest, "switchedTo" | "locked"> {
  last?: boolean;
  /** Whether what helps can be pressed there; not in a subagent's own view. */
  helps?: boolean;
}

export interface RequestNotice {
  phase: RequestNoticePhase;
  /** The line as it reads; while waiting, what it says once the moment has come. */
  text: string;
  /** `waiting`: the line for a number of seconds left; null otherwise. */
  countdown: ((seconds: number) => string) | null;
  /**
   * While it goes on: the sentence at its longest, the wait's. Whoever draws the notice keeps room for
   * it, so that the notice has one height whichever of the two it says.
   */
  longest: string | null;
  /** `waiting`: when the next attempt runs (epoch ms); null otherwise. */
  nextAt: number | null;
  /** While it goes on: Retry now, when granted, held while an attempt runs; null otherwise. */
  retryNow: RetryAction | null;
  /** While it goes on: Stop retrying, when granted; null otherwise. */
  stop: RetryAction | null;
  /** `gaveUp`: what helps now; null while the request is still being tried. */
  help: FailureHelp | null;
}

const NO_WAIT = {
  countdown: null,
  longest: null,
  nextAt: null,
  retryNow: null,
  stop: null,
  help: null,
} as const;

/**
 * Whether a ladder still goes on: it waits for its next attempt, or that attempt runs and nothing
 * has come of it. `last`: the transcript's last step, in a run that is still going.
 */
export function ladderGoesOn(item: ReconnectItem, last: boolean): boolean {
  return item.gaveUp !== true && (!item.retrying || last);
}

export function requestNotice(
  item: ReconnectItem,
  /** When the next attempt runs (epoch ms) while a live countdown runs to it; null otherwise. */
  countdownTo: number | null,
  presses: RequestRetryPresses = {},
  /** Whether the ladder still goes on (ladderGoesOn). */
  goesOn = ladderGoesOn(item, false),
  /**
   * `gaveUp`: whether the conversation still stands on it (what to do is said only while it is
   * there to do), and the model it went on to since.
   */
  { last = true, helps = true, ...standing }: FailureStanding = {},
): RequestNotice {
  const t = S.chat.requestRetry;
  const next = item.attempt + 1;
  if (item.gaveUp === true) {
    const help = failureHelp({ ...failedOf(item), ...standing });
    const f = S.chat.failure;
    return {
      ...NO_WAIT,
      phase: "gaveUp",
      text: f.line(help.what, `${f.tried(item.attempt)}${whatNow(item, help, last, helps)}`),
      help,
    };
  }
  const what = failureWhat(failedOf(item));
  if (!goesOn) return { phase: "retried", text: t.retried(what, next), ...NO_WAIT };
  const waits = countdownTo !== null;
  const { onRetryNow, onStop } = presses;
  // The wait is the provider's where it asked for no less than what is waited.
  const asked = askedWaitOf(item.errorMessage);
  const theirs = asked !== null && asked * 1000 >= (item.plannedDelayMs ?? 0);
  const asks = theirs ? S.chat.failure.asksToWait(asked) : "";
  const waiting = (seconds: number) => t.waiting(what, seconds, next, asks);
  // A long wait is counted in minutes, and its last two in seconds.
  const planned = Math.max(10, Math.ceil((item.plannedDelayMs ?? 0) / 1000));
  return {
    phase: waits ? "waiting" : "trying",
    text: t.trying(what, next),
    countdown: waits ? waiting : null,
    longest: [waiting(planned), waiting(Math.min(planned, 119))].reduce((a, b) =>
      b.length > a.length ? b : a,
    ),
    nextAt: countdownTo,
    retryNow:
      onRetryNow === undefined
        ? null
        : { label: t.retryNow, onClick: onRetryNow, disabled: !waits },
    stop: onStop === undefined ? null : { label: t.stop, onClick: onStop },
    help: null,
  };
}

const failedOf = (item: ReconnectItem | LlmErrorItem) => ({
  errorCode: item.errorCode,
  status: item.kind === "reconnect" ? item.status : undefined,
  message: item.errorMessage,
  model: item.model,
});

/**
 * What follows what happened: what to do about it while that is there to do, or the provider's own
 * sentence where nobody knows; that it was sent again, once it was. A line without the button asks
 * for nothing.
 */
function whatNow(
  item: ReconnectItem | LlmErrorItem,
  help: FailureHelp,
  last: boolean,
  helps: boolean,
): string {
  const t = S.chat.failure;
  if (item.sentAgainAtMs !== undefined) return t.sentAgain;
  if (!last) return "";
  return help.words !== null ? t.itSays(help.words) : helps ? help.todo : "";
}

/** A fatal request's line: what happened, what to do about it, and the button that does it. */
export function llmErrorNotice(
  item: LlmErrorItem,
  { last = true, helps = true, ...standing }: FailureStanding = {},
): { text: string; help: FailureHelp } {
  const help = failureHelp({ ...failedOf(item), ...standing });
  return { text: S.chat.failure.line(help.what, whatNow(item, help, last, helps)), help };
}

/** A ladder's failure, as its details report it. */
export function ladderFailure(item: ReconnectItem, phase: RequestNoticePhase): RequestFailure {
  return {
    phase,
    attempt: item.attempt,
    status: item.status,
    ...failureFields(item),
  };
}

/** A fatal request's failure, as its details report it. */
export function fatalFailure(item: LlmErrorItem): RequestFailure {
  return {
    phase: "fatal",
    attempt: item.attempt ?? 1,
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
