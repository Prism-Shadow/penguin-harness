/**
 * A short list of first steps in the page's corner: the panel, the pill it folds into, and the
 * one line it ends on.
 *
 * - The panel (`CornerWindow`'s frame) lists the steps in order and opens one at a time: what the
 *   step gives, one button, and Skip. A step that is done or skipped is one quiet row whose mark
 *   says so; a skipped one can still be opened. A step may say what came of it after its name.
 *   Held short (`maxHeight`), it ends at a whole row, the open step in view, and one line under
 *   the list says how many steps are out of sight and leads to them.
 * - The pill is the progress alone, a small ring and "2/6", so that it covers next to nothing. One
 *   that stands in for a panel nobody folded says its title too.
 * - The closing line stands where the panel stood, and is closed like it.
 *
 * Everything is the caller's: which steps there are and what they say, which one is open, and
 * where any of it stands. Nothing here is modal, moves by itself or asks for attention.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, Ref } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { Button } from "../../actions/button/button";
import { CloseButton } from "../../actions/close-button/close-button";
import { Ring } from "../../charts/ring/ring";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { Spinner } from "../../icons/spinner/spinner";
import { CornerWindow } from "../corner-window/corner-window";

/** `running`: under way by itself, so another step is the open one unless the reader picks it. */
export type GuideStepState = "todo" | "running" | "done" | "skipped";

export interface GuidePanelStep {
  id: string;
  title: string;
  state: GuideStepState;
  /** The state's word, for whoever cannot see the mark (a running step's names its spinner). */
  stateLabel: string;
  /** What came of a done step, or how a running one stands, after its name. */
  note?: string;
  /** One line: what the step gives. Shown while the step is open. */
  description?: ReactNode;
  action?: { label: string; onClick: () => void };
  /** Absent on a step that is skipped or done. */
  onSkip?: () => void;
}

export interface GuidePanelProps {
  title: string;
  steps: readonly GuidePanelStep[];
  /** The step that is open; null for none. */
  openId: string | null;
  onOpen: (id: string) => void;
  skipLabel: string;
  onFold: () => void;
  foldLabel: string;
  onClose: () => void;
  closeLabel: string;
  /** The room the panel stands in, px; as tall as its steps when omitted. */
  maxHeight?: number;
  /** The line under a list held short, for the steps out of sight. */
  moreLabel: (count: number) => string;
}

const doneOf = (steps: ReadonlyArray<{ state: GuideStepState }>) =>
  steps.filter((step) => step.state === "done").length;

function StepMark({ state, label }: { state: GuideStepState; label: string }) {
  if (state === "done") {
    return (
      <span className="shrink-0 text-tone-success-fg">
        <GlyphIcon d={ICONS.checkCircle} size={ICON_SIZE.navRow} className="block" />
      </span>
    );
  }
  if (state === "running") {
    return (
      <span
        className="flex shrink-0 justify-center text-fg-muted"
        style={{ width: ICON_SIZE.navRow }}
      >
        <Spinner label={label} />
      </span>
    );
  }
  if (state === "skipped") {
    return (
      <span className="shrink-0 text-fg-subtle">
        <GlyphIcon d={ICONS.minus} size={ICON_SIZE.navRow} className="block" />
      </span>
    );
  }
  // An empty circle at the check's own radius, so a row does not move when it is ticked.
  return (
    <span
      className="flex shrink-0 items-center justify-center"
      style={{ width: ICON_SIZE.navRow, height: ICON_SIZE.navRow }}
    >
      <span className="h-3 w-3 rounded-full border-[1.5px] border-line-emphasis" />
    </span>
  );
}

function StepRow({
  step,
  open,
  onOpen,
  skipLabel,
}: {
  step: GuidePanelStep;
  open: boolean;
  onOpen: () => void;
  skipLabel: string;
}) {
  const heading = (
    <>
      <StepMark state={step.state} label={step.stateLabel} />
      <span
        className={`min-w-0 flex-1 truncate text-sm leading-5 ${
          step.state === "todo" || step.state === "running"
            ? open
              ? "font-medium text-fg"
              : "text-fg"
            : "text-fg-muted"
        }`}
      >
        {step.title}
        {step.state !== "running" && <span className="sr-only"> ({step.stateLabel})</span>}
      </span>
      {step.note !== undefined && (
        <span className="shrink-0 text-xs text-fg-muted">{step.note}</span>
      )}
    </>
  );
  const row = `flex w-full items-center ${ICON_GAP.menu} rounded-control px-2 py-px text-left pointer-coarse:py-1`;
  return (
    <li data-guide-step={step.id} data-state={step.state} data-open={open}>
      {step.state === "done" ? (
        <div className={row}>{heading}</div>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          onClick={onOpen}
          className={`${row} ${open ? "" : "transition-colors duration-150 hover:bg-surface-muted"}`}
        >
          {heading}
        </button>
      )}
      {open && step.state !== "done" && (
        // Under the title: the row's padding, the mark and the gap.
        <div
          className="pb-1.5 pr-2"
          style={{ paddingLeft: `calc(var(--spacing) * 4 + ${ICON_SIZE.navRow}px)` }}
        >
          {step.description !== undefined && (
            <p className="text-xs leading-normal text-fg-muted">{step.description}</p>
          )}
          {/* Skip alone has no fill to show its padding, so its word lines up with the text. */}
          <div
            className={`mt-1.5 flex items-center gap-1 ${step.action === undefined ? "-ml-3" : ""}`}
          >
            {step.action !== undefined && (
              <Button size="sm" variant="primary" onClick={step.action.onClick}>
                {step.action.label}
              </Button>
            )}
            {step.onSkip !== undefined && (
              <Button size="sm" variant="ghost" onClick={step.onSkip}>
                {skipLabel}
              </Button>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

/** The line under a list held short, in rem (`h-7`). */
const MORE_REM = 1.75;
/** How long a scroll rests before the list settles on a whole row, ms. */
const SCROLL_REST_MS = 120;

/** Which rows a list held short shows: whole ones, from `first` up to `end` (excluded). */
interface Held {
  first: number;
  end: number;
  /** The scroller's height for exactly those rows, px. */
  height: number;
}

/**
 * The whole rows that fit in `room`. From `from` when the reader moved there; else from the first
 * step that still leaves the open one in view. Null when every row fits without the line below.
 */
function holdRows(
  rows: readonly HTMLElement[],
  room: { all: number; short: number },
  open: number,
  from: number | null,
): Held | null {
  const last = rows.length - 1;
  // The list's own padding belongs to its two ends; within it, a row's edge is the cut.
  const pad = rows[0]?.offsetTop ?? 0;
  const span = (a: number, b: number) =>
    rows[b]!.offsetTop +
    rows[b]!.offsetHeight +
    (b === last ? pad : 0) -
    (a === 0 ? 0 : rows[a]!.offsetTop);
  if (last < 0 || span(0, last) <= room.all) return null;
  const reach = (row: number) => {
    let first = row;
    while (first > 0 && span(first - 1, row) <= room.short) first -= 1;
    return first;
  };
  // At the end of the list the rows before it fill the room.
  const first = Math.min(from ?? reach(Math.max(0, open)), reach(last));
  let end = first + 1;
  while (end <= last && span(first, end) <= room.short) end += 1;
  return { first, end, height: Math.min(span(first, end - 1), room.short) };
}

export function GuidePanel({
  title,
  steps,
  openId,
  onOpen,
  skipLabel,
  onFold,
  foldLabel,
  onClose,
  closeLabel,
  maxHeight,
  moreLabel,
}: GuidePanelProps) {
  const body = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLOListElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const [held, setHeld] = useState<Held | null>(null);
  // Where the reader moved the list to; a step opened, done or skipped brings the open one back.
  const at = `${openId}:${steps.map((step) => step.state).join()}`;
  const [moved, setMoved] = useState<{ at: string; first: number } | null>(null);
  const from = moved?.at === at ? moved.first : null;
  const openIndex = steps.findIndex((step) => step.id === openId);
  // Measured after every render: the words, the theme and the reader's type size all move the rows.
  useLayoutEffect(() => {
    const box = body.current;
    const rows = [...(list.current?.children ?? [])] as HTMLElement[];
    const panel = box?.parentElement;
    if (!box || !panel || rows.length === 0) return;
    let next: Held | null = null;
    if (maxHeight !== undefined) {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const line = more.current?.offsetHeight ?? 0;
      const room = maxHeight - (panel.offsetHeight - box.clientHeight - line);
      next = holdRows(rows, { all: room, short: room - MORE_REM * rem }, openIndex, from);
    }
    if (next !== null) box.scrollTop = next.first === 0 ? 0 : rows[next.first]!.offsetTop;
    if (held?.first !== next?.first || held?.end !== next?.end || held?.height !== next?.height) {
      setHeld(next);
    }
  });
  const resting = useRef<ReturnType<typeof setTimeout> | null>(null);
  useLayoutEffect(
    () => () => {
      if (resting.current !== null) clearTimeout(resting.current);
    },
    [],
  );
  // Scrolled by wheel, finger or focus: once at rest, the nearest row is the first one.
  const settle = () => {
    if (held === null) return;
    if (resting.current !== null) clearTimeout(resting.current);
    resting.current = setTimeout(() => {
      const rows = [...(list.current?.children ?? [])] as HTMLElement[];
      const top = body.current?.scrollTop ?? 0;
      const away = (row: number) => Math.abs((row === 0 ? 0 : rows[row]!.offsetTop) - top);
      let first = 0;
      for (let row = 1; row < rows.length; row++) if (away(row) < away(first)) first = row;
      if (first !== held.first) setMoved({ at, first });
    }, SCROLL_REST_MS);
  };
  const below = held !== null && held.end < steps.length;
  return (
    <CornerWindow
      fill
      bodyRef={body}
      bodyHeight={held?.height}
      onBodyScroll={settle}
      title={title}
      note={`${doneOf(steps)}/${steps.length}`}
      actions={[{ id: "fold", glyph: ICONS.chevronDown, label: foldLabel, onClick: onFold }]}
      onClose={onClose}
      closeLabel={closeLabel}
      rootProps={{ "data-guide-panel": "" }}
      footer={
        held !== null && (
          <button
            ref={more}
            type="button"
            data-guide-more=""
            onClick={() => setMoved({ at, first: below ? held.end : 0 })}
            className="flex h-7 w-full shrink-0 items-center justify-center gap-1 rounded-b-lg border-t border-line-muted text-xs text-fg-muted transition-colors duration-150 hover:bg-surface-muted hover:text-fg"
          >
            {moreLabel(steps.length - (held.end - held.first))}
            <GlyphIcon
              d={below ? ICONS.chevronDown : ICONS.chevronUp}
              size={ICON_SIZE.chevronDense}
              className="block"
            />
          </button>
        )
      }
    >
      <ol ref={list} className="relative p-1">
        {steps.map((step) => (
          <StepRow
            key={step.id}
            step={step}
            open={step.id === openId}
            onOpen={() => onOpen(step.id)}
            skipLabel={skipLabel}
          />
        ))}
      </ol>
    </CornerWindow>
  );
}

export function GuidePill({
  done,
  total,
  title,
  label,
  onOpen,
  ref,
}: {
  done: number;
  total: number;
  /** Drawn before the count, for a reader who has not met the panel yet. */
  title?: string;
  /** The whole of it in words, since the pill shows figures only. */
  label: string;
  onOpen: () => void;
  ref?: Ref<HTMLButtonElement>;
}) {
  return (
    <button
      ref={ref}
      type="button"
      data-guide-pill=""
      aria-label={label}
      data-tooltip={title === undefined ? label : undefined}
      onClick={onOpen}
      className={`flex items-center ${ICON_GAP.row} rounded-full border border-line bg-overlay py-1.5 pl-2 pr-3 text-xs text-fg shadow-lg transition-colors duration-150 hover:bg-surface-muted`}
    >
      <Ring size={16} width={2.5} tone="success" max={total} segments={[{ value: done }]} />
      {title !== undefined && <span>{title}</span>}
      <span className="tabular-nums">
        {done}/{total}
      </span>
    </button>
  );
}

export function GuideClosing({
  text,
  onClose,
  closeLabel,
}: {
  text: string;
  onClose: () => void;
  closeLabel: string;
}) {
  return (
    <div
      role="status"
      data-guide-closing=""
      data-presence="enter"
      data-side="bottom"
      className="flex w-full items-start gap-2 rounded-lg border border-line bg-overlay py-2 pl-3 pr-1.5 shadow-lg"
    >
      <p className="min-w-0 flex-1 py-0.5 text-sm text-fg-muted">{text}</p>
      <CloseButton onClose={onClose} label={closeLabel} className="shrink-0" />
    </div>
  );
}
