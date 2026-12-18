/**
 * `GoalStatusBanner`: the live goal line above the composer, a harness note (TranscriptNote)
 * across the column — objective excerpt, round count, token usage against the budget, and the
 * terminal state once the run ends. For a goal that is not persistent the stop control is the
 * regular abort (one signal spans the whole goal loop server-side). A persistent goal
 * (PRFC-0016) also lives between runs, so its line adds what a rest waits for and the time the
 * goal has run against its limit, and carries a stop of its own, which also ends a goal at rest:
 * there is no run then for the composer's stop to interrupt. (Round inputs themselves render as
 * regular user messages with a harness-origin caption — see message-item.tsx; no goal-specific
 * message rendering remains.)
 */
import { useEffect, useState } from "react";
import {
  GlyphIcon,
  ICONS,
  InlineIconButton,
  Pill,
  Spinner,
  TranscriptNote,
  type ToneName,
} from "@prismshadow/penguin-ui";
import { S, humanizeTokens, stopGoal, toastApiError } from "@prismshadow/penguin-web/internal";

import {
  GOAL_ICON,
  UNLIMITED_BUDGET,
  formatGoalDuration,
  isGoalLive,
  type GoalBannerState,
} from "./goal-use";

/** A run still going is neutral; one that ended reached its goal or stopped short of it. */
const STATUS_TONE: Record<GoalBannerState["status"], ToneName> = {
  active: "neutral",
  resting: "neutral",
  complete: "success",
  blocked: "attention",
  budget_limited: "attention",
  time_limited: "attention",
  cancelled: "neutral",
  aborted: "attention",
};

/** The wall clock, re-read every `everyMs` while `on`: a resting goal's elapsed time moves with nothing on the stream. */
function useNow(on: boolean, everyMs = 15_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(timer);
  }, [on, everyMs]);
  return now;
}

export function GoalStatusBanner({
  goal,
  sessionId = null,
}: {
  goal: GoalBannerState;
  /** The Session whose goal this is: what a persistent goal's stop addresses. */
  sessionId?: string | null;
}) {
  const persistent = goal.persistent;
  const live = isGoalLive(goal);
  const now = useNow(persistent !== undefined && live);
  const [stopping, setStopping] = useState(false);
  const tokens =
    goal.budget > 0 && goal.budget !== UNLIMITED_BUDGET
      ? `${humanizeTokens(goal.used)}/${humanizeTokens(goal.budget)}`
      : humanizeTokens(goal.used);
  const started = persistent ? Date.parse(persistent.startedAt) : NaN;
  const deadline = persistent?.deadline ? Date.parse(persistent.deadline) : NaN;
  const elapsed =
    live && Number.isFinite(started)
      ? S.chat.goalElapsed(
          formatGoalDuration(now - started),
          Number.isFinite(deadline) ? formatGoalDuration(deadline - started) : null,
        )
      : null;
  const waiting =
    goal.status === "resting" && persistent && persistent.awaiting.length > 0
      ? S.chat.goalWaitingFor(persistent.awaiting.join(", "))
      : null;
  const stop = async (id: string) => {
    setStopping(true);
    try {
      await stopGoal(id);
    } catch (e) {
      toastApiError(e);
    } finally {
      setStopping(false);
    }
  };
  return (
    <TranscriptNote
      className="anim-fade mb-2"
      width="fill"
      mark={GOAL_ICON}
      label={S.chat.goalLabel}
      subject={goal.objective}
      truncate
      meta={[waiting, S.chat.goalProgress(goal.rounds, tokens), elapsed]}
      end={
        <>
          <Pill tone={STATUS_TONE[goal.status]}>{S.chat.goalStatus[goal.status]}</Pill>
          {persistent && live && sessionId !== null && (
            <InlineIconButton
              label={S.chat.goalStop}
              disabled={stopping}
              onClick={() => void stop(sessionId)}
              className="shrink-0"
            >
              {stopping ? (
                <Spinner size="sm" label={S.chat.goalStop} />
              ) : (
                <GlyphIcon d={ICONS.square} />
              )}
            </InlineIconButton>
          )}
        </>
      }
    />
  );
}
