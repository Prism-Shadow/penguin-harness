/**
 * What a failed model request says in the conversation: one sentence while it is tried again, and
 * once the run has ended on it what happened and what to do about it (failure-help.ts). All
 * attempts are one notice: only the count and the end of its sentence change, and its presses stay
 * in place. The provider's own words are in the details; they are here only where nobody can say
 * for certain what happened.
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
  /** A promise keeps it spinning until it settles; one that rejects lets it be pressed again. */
  onClick: () => unknown;
  /** Something else is in flight on this surface: the press is not taken. */
  disabled?: boolean;
  /** This action's own request is in flight, as the caller knows it: it spins. */
  busy?: boolean;
}

export interface RequestNotice {
  phase: RequestNoticePhase;
  /** What happened, over what to do about it; null on a line, which says all of it in one sentence. */
  title: string | null;
  /** The sentence as it reads; while waiting, what it says once the moment has come. */
  text: string;
  /** `waiting`: the line for a number of seconds left; null otherwise. */
  countdown: ((seconds: number) => string) | null;
  /** The longest its sentence gets: the notice keeps room for it, so its height stays. */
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
 * It waits for the next attempt, or that runs with nothing come of it. `last`: it is the last step
 * of a run that goes on.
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
      title: null,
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
    title: null,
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
 * What to do about it, or what the provider says where nobody knows. Without the button (`helps`)
 * nothing is asked for.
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

/** The refused request behind a hand-off. `retryable`, as the run went on in a new context. */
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
