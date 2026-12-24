/**
 * A subagent's state and its time, drawn the same wherever the subagent appears: the composer's
 * background tray, its row in the reply, and the agents panel.
 *
 * `TaskStateIcon` is `StatusIcon` with one more state, `queued`: a task that waits for other work
 * and asks nothing of the reader, so its hourglass recedes where the one for an approval calls.
 * `TaskTime` counts while the task works, stands still while it waits (nothing below a second: it
 * has not begun), and settles once it is over.
 */
import {
  DURATION_TEXT_CLASS,
  DurationSlot,
  formatDurationLive,
} from "../../feedback/duration-slot/duration-slot";
import { GlyphIcon } from "../glyph-icon/glyph-icon";
import { ICONS } from "../icons";
import { StatusIcon } from "../status-icon/status-icon";
import type { RunState, StatusIconSize } from "../status-icon/status-icon";

/** `waiting` waits for the person (an approval); `queued` waits for other work and asks nothing. */
export type TaskState = RunState | "queued";

const QUEUED_SIZE = { xs: 10, sm: 12, md: 14 } as const;

export function TaskStateIcon({
  state,
  size = "md",
  label,
}: {
  state: TaskState;
  size?: StatusIconSize;
  /** Names the state for assistive technology and the tooltip; omit it beside a name that does. */
  label?: string | undefined;
}) {
  if (state !== "queued")
    return <StatusIcon state={state} size={size} {...(label !== undefined ? { label } : {})} />;
  return (
    <span
      {...(label === undefined
        ? { "aria-hidden": true }
        : { role: "img" as const, "aria-label": label, "data-tooltip": label })}
      className="flex shrink-0 text-fg-subtle"
    >
      <GlyphIcon d={ICONS.hourglass} size={QUEUED_SIZE[size]} />
    </span>
  );
}

export interface TaskTimes {
  /** While it works: the moment, on this machine's clock, from which the time counts up. */
  sinceMs?: number;
  /** While it waits: the time so far. */
  pausedMs?: number;
  /** Once it is over: the time it took. */
  durationMs?: number;
}

export function TaskTime({ sinceMs, pausedMs, durationMs }: TaskTimes) {
  if (durationMs === undefined && pausedMs !== undefined) {
    if (pausedMs < 1000) return null;
    return (
      <span className={`shrink-0 ${DURATION_TEXT_CLASS}`}>{formatDurationLive(pausedMs)}</span>
    );
  }
  return (
    <DurationSlot
      running={durationMs === undefined}
      {...(sinceMs !== undefined ? { sinceMs } : {})}
      {...(durationMs !== undefined ? { durationMs } : {})}
    />
  );
}
