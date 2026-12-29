/**
 * Work in the transcript, a run of steps or an event of the harness, as one line that opens: its
 * mark, its title, which says its state, what it is about, and its figures. The body is the steps
 * (`rows`) or one piece of the caller's (`children`); with neither the line is still. A failure's
 * presses stand after the line, as nothing can be pressed inside its button.
 * It is open while it runs and folds when it settles, but for what the reader has pressed. A step
 * that waits, or a search, opens it for as long as that lasts. Standard lists the steps closed,
 * Expanded opens each, Compact keeps the current one in the line. A step knows whether the reader
 * opened it or the mode did: only the reader's fetches a folded value.
 * A long run opens in the next frame, however many steps it has: those in the window are drawn at
 * once and the others a few at a time (draw-later.ts).
 */
import {
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Key, ReactNode } from "react";
import {
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  TraceMeta,
  TraceTarget,
  TraceTitle,
} from "@prismshadow/penguin-kit";

import { drawQueue } from "../../draw-later";
import { WayToEndContext } from "../way-to-end";
import { tokenEase, tokenMs } from "../../lib/motion-token";
import { Presence, usePresence, useSwapFade } from "../presence";
import {
  readGroupDisclosure,
  useSessionUiContext,
  writeGroupDisclosure,
} from "../session-ui-state";
import { useRowArrivals } from "./row-arrivals";
import { DurationText, HeldRow, RunMark, type RunState } from "./transcript-parts";

export const DEFAULT_ACTIVITY_DISPLAY_MODE = "compact";
export type ActivityDisplayMode = "standard" | "expanded" | "compact";
export type ActivityKind = "thinking" | "tool" | "event";

/** What the Compact line says about the current step. */
export interface ActivityStepSummary {
  kind?: ActivityKind;
  label: string;
  state: RunState;
  stateLabel?: string | undefined;
  /** The model's line about the step. */
  description?: string | undefined;
  /** What the step acts on (a path, a command, a query), whole: the row cuts it. */
  target?: { text: string; code: boolean } | undefined;
}

/** One of the activity's steps under the line, keyed for React. */
export interface ActivityGroupRow {
  key: Key;
  content: ReactNode | (() => ReactNode);
  summary?: ActivityStepSummary | (() => ActivityStepSummary | undefined);
  needsAction?: boolean;
  active?: boolean;
  /** One line while it is closed, so that line can hold its place until it is drawn. */
  oneLine?: boolean;
}

export interface ActivityStepNavigation {
  /** The total time's name, as its tooltip and to a screen reader; the line shows the time alone. */
  elapsed: string;
  /** Expose every step to a search of this transcript, preserving the reading position. */
  revealAll: boolean;
}

export interface ActivityGroupProps {
  kind: ActivityKind;
  /** `waiting`: it stands still for the person's answer. */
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
  /** How many of the steps failed or were refused, as words, shown at every width. */
  undone?: string | undefined;
  /**
   * What it is about; the part of the line that gives way. A name in it is the caller's `<code>`.
   */
  detail?: ReactNode;
  /** The detail whole, as its hover text, when it is not a plain string. */
  detailTitle?: string | undefined;
  startMs?: number | undefined;
  durationMs?: number | undefined;
  pending?: boolean;
  rows?: readonly ActivityGroupRow[];
  displayMode?: ActivityDisplayMode;
  /** Compact keeps the title in the line, not the current step. */
  titled?: boolean;
  terminal?:
    | {
        state: "done" | "exited" | "failed" | "stopped" | "denied";
        label: string;
        durationMs?: number;
      }
    | undefined;
  stepNavigation?: ActivityStepNavigation;
  /** Stable key within the session for persisting expand/collapse disclosures across unmounts. */
  persistKey?: string;
  children?: ReactNode;
  actions?: ReactNode;
}

/** The run state as the head's `data-state` hook reads it: running, waiting, done or error. */
function hookState(state: RunState): "running" | "waiting" | "done" | "error" {
  if (state === "failed") return "error";
  return state === "running" || state === "waiting" ? state : "done";
}

/** The value has changed since the first render: the reader watched it arrive. */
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

/** A closed step and the gap under it, in px at the default text size. */
const STEP_PITCH = 28;

/** The steps that wait: eight at a time once the body has its height, and at once near the window. */
const queue = drawQueue(8, 100);

/** One step. `later`: it is below the window as the body opens, and stands empty until its turn. */
function StepRow({
  rowKey,
  later,
  children,
}: {
  rowKey: Key;
  later: boolean;
  children: ReactNode;
}) {
  const [drawn, setDrawn] = useState(!later);
  const waits = later && !drawn;
  // Drawn for another reason (a search needs every row): it stays.
  if (!later && !drawn) setDrawn(true);
  const place = useRef<HTMLDivElement>(null);
  useEffect(
    () =>
      waits
        ? queue.later(
            () => setDrawn(true),
            () => place.current,
          )
        : undefined,
    [waits],
  );
  return (
    <div
      ref={place}
      data-row-key={String(rowKey)}
      data-depth="1"
      className={waits ? "h-lh text-sm" : "min-w-0"}
    >
      {waits ? null : children}
    </div>
  );
}

/** Calls `then` as the body around it leaves the page, which is when its closing has run. */
function WhenGone({ then }: { then: () => void }) {
  useLayoutEffect(() => then, [then]);
  return null;
}

export function ActivityGroup({
  kind,
  state: stateProp,
  stepRunning: stepRunningProp,
  title: titleProp,
  stateLabel,
  mark,
  attention = false,
  count,
  undone,
  detail,
  detailTitle,
  startMs,
  durationMs,
  pending = false,
  rows,
  stepNavigation,
  persistKey,
  displayMode: preference = DEFAULT_ACTIVITY_DISPLAY_MODE,
  titled = false,
  terminal: terminalProp,
  children,
  actions,
}: ActivityGroupProps) {
  // A run settles once the page is idle, and not in the frame that ended it: that one mounts the
  // reply too, and the fold would be over before it is painted.
  const propRunning = stateProp === "running" || stateProp === "waiting";
  const propInFlight = stepRunningProp ?? propRunning;
  const [settling, setSettling] = useState({
    running: propRunning,
    hold: false,
    title: titleProp,
    state: stateProp,
    inFlight: propInFlight,
  });
  if (settling.running !== propRunning)
    setSettling({ ...settling, running: propRunning, hold: settling.running && !propRunning });
  else if (
    !settling.hold &&
    (settling.title !== titleProp ||
      settling.state !== stateProp ||
      settling.inFlight !== propInFlight)
  )
    setSettling({ ...settling, title: titleProp, state: stateProp, inFlight: propInFlight });
  const holdOpen = settling.hold;
  const state: RunState = holdOpen ? settling.state : stateProp;
  const title = holdOpen ? settling.title : titleProp;
  const terminal = holdOpen ? undefined : terminalProp;
  const running = state === "running" || state === "waiting";
  const inFlight = holdOpen ? settling.inFlight : propInFlight;
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!holdOpen) return;
    let cancelled = false;
    let idle: number | undefined;
    const release = () => {
      if (!cancelled) setSettling((prior) => ({ ...prior, hold: false }));
    };
    // Two frames on, a body that has just mounted is past its starting style and its opening
    // transitions are running: the fold waits for them to end, then for an idle moment.
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const body = rootRef.current?.querySelector<HTMLElement>("[data-slot=body]");
        // A host without Web Animations (no `getAnimations`) has nothing opening to wait for.
        const opening =
          typeof body?.getAnimations === "function"
            ? body.getAnimations().map((a) => a.finished)
            : [];
        void Promise.allSettled(opening).then(() => {
          if (cancelled) return;
          if (typeof window.requestIdleCallback === "function")
            idle = window.requestIdleCallback(release);
          else release();
        });
      }),
    );
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      if (idle !== undefined) window.cancelIdleCallback(idle);
    };
  }, [holdOpen]);
  const uiCtx = useSessionUiContext();
  const wayToEnd = useContext(WayToEndContext);
  // Only work groups follow the reasoning preference. Other activities open while running.
  const displayMode = stepNavigation ? preference : "standard";
  const [view, setView] = useState(
    () => readGroupDisclosure(uiCtx, persistKey, displayMode) ?? initialReading(displayMode),
  );
  if (view.mode !== displayMode) {
    const next = readGroupDisclosure(uiCtx, persistKey, displayMode) ?? initialReading(displayMode);
    setView(next);
  }
  const hasChildren = children !== undefined && children !== null;
  const expandable = rows !== undefined || hasChildren;
  const hasActions = actions !== undefined && actions !== null;

  const compact = displayMode === "compact";
  const finding = !!stepNavigation?.revealAll;
  const asking = rows?.findLast((row) => row.needsAction);
  const currentRow =
    compact && running && !terminal && !finding && !titled
      ? (asking ?? rows?.findLast((row) => row.active) ?? rows?.at(-1))
      : undefined;
  const rawSummary = currentRow?.summary;
  let stepSummary = typeof rawSummary === "function" ? rawSummary() : rawSummary;
  // While the run waits the line keeps the step that asked last, also from an answer to the next
  // question: the step that runs in between would flash by.
  const asked = useRef<ActivityStepSummary>(undefined);
  if (state !== "waiting" || currentRow === undefined) asked.current = undefined;
  else if (asking) asked.current = stepSummary;
  else stepSummary = asked.current ?? stepSummary;
  const summary: ActivityStepSummary = terminal ?? stepSummary ?? { label: title, state };
  const shown =
    expandable &&
    (finding ||
      (compact
        ? (view.open ?? pending)
        : pending || (view.open ?? (displayMode === "expanded" || running))));

  // The steps that were below the window as a press opened the body: from this one, up to that one.
  const [below, setBelow] = useState<readonly [number, number]>([0, 0]);

  // Once its body has gone, and not before: while it folds the card may be taller than the view,
  // and to bring that into view would scroll away from the line the reader pressed.
  const landing = useRef(false);
  useLayoutEffect(() => {
    if (shown) landing.current = false;
  }, [shown]);
  const land = useCallback(() => {
    if (!landing.current) return;
    landing.current = false;
    // The commit that takes the body out is still running; its frame is not drawn yet.
    queueMicrotask(() => rootRef.current?.scrollIntoView({ block: "nearest" }));
  }, []);

  function toggle() {
    const landOnClose = shown && !finding && (compact || !pending);
    if (!shown) {
      const line = rootRef.current?.getBoundingClientRect();
      const room = line ? Math.max(0, window.innerHeight - line.bottom) : Infinity;
      setBelow([Math.ceil(room / STEP_PITCH) + 2, rows?.length ?? 0]);
      queue.rest(tokenMs("--duration-spring-spatial-default"), wayToEnd);
    }
    setView((prior) => {
      const next = { ...prior, open: !shown };
      writeGroupDisclosure(uiCtx, persistKey, next);
      return next;
    });
    landing.current = landOnClose;
  }

  const caption =
    currentRow !== undefined
      ? JSON.stringify([summary.label, summary.description, summary.target?.text])
      : undefined;
  const captionArrived = useArrived(caption);
  const failed = summary.state === "failed";
  const hasDetail = detail !== undefined && detail !== null && detail !== false;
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

  // New words fade in over the old ones. When only the shimmer stops, under the same words, they
  // dip: a gradient has no transition.
  const titleRef = useRef<HTMLSpanElement>(null);
  const lineRunning = inFlight && !terminal && state !== "waiting";
  const [titleSwap, setTitleSwap] = useState({
    label: summary.label,
    running: lineRunning,
    words: 0,
    calm: 0,
  });
  if (titleSwap.label !== summary.label || titleSwap.running !== lineRunning) {
    const words = titleSwap.label !== summary.label;
    const calm = !words && titleSwap.running && !lineRunning;
    setTitleSwap({
      label: summary.label,
      running: lineRunning,
      words: titleSwap.words + (words ? 1 : 0),
      calm: titleSwap.calm + (calm ? 1 : 0),
    });
  }
  useSwapFade(titleRef, titleSwap.words);
  const calmed = useRef(titleSwap.calm);
  useLayoutEffect(() => {
    const el = titleRef.current;
    if (calmed.current === titleSwap.calm) return;
    calmed.current = titleSwap.calm;
    if (!el || typeof el.animate !== "function") return;
    const duration = tokenMs("--duration-spring-effects-fast");
    if (duration > 0)
      el.animate(
        { opacity: [0.6, 1] },
        { duration, easing: tokenEase("--ease-spring-effects-fast") },
      );
  }, [titleSwap.calm]);

  // The line's metrics come and go with a fade (a count arriving once the first step lands, the
  // clock once it runs), not a pop; the whole box goes when both have.
  const metaShown = count !== undefined || undone !== undefined || showDuration;
  const metaRef = useRef<HTMLSpanElement | null>(null);
  const metaMounted = usePresence(metaRef, metaShown, false);
  const lastCount = useRef(count);
  if (count !== undefined) lastCount.current = count;

  // The Compact line's words arrive under `data-reveal` when the current step changes.
  const reveal = {
    "data-reveal": (currentRow !== undefined && captionArrived) || undefined,
    className: "data-reveal:animate-in data-reveal:fade-in-0",
  };
  const line = (
    <TraceLine
      {...(lineRunning
        ? { status: "running" as const }
        : failed
          ? { status: "error" as const }
          : {})}
    >
      {currentRow === undefined && mark !== undefined ? (
        mark
      ) : (
        <RunMark state={summary.state} label={summary.stateLabel ?? stateLabel} />
      )}
      <TraceTitle key={caption} ref={titleRef} data-step-summary="" {...reveal}>
        {summary.label}
      </TraceTitle>
      {summary.description !== undefined && (
        <TraceTarget
          key={`description:${caption}`}
          data-reveal={reveal["data-reveal"]}
          // Beside a path the description takes its own width at most, and the path the rest.
          className={`${reveal.className}${summary.target !== undefined ? " max-w-1/2 flex-initial" : ""}`}
        >
          {summary.description}
        </TraceTarget>
      )}
      {summary.target !== undefined && (
        <TraceTarget key={`target:${caption}`} code={summary.target.code} {...reveal}>
          {summary.target.text}
        </TraceTarget>
      )}
      {hasDetail && (
        <TraceTarget data-step-detail="" title={detailTitle}>
          {detail}
        </TraceTarget>
      )}
      {metaMounted && (
        <TraceMeta ref={metaRef} data-step-metrics="">
          <Presence
            show={count !== undefined}
            inline
            height={false}
            data-step-count=""
            className="hidden sm:inline"
          >
            {count ?? lastCount.current}
          </Presence>
          <Presence show={undone !== undefined} inline height={false} data-step-undone="">
            {undone}
          </Presence>
          <Presence show={showDuration} inline height={false} data-step-elapsed="">
            {stepNavigation && <span className="sr-only">{stepNavigation.elapsed}</span>}
            <DurationText
              duration={
                clockRunning
                  ? { live: true, ...(startMs !== undefined ? { sinceMs: startMs } : {}) }
                  : { live: false, ms: shownDuration ?? 0 }
              }
            />
          </Presence>
        </TraceMeta>
      )}
    </TraceLine>
  );

  // The steps are made once the group has first been open. Above the early return: a group can gain
  // or lose its steps while it stands.
  const everShownRef = useRef(shown);
  if (shown) everShownRef.current = true;
  const renderBody = shown || everShownRef.current;
  const navigates = stepNavigation !== undefined;
  // The same elements while only the body opens or closes: its steps have nothing to render then.
  const stepRows = useMemo(
    () =>
      renderBody &&
      rows?.map((row, index) => {
        const content = typeof row.content === "function" ? row.content() : row.content;
        if (!navigates) {
          return (
            <StepRow key={row.key} rowKey={row.key} later={false}>
              {content}
            </StepRow>
          );
        }
        const chosen = view.disclosures.get(row.key);
        const expanded = chosen ?? displayMode === "expanded";
        const open = finding || expanded;
        const settled = row.oneLine === true && !row.active && !row.needsAction;
        return (
          <StepRow
            key={row.key}
            rowKey={row.key}
            later={index >= below[0] && index < below[1] && settled && !open}
          >
            <HeldRow
              control={{
                open,
                requested: !finding && chosen === true,
                toggle: () => {
                  if (!finding)
                    setView((prior) => {
                      const next = {
                        ...prior,
                        disclosures: new Map(prior.disclosures).set(row.key, !expanded),
                      };
                      writeGroupDisclosure(uiCtx, persistKey, next);
                      return next;
                    });
                },
              }}
            >
              {content}
            </HeldRow>
          </StepRow>
        );
      }),
    [renderBody, rows, navigates, view.disclosures, displayMode, finding, below, uiCtx, persistKey],
  );

  // A row appended while the group is open arrives (row-arrivals.ts).
  const rowsRef = useRef<HTMLDivElement>(null);
  useRowArrivals(
    rowsRef,
    rows?.map((row) => row.key),
    shown,
    state === "running" || state === "waiting",
  );

  if (!expandable) {
    return (
      <div
        ref={rootRef}
        data-slot="activity-card"
        data-kind={kind}
        className="my-2 flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
      >
        <div data-slot="head" {...hooks} className="flex min-w-0 flex-1 text-sm">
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
      {/* The head sticks to the top of the transcript, for as far as its parent goes: no box
          around it. */}
      <TraceCollapsible
        variant={rows !== undefined ? "group" : "default"}
        open={shown}
        onOpenChange={() => toggle()}
      >
        <TraceCollapsibleTrigger data-group-header="" data-slot="head" {...hooks}>
          {line}
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent data-slot="body">
          <WhenGone then={land} />
          {renderBody && (
            <div ref={rowsRef} data-slot="rows" className="flex min-w-0 flex-col gap-2">
              {rows !== undefined ? stepRows : children}
              {hasActions && (
                <div
                  data-slot="foot"
                  className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"
                >
                  {hasDetail && <span className="min-w-0 wrap-anywhere">{detail}</span>}
                  <span
                    data-slot="actions"
                    className="flex shrink-0 flex-wrap items-center gap-1.5"
                  >
                    {actions}
                  </span>
                </div>
              )}
            </div>
          )}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </div>
  );
}
