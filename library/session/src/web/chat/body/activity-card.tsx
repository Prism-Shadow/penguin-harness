/**
 * The transcript's activity card on the kit's Trace anatomy: everything that streams through the
 * transcript as work rather than as words. The agent's run (a run of thinking and tool steps
 * between two pieces of its reply, its title doubling as the state: "Running", "Done") and a
 * harness event (an MCP connection, a compaction, a background task settling, a message the
 * harness wrote) are one line with a mark, a title, the facts after it (a count, one line of
 * detail, the duration) and, when there is more, a chevron that opens an indented body.
 *
 * The body is one of two shapes, or none: `rows`, the activity's own steps (each its own Trace
 * line one level in), or `children`, one piece the caller styles. With neither the line is still.
 * A failure's presses (its Report issue) follow the line when it does not open, and close the
 * open body when it does — a press cannot sit inside the line's button.
 *
 * Expand policy (kept from the UI package's activity group): open while running, folded once
 * settled, the reader's toggle kept; forced open while a step waits on the reader (`pending`) or a
 * search of the transcript needs every row mounted (`stepNavigation.revealAll`), the reader's own
 * choice coming back once the reason has gone. A work group has three display modes: Standard
 * lists the steps closed, Expanded opens every step, Compact keeps the current step in the line.
 * The group holds each step's disclosure and tells a step whether the reader opened it or the mode
 * did, so a folded value is fetched only for a step the reader asked for.
 *
 * Closing a card whose line has scrolled out of view lands the view back on the card.
 */
import { useRef, useState } from "react";
import type { Key, ReactNode } from "react";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceLine,
  TraceTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";

import { DurationText, HeldRow, RunMark, type RunState } from "./transcript-parts";

export const DEFAULT_ACTIVITY_DISPLAY_MODE = "standard";
export type ActivityDisplayMode = "standard" | "expanded" | "compact";
export type ActivityKind = "thinking" | "tool" | "event";

/** What the Compact line says about the current step. */
export interface ActivityStepSummary {
  kind?: ActivityKind;
  label: string;
  state: RunState;
  stateLabel?: string | undefined;
  description?: string | undefined;
  path?: { short: string; full: string } | undefined;
}

/** One of the activity's steps under the line, keyed for React. */
export interface ActivityGroupRow {
  key: Key;
  content: ReactNode;
  summary?: ActivityStepSummary | (() => ActivityStepSummary | undefined);
  needsAction?: boolean;
  active?: boolean;
}

export interface ActivityStepNavigation {
  /** The total time's name, as its tooltip and to a screen reader; the line shows the time alone. */
  elapsed: string;
  /** Expose every step to a search of this transcript, preserving the reading position. */
  revealAll: boolean;
}

export interface ActivityGroupProps {
  kind: ActivityKind;
  /** Running while it may still change (the caller decides), then done, failed or stopped. */
  state: RunState;
  /** A step is in flight right now: the clock ticks. Defaults to `state === "running"`. */
  stepRunning?: boolean;
  /** A fixed phrase that doubles as the state ("Running", "Compacted"). */
  title: string;
  /** The mark's accessible name and tooltip, when the title does not already say the state. */
  stateLabel?: string | undefined;
  /** A mark naming the activity in place of the run mark (a harness message's hook). */
  mark?: ReactNode;
  /** A settled activity that needs the reader's attention (said by its `mark`). */
  attention?: boolean;
  /** A count as words ("3 steps"), hidden below `sm`. */
  count?: string | undefined;
  /** One line of status or result, where names go; truncating, its full text a hover away. */
  detail?: string | undefined;
  startMs?: number | undefined;
  durationMs?: number | undefined;
  pending?: boolean;
  rows?: readonly ActivityGroupRow[];
  displayMode?: ActivityDisplayMode;
  terminal?: { state: "done" | "failed" | "stopped"; label: string; durationMs?: number } | undefined;
  stepNavigation?: ActivityStepNavigation;
  children?: ReactNode;
  actions?: ReactNode;
}

/** The run state as the head's `data-state` hook reads it: running, done or error. */
function hookState(state: RunState): "running" | "done" | "error" {
  if (state === "failed") return "error";
  return state === "running" || state === "waiting" ? "running" : "done";
}

/**
 * Whether the value has changed since the first render: a change the reader watched arrives
 * under `data-reveal`, a card that loads already settled does not.
 */
function useArrived<T>(value: T): boolean {
  const [first] = useState(value);
  const [changed, setChanged] = useState(false);
  const differs = !Object.is(first, value);
  if (differs && !changed) setChanged(true);
  return changed || differs;
}

interface ReadingState {
  mode: ActivityDisplayMode;
  open: boolean | null;
  disclosures: ReadonlyMap<Key, boolean>;
}

const initialReading = (mode: ActivityDisplayMode): ReadingState => ({
  mode,
  open: null,
  disclosures: new Map(),
});

/** A detail that truncates, with its whole text one hover away. */
function Detail({ text, full = text, mono = false }: { text: string; full?: string; mono?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <TraceDescription
            data-slot="detail"
            className={cn("min-w-0 shrink truncate", mono && "font-mono text-xs")}
          />
        }
      >
        {text}
      </TooltipTrigger>
      <TooltipContent className={cn("max-w-md wrap-anywhere", mono && "font-mono")}>{full}</TooltipContent>
    </Tooltip>
  );
}

export function ActivityGroup({
  kind,
  state,
  stepRunning,
  title,
  stateLabel,
  mark,
  attention = false,
  count,
  detail,
  startMs,
  durationMs,
  pending = false,
  rows,
  stepNavigation,
  displayMode: preference = DEFAULT_ACTIVITY_DISPLAY_MODE,
  terminal,
  children,
  actions,
}: ActivityGroupProps) {
  const running = state === "running";
  const inFlight = stepRunning ?? running;
  const displayMode = stepNavigation ? preference : DEFAULT_ACTIVITY_DISPLAY_MODE;
  const [view, setView] = useState(() => initialReading(displayMode));
  if (view.mode !== displayMode) setView(initialReading(displayMode));
  const rootRef = useRef<HTMLDivElement>(null);
  const hasChildren = children !== undefined && children !== null;
  const expandable = rows !== undefined || hasChildren;
  const hasActions = actions !== undefined && actions !== null;

  const compact = displayMode === "compact";
  const finding = !!stepNavigation?.revealAll;
  const currentRow =
    compact && running && !terminal && !finding
      ? (rows?.findLast((row) => row.active) ?? rows?.at(-1))
      : undefined;
  const rawSummary = currentRow?.summary;
  const stepSummary = typeof rawSummary === "function" ? rawSummary() : rawSummary;
  const summary: ActivityStepSummary = terminal ?? stepSummary ?? { label: title, state };
  const shown =
    expandable &&
    (finding ||
      (compact
        ? (view.open ?? pending)
        : pending || (view.open ?? (displayMode === "expanded" || running))));

  function toggle() {
    const landOnClose = shown && !finding && (compact || !pending);
    setView((prior) => ({ ...prior, open: !shown }));
    if (landOnClose) {
      // Once the fold has run: a card closed from its pinned line is brought back into view.
      window.setTimeout(() => rootRef.current?.scrollIntoView({ block: "nearest" }), 260);
    }
  }

  function heldRows(): readonly ActivityGroupRow[] {
    if (!stepNavigation) return rows ?? [];
    return (rows ?? []).map((row) => {
      const chosen = view.disclosures.get(row.key);
      const expanded = chosen ?? displayMode === "expanded";
      return {
        ...row,
        content: (
          <HeldRow
            control={{
              open: finding || expanded,
              requested: !finding && chosen === true,
              toggle: () => {
                if (!finding)
                  setView((prior) => ({
                    ...prior,
                    disclosures: new Map(prior.disclosures).set(row.key, !expanded),
                  }));
              },
            }}
          >
            {row.content}
          </HeldRow>
        ),
      };
    });
  }

  const caption =
    currentRow !== undefined
      ? JSON.stringify([summary.label, summary.description, summary.path?.short])
      : undefined;
  const captionArrived = useArrived(caption);
  const settled = summary.state !== "running";
  const failed = summary.state === "failed";
  const shownDuration = terminal?.durationMs ?? durationMs;
  // The clock runs from the work's own start while a step is in flight; otherwise (or with no
  // start known) the settled total shows.
  const clockRunning = inFlight && !terminal && startMs !== undefined;
  const showDuration = clockRunning || shownDuration !== undefined;
  const hooks = {
    "data-kind": summary.kind ?? kind,
    "data-state": hookState(summary.state),
    "data-attention": attention ? "" : undefined,
    "data-step-head": compact && !finding ? "" : undefined,
    "data-step-terminal": terminal ? "" : undefined,
  };

  const line = (
    <TraceLine
      {...(inFlight && !terminal ? { status: "running" as const } : failed ? { status: "error" as const } : {})}
      className="min-w-0"
    >
      {currentRow === undefined && mark !== undefined ? (
        mark
      ) : (
        <RunMark state={summary.state} label={summary.stateLabel ?? stateLabel} />
      )}
      <span
        key={caption}
        data-step-summary=""
        data-reveal={(currentRow !== undefined && captionArrived) || undefined}
        className={cn(
          "flex min-w-0 items-center gap-2 overflow-hidden whitespace-nowrap data-reveal:animate-in data-reveal:fade-in-0",
          detail !== undefined && "max-w-1/2 shrink-0",
        )}
      >
        <TraceTitle
          data-slot="label"
          className={cn(
            "font-medium",
            failed ? "text-destructive" : settled ? undefined : "text-foreground",
          )}
        >
          {summary.label}
        </TraceTitle>
        {summary.description !== undefined && <Detail text={summary.description} />}
        {summary.path !== undefined && (
          <Detail text={summary.path.short} full={summary.path.full} mono />
        )}
      </span>
      {(count !== undefined || showDuration) && (
        <span data-step-metrics="" className="inline-flex shrink-0 items-baseline gap-2 whitespace-nowrap">
          {count !== undefined && (
            <TraceDescription
              data-slot="detail"
              data-step-count=""
              className="hidden shrink-0 tabular-nums sm:inline"
            >
              {count}
            </TraceDescription>
          )}
          {showDuration && (
            <TraceDescription data-step-elapsed="" className="shrink-0 tabular-nums">
              {stepNavigation && <span className="sr-only">{stepNavigation.elapsed}</span>}
              <DurationText
                duration={
                  clockRunning
                    ? { live: true, ...(startMs !== undefined ? { sinceMs: startMs } : {}) }
                    : { live: false, ms: shownDuration ?? 0 }
                }
              />
            </TraceDescription>
          )}
        </span>
      )}
      {detail !== undefined && <Detail text={detail} mono />}
    </TraceLine>
  );

  if (!expandable) {
    return (
      <div
        ref={rootRef}
        data-slot="activity-card"
        data-kind={kind}
        className="my-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
      >
        <div data-slot="head" {...hooks} className="min-w-0">
          {line}
        </div>
        {hasActions && (
          <span data-slot="actions" className="flex shrink-0 flex-wrap items-center gap-1.5">
            {actions}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      ref={rootRef}
      data-slot="activity-card"
      data-kind={kind}
      data-step-view={stepNavigation ? (finding ? "find" : displayMode) : undefined}
      className="my-2 min-w-0"
    >
      <TraceCollapsible open={shown} onOpenChange={() => toggle()}>
        <div className="py-0.5">
          <TraceCollapsibleTrigger
            data-group-header=""
            data-slot="head"
            {...hooks}
            // The dock launcher rides the transcript's edge on a phone: the line ends short of it.
            className="max-w-full max-sm:pe-(--activity-head-reserve,0px)"
          >
            {line}
          </TraceCollapsibleTrigger>
        </div>
        <TraceCollapsibleContent data-slot="body">
          <div data-slot="rows" className="flex min-w-0 flex-col gap-2">
            {rows !== undefined
              ? heldRows().map((row) => (
                  <div key={row.key} data-depth="1" className="min-w-0">
                    {row.content}
                  </div>
                ))
              : children}
            {hasActions && (
              <div data-slot="foot" className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                {detail !== undefined && (
                  <span className="min-w-0 font-mono wrap-anywhere">{detail}</span>
                )}
                <span data-slot="actions" className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {actions}
                </span>
              </div>
            )}
          </div>
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  );
}
