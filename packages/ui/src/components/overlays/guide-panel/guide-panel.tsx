/**
 * A short list of first steps in the page's corner: the panel, the pill it folds into, and the
 * one line it ends on.
 *
 * - The panel (`CornerWindow`'s frame) lists the steps in order and opens one at a time: what the
 *   step gives, one button, and Skip. A step that is done or skipped is one quiet row whose mark
 *   says so; a skipped one can still be opened. A step may say what came of it after its name.
 *   A panel held short scrolls inside, the open step in view.
 * - The pill is the progress alone, a small ring and "2/6", so that it covers next to nothing. One
 *   that stands in for a panel nobody folded says its title too.
 * - The closing line stands where the panel stood, and is closed like it.
 *
 * Everything is the caller's: which steps there are and what they say, which one is open, and
 * where any of it stands. Nothing here is modal, moves by itself or asks for attention.
 */
import { useEffect, useRef } from "react";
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
        className={`min-w-0 flex-1 truncate text-sm ${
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
  const row = `flex w-full items-center ${ICON_GAP.menu} rounded-control px-2 py-1 text-left`;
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
          className="pb-2 pr-2"
          style={{ paddingLeft: `calc(var(--spacing) * 4 + ${ICON_SIZE.navRow}px)` }}
        >
          {step.description !== undefined && (
            <p className="text-xs leading-relaxed text-fg-muted">{step.description}</p>
          )}
          <div className="mt-2 flex items-center gap-1">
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
}: GuidePanelProps) {
  const body = useRef<HTMLDivElement>(null);
  const held = steps.map((step) => step.state).join();
  useEffect(() => {
    const box = body.current;
    const open = box?.querySelector<HTMLElement>('[data-open="true"]');
    if (!box || !open) return;
    const shown = box.getBoundingClientRect();
    const row = open.getBoundingClientRect();
    if (row.top < shown.top) box.scrollTop += row.top - shown.top;
    else if (row.bottom > shown.bottom) box.scrollTop += row.bottom - shown.bottom;
  }, [openId, held]);
  return (
    <CornerWindow
      fill
      bodyRef={body}
      title={title}
      note={`${doneOf(steps)}/${steps.length}`}
      actions={[{ id: "fold", glyph: ICONS.chevronDown, label: foldLabel, onClick: onFold }]}
      onClose={onClose}
      closeLabel={closeLabel}
      rootProps={{ "data-guide-panel": "" }}
    >
      <ol className="p-1.5">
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
      className="flex w-full items-start gap-2 rounded-lg border border-line bg-overlay py-2 pl-3 pr-1.5 shadow-lg sm:w-[20rem]"
    >
      <p className="min-w-0 flex-1 py-0.5 text-sm text-fg-muted">{text}</p>
      <CloseButton onClose={onClose} label={closeLabel} className="shrink-0" />
    </div>
  );
}
