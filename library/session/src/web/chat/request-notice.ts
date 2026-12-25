/**
 * What a model request that failed says in the conversation: one notice, a title that names
 * where it stands (「正在重试」, 「已重试」) over one plain sentence, or, once the run ended on it,
 * what happened over what to do about it (failure-help.ts), with the button that does it.
 *
 * A retry ladder is one notice from its first failure on, and for as long as it goes on it says one
 * thing: 「正在重试」 over what happened and the attempt it is at
 * (`request_end.attempt` counts every attempt, the first request included). Between one attempt
 * and the next only the count and the end of the sentence change, and its two presses, Retry now
 * and Stop retrying (granted in the main session only), keep their places:
 *
 * - waiting, a live countdown running: 「…。第 3 次尝试将在 23 秒后开始。」, and whose wait it is when
 *   the provider asked for it: 「…。它要求等 90 秒。第 3 次尝试将在 23 秒后开始。」;
 * - the attempt running, or its wait too short to count: 「…正在进行。」, Retry now held, since it
 *   has nothing to skip;
 * - over, something having followed it: 「已重试」, the record of a ladder that recovered;
 * - the run ended on it (the attempts ran out, or a stop came during a wait): the same notice a
 *   fatal error leaves, and how often it was tried.
 *
 * The provider's message is the failure details' (`RequestFailure`, the notice's 「详情」). Its
 * sentence is on the notice only where nobody can say for certain what happened.
 */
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

/** One of the two presses a retry ladder offers. */
export interface RetryAction {
  label: string;
  /**
   * The press. A returned promise keeps it spinning until it settles; one that rejects releases
   * the press, so a refused request can be tried again.
   */
  onClick: () => unknown;
  /** Something else is in flight on this surface: the press is not taken. */
  disabled?: boolean;
  /** This action's own request is in flight, as the caller knows it: it spins. */
  busy?: boolean;
}

export interface RequestNotice {
  phase: RequestNoticePhase;
  /** Where the ladder stands, in a word or two: the notice's title. */
  title: string;
  /** The sentence as it reads; while waiting, what it says once the moment has come. */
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

/** Where a failure that ended a run stands by now, and who reads it. */
export interface FailureStanding extends Pick<FailedRequest, "switchedTo" | "locked"> {
  /** Whether what helps can be pressed here (see helpText). */
  helps?: boolean;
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
  { helps = true, ...standing }: FailureStanding = {},
): RequestNotice {
  const t = S.chat.requestRetry;
  const next = item.attempt + 1;
  if (item.gaveUp === true) {
    const help = failureHelp({ ...failedOf(item), ...standing });
    return {
      ...NO_WAIT,
      phase: "gaveUp",
      title: help.what,
      text: `${S.chat.failure.tried(item.attempt)}${helpText(help, helps)}`,
      help,
    };
  }
  const what = failureWhat(failedOf(item));
  if (!goesOn)
    return {
      phase: "retried",
      title: t.titleRetried,
      text: t.retried(what, next),
      ...NO_WAIT,
    };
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
    title: t.titleRetrying,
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
 * What to do about it, or what the provider says where nobody knows what happened. A line without
 * the button, as in a subagent's own view (`helps` false), asks for nothing.
 */
const helpText = ({ words, todo }: FailureHelp, helps: boolean): string =>
  words !== null ? S.chat.failure.itSays(words) : helps ? todo : "";

/** A fatal request's notice: what happened, what to do about it, and the button that does it. */
export function llmErrorNotice(
  item: LlmErrorItem,
  { helps = true, ...standing }: FailureStanding = {},
): {
  title: string;
  text: string;
  help: FailureHelp;
} {
  const help = failureHelp({ ...failedOf(item), ...standing });
  return { title: help.what, text: helpText(help, helps), help };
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
