/**
 * Work that goes on behind the conversation — subagents the agent started in the background — as
 * a tray on the composer's top edge: it stays in view while the transcript scrolls, it moves no
 * message, and it leaves when the work is over.
 *
 * - One task is one row: its state, its title, what it is doing, how long it has been at work,
 *   and Stop. Pressing the row opens the task.
 * - Several are one summary line (`summary`): how many, their titles, the time any of them was
 *   at work and Stop for all of them. Pressing it unfolds the rows, at most five in view; the rest scroll.
 *
 * Every line has the same height, and a settled row keeps the place Stop had, so nothing moves
 * when a task ends. The title gives way last: what a task is doing is cut first, then its title;
 * the time and Stop keep their size.
 */
import type { ReactNode } from "react";
import { InlineIconButton } from "../../actions/button/inline-icon-button";
import {
  DURATION_TEXT_CLASS,
  DurationSlot,
  formatDurationLive,
} from "../../feedback/duration-slot/duration-slot";
import { Chevron } from "../../icons/chevron/chevron";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { StatusIcon } from "../../icons/status-icon/status-icon";
import type { RunState } from "../../icons/status-icon/status-icon";
import { COMPOSER_TRAY_CLASS } from "../composer-tray";

/** `waiting` waits for the person (an approval); `queued` waits for other work and asks nothing. */
export type BackgroundTaskState = RunState | "queued";

/** What a row and the summary line share. */
export interface BackgroundTaskLine {
  state: BackgroundTaskState;
  /** The state in words: the glyph's accessible name and tooltip. */
  stateLabel: string;
  title: ReactNode;
  /** What is going on, in the quieter ink: the first thing to be cut. */
  detail?: ReactNode;
  /** While it works: the moment, on this machine's clock, from which the live time counts. */
  sinceMs?: number;
  /** While it waits: the time so far, which stands still in the live time's form; none below a second. */
  pausedMs?: number;
  /** The settled time of work that is over. */
  durationMs?: number;
  /** Left out: there is nothing to stop, and Stop's place stays empty. */
  onStop?: () => void;
  /** Stop's accessible name and tooltip. */
  stopLabel: string;
  /** A stop has been asked for and has not taken effect: Stop waits. */
  stopping?: boolean;
}

export interface BackgroundTaskRow extends BackgroundTaskLine {
  id: string;
  onOpen: () => void;
}

export interface BackgroundTraySummary extends BackgroundTaskLine {
  open: boolean;
  onToggle: () => void;
}

function StateGlyph({ state, label }: { state: BackgroundTaskState; label: string }) {
  if (state !== "queued") return <StatusIcon state={state} label={label} />;
  return (
    <span
      role="img"
      aria-label={label}
      data-tooltip={label}
      className="flex shrink-0 text-fg-subtle"
    >
      <GlyphIcon d={ICONS.hourglass} size={14} />
    </span>
  );
}

function Line({
  line,
  onPress,
  open,
}: {
  line: BackgroundTaskLine;
  onPress: () => void;
  /** The summary line's: whether its rows show. */
  open?: boolean;
}) {
  const { state, stateLabel, title, detail, sinceMs, pausedMs, durationMs, onStop, stopLabel } =
    line;
  return (
    <div className="flex h-8 min-w-0 items-center gap-1 px-3 text-sm">
      <button
        type="button"
        onClick={onPress}
        {...(open !== undefined ? { "aria-expanded": open } : {})}
        className="group flex h-full min-w-0 flex-1 items-center gap-2 text-left"
      >
        <StateGlyph state={state} label={stateLabel} />
        {/* One line high: a detail with no room for a few words wraps out of sight, whole. */}
        <span className="flex h-5 min-w-0 flex-1 flex-wrap gap-x-2 overflow-hidden">
          <span className="flex min-w-0 max-w-full items-center gap-2">
            <span className="min-w-0 truncate text-fg-muted transition-colors duration-150 group-hover:text-fg">
              {title}
            </span>
            {open !== undefined && (
              <span className="flex shrink-0 text-fg-subtle">
                <Chevron open={open} size={12} />
              </span>
            )}
          </span>
          <span className="min-w-0 flex-[1_1_4rem] truncate text-xs leading-5 text-fg-subtle">
            {detail}
          </span>
        </span>
        {pausedMs !== undefined ? (
          pausedMs >= 1000 && (
            <span className={`shrink-0 ${DURATION_TEXT_CLASS}`}>
              {formatDurationLive(pausedMs)}
            </span>
          )
        ) : (
          <DurationSlot
            running={durationMs === undefined}
            {...(sinceMs !== undefined ? { sinceMs } : {})}
            {...(durationMs !== undefined ? { durationMs } : {})}
          />
        )}
      </button>
      {onStop ? (
        <InlineIconButton label={stopLabel} disabled={line.stopping === true} onClick={onStop}>
          <GlyphIcon d={ICONS.stopCircle} size={14} />
        </InlineIconButton>
      ) : (
        <span aria-hidden className="size-5 shrink-0" />
      )}
    </div>
  );
}

export function BackgroundTray({
  label,
  rows,
  summary,
}: {
  /** The tray's accessible name. */
  label: string;
  rows: readonly BackgroundTaskRow[];
  /** The line several tasks fold into; left out for a single one, whose row is the tray. */
  summary?: BackgroundTraySummary;
}) {
  if (rows.length === 0) return null;
  return (
    <section aria-label={label} data-composer-tray="" className={`${COMPOSER_TRAY_CLASS} py-1`}>
      {summary && <Line line={summary} onPress={summary.onToggle} open={summary.open} />}
      {(!summary || summary.open) && (
        <ul className={`flex flex-col ${summary ? "max-h-40 overflow-y-auto" : ""}`}>
          {rows.map((row) => (
            <li key={row.id}>
              <Line line={row} onPress={row.onOpen} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
