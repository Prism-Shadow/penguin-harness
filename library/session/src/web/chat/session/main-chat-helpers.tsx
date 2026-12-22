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
  /** Whether a Task is running, so the figures may still grow. */
  taskOpen: boolean;
  /** Formatted session cost; null = nothing to show yet for this session (see header-stats.ts). */
  costText: string | null;
  /** Server-reported "some usage had no pricing" flag riding the shown figure (the chip's `*`). */
  costUncosted: boolean;
  elapsedNode: ReactNode;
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
  return {
    tokensText: humanizeTokens(tokens),
    tokens,
    costText: cost.costText,
    costUsd: cost.costUsd,
    costUncosted: cost.costUncosted,
    counting: live.counting,
    scope: live.scope,
    taskOpen: model.taskOpen,
    elapsedNode: (
      <SessionElapsed
        stats={stats}
        taskOpen={model.taskOpen}
        taskStartLocalMs={model.taskStartLocalMs}
      />
    ),
    elapsedSplit: sessionElapsedSplit({
      stats,
      taskOpen: model.taskOpen,
      taskStartLocalMs: model.taskStartLocalMs,
    }),
  };
}

export const STAT_PATHS_PER_REQUEST = 100;
