import { SessionElapsed, sessionElapsedSplit } from "../session-stats";
import { useEffect, useState, type ReactNode } from "react";

import {
  humanizeDuration,
  humanizeDurationLive,
  humanizeTokens,
  liveSessionElapsedMs,
  sessionElapsedBreakdown,
} from "@prismshadow/penguin-web/internal";
import type { StreamModel, TaskStatsTracker } from "@prismshadow/penguin-web/internal";

import type { CostStatDisplay } from "../header-stats";

export const PROCESS_POLL_MS = 15_000;

export interface HeaderStats {
  tokensText: string;
  /** The token total `tokensText` formats. */
  tokens: number;
  /** The cost `costText` formats, in USD; null with it. */
  costUsd: number | null;
  /**
   * Whether a change of these figures now is one the reader watches (LiveNumber counts it): the
   * history has loaded. `scope` is the conversation they belong to.
   */
  counting: boolean;
  scope: string | null;
  /** Formatted session cost; null = nothing to show yet for this session (see header-stats.ts). */
  costText: string | null;
  /** Server-reported "some usage had no pricing" flag riding the shown figure (the chip's `*`). */
  costUncosted: boolean;
  elapsedNode: ReactNode;
  /** The same time for the bar, where it keeps its place while it ticks. */
  elapsedInBar: ReactNode;
  /**
   * The elapsed time's API / tool breakdown, already parenthesised, or null when neither
   * component has anything to report yet (a conversation that has not run shows the bare
   * time rather than a row of zeroes). Printed in the details card only: the chip is the
   * card's trigger and shows the total alone.
   */
  elapsedSplit: ReactNode | null;
}

export function headerStats(
  model: StreamModel,
  cost: CostStatDisplay,
  live: { counting: boolean; scope: string | null } = { counting: false, scope: null },
): HeaderStats {
  const stats = model.stats;
  const tokens = stats.sessionTotal + stats.subagentTotal;
  const elapsed = {
    stats,
    taskOpen: model.taskOpen,
    taskStartLocalMs: model.taskStartLocalMs,
  };
  return {
    tokensText: humanizeTokens(tokens),
    tokens,
    costText: cost.costText,
    costUsd: cost.costUsd,
    costUncosted: cost.costUncosted,
    counting: live.counting,
    scope: live.scope,
    elapsedNode: <SessionElapsed {...elapsed} />,
    elapsedInBar: <SessionElapsed {...elapsed} room />,
    elapsedSplit: sessionElapsedSplit(elapsed),
  };
}

/**
 * Asks until there is an answer: again 1 s after a failure, then 2 s, at most 30 s apart. Null once
 * `ended` says that nobody waits for it any more. `failed` hears of every failure meanwhile.
 */
export async function readUntilAnswered<T>(
  read: () => Promise<T>,
  ended: () => boolean,
  failed: () => void,
): Promise<T | null> {
  for (let wait = 1_000; !ended(); wait = Math.min(wait * 2, 30_000)) {
    try {
      const answer = await read();
      return ended() ? null : answer;
    } catch {
      if (!ended()) failed();
      await new Promise((resolve) => window.setTimeout(resolve, wait));
    }
  }
  return null;
}
