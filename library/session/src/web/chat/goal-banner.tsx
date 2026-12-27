/**
 * `GoalStatusBanner`: the live goal line above the composer, a harness note (TranscriptNote)
 * across the column — objective excerpt, round count, token usage against the budget, and the
 * terminal state once the run ends. For a goal that is not persistent the stop control is the
 * regular abort (one signal spans the whole goal loop server-side). A persistent goal
 * (PRFC-0032) also lives between runs, so its line adds what a rest waits for and the time the
 * goal has run against its limit, the total once it has ended, and carries a stop of its own,
 * which also ends a goal at rest: there is no run then for the composer's stop to interrupt. It
 * goes by the width of its own column, which a panel beside the chat can make narrow on a wide
 * screen: what the rest waits for outlasts the figures there. (Round inputs themselves render as
 * regular user messages with a harness-origin caption — see message-item.tsx; no goal-specific
 * message rendering remains.)
 */
import { useEffect, useState } from "react";
import {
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
  const progress = S.chat.goalProgress(goal.rounds, tokens);
  const started = Date.parse(persistent?.startedAt ?? "");
  const deadline = Date.parse(persistent?.deadline ?? "");
  const until = live ? now : Date.parse(persistent?.endedAt ?? "");
  const elapsed = Number.isFinite(until - started)
    ? S.chat.goalElapsed(
        formatGoalDuration(until - started),
        Number.isFinite(deadline) ? formatGoalDuration(deadline - started) : null,
      )
    : null;
  const status =
    goal.status === "active" && persistent?.wrapUp
      ? S.chat.goalWrappingUp
      : S.chat.goalStatus[goal.status];
  // The work started last comes first: a server that runs all along was there before it.
  const awaited = goal.status === "resting" ? [...(persistent?.awaiting ?? [])].reverse() : [];
  const waiting = awaited.length > 0 ? S.chat.goalWaitingFor(awaited.join(" · ")) : null;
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
    <div className="@container anim-fade mb-2">
      <TranscriptNote
        width="fill"
        mark={GOAL_ICON}
        label={S.chat.goalLabel}
        subject={goal.objective}
        truncate
        meta={persistent ? [] : [progress]}
        end={
          <>
            {/* A persistent goal's own facts, in the note's detail ink. In a narrow column the
                figures give way first, then what the rest waits for, which stays on the state's
                own hint: the objective, the state and the stop are always in view. */}
            {persistent && (
              <span
                data-slot="detail"
                className={`min-w-0 truncate text-fg-subtle ${waiting !== null ? "hidden @2xl:block" : ""}`}
              >
                {progress}
              </span>
            )}
            {waiting !== null && (
              // Shares the room with the objective: both truncate. The tooltip has the whole list.
              <span
                data-slot="detail"
                data-tooltip={waiting}
                data-tooltip-content="text"
                data-tooltip-extra={awaited.length > 1}
                className="hidden min-w-0 max-w-[45%] text-fg-subtle @md:flex @2xl:max-w-[35%]"
              >
                <span className="truncate">{S.chat.goalWaitingFor(awaited[0]!)}</span>
                {awaited.length > 1 && (
                  <span className="shrink-0 pl-1">{`+${awaited.length - 1}`}</span>
                )}
              </span>
            )}
            {elapsed !== null && (
              <span data-slot="detail" className="hidden shrink-0 text-fg-subtle @2xl:block">
                {elapsed}
              </span>
            )}
            <Pill
              tone={STATUS_TONE[goal.status]}
              {...(waiting !== null ? { tooltip: waiting } : {})}
            >
              {status}
            </Pill>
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
                  // The composer's stop, at the line's size: a filled rounded square.
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden className="block">
                    <rect x="1" y="1" width="8" height="8" rx="1.5" fill="currentColor" />
                  </svg>
                )}
              </InlineIconButton>
            )}
          </>
        }
      />
    </div>
  );
}
