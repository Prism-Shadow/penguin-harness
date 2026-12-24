/**
 * The time some of a conversation's subagents were at work, as a clock can show it: counting while
 * one of them works, standing still while they all wait. Taken together, what ran side by side
 * counts once, as in the header's figure for the whole conversation (session-work.ts), which the
 * subagents' own can therefore never pass.
 */
import { subagentsWorking, subagentsWorkMs } from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";

export interface WorkTime {
  /** While one works: the moment, on this machine's clock, from which the time counts up. */
  sinceMs?: number;
  /** While none does: the time so far. */
  pausedMs?: number;
}

export function workTime(
  model: StreamModel,
  subs: readonly StreamModel[],
  nowMs: number,
): WorkTime {
  const workMs = subagentsWorkMs(model, subs, nowMs);
  return subagentsWorking(subs) ? { sinceMs: nowMs - workMs } : { pausedMs: workMs };
}
