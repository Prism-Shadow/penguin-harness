/**
 * A tool call waiting on a person's decision: what it will do, and the two buttons that decide it.
 *
 * The block is always on screen while the call waits, whatever its card's collapsed state, so the
 * reader never has to open anything to find what they are approving. What runs leads and is
 * there to the character: every argument the call carries, under its own name, drawn by
 * `ExactText` (nothing joined, shortened or unseen; a long one scrolls in its box and says how many
 * lines are below). The model's own account of the call comes after all of that, small, and named as
 * its word: a sentence like "look at the files" can stand over any command.
 *
 * A conversation stands at its end, so of a tall block the buttons are in sight first. What the
 * reader has to know about a call of any length therefore stands next to them: that a path leads
 * out of the workspace, that characters nobody would have seen are drawn as marks (`warnings`), and,
 * in the buttons' own row, that the call starts further up, with a press that brings its start.
 *
 * The buttons are words at every breakpoint: an action a person presses reads as "Allow" and
 * "Deny", never as a glyph. Both stay disabled while the decision is being submitted. A press
 * answers once the question has stood in one place for a moment (stood.ts).
 *
 * The amber band names its tone as a notice does and declares itself a tone surface, so on a
 * custom background its tint thins over the image the way a notice's does (wallpaper.css).
 *
 * A call that waits for a reason the person did not choose — a rule of the Project's command
 * policy asks for confirmation whatever the approval mode — says so in one muted line above the
 * buttons, a shield glyph leading it and the longer explanation on hover: a person who set the
 * Session to allow everything would otherwise wonder why this one call stopped.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { ICON_GAP, ICON_SIZE } from "../../../icon-scale";
import { Button } from "../../actions/button/button";
import { GlyphIcon } from "../../icons/glyph-icon/glyph-icon";
import { ICONS } from "../../icons/icons";
import { ExactInline, ExactText } from "../../content/exact-text/exact-text";
import type { ExactLine } from "../../content/exact-text/exact-text";
import { useUiStrings } from "../../../strings";
import { EARLY_RING, useStood } from "./stood";

export type ApprovalChoice = "allow" | "deny";

/** The two buttons' words. */
export interface ApprovalLabels {
  allow: string;
  deny: string;
}

export function ApprovalButtons({
  onDecide,
  labels,
  counts = () => true,
}: {
  /** Submits the decision; the buttons stay disabled until it settles. */
  onDecide: (decision: ApprovalChoice) => Promise<void>;
  labels: ApprovalLabels;
  /** Asked at every press: whether it is an answer already (`useStood`). */
  counts?: () => boolean;
}) {
  const [busy, setBusy] = useState(false);

  const decide = async (decision: ApprovalChoice) => {
    if (!counts()) return;
    setBusy(true);
    try {
      await onDecide(decision);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Button
        size="sm"
        variant="primary"
        data-decision="allow"
        disabled={busy}
        onClick={() => void decide("allow")}
      >
        {labels.allow}
      </Button>
      <Button size="sm" data-decision="deny" disabled={busy} onClick={() => void decide("deny")}>
        {labels.deny}
      </Button>
    </div>
  );
}

/** A muted line of the block's, its glyph first. */
function NoteLine({
  icon,
  tooltip,
  strong = false,
  children,
}: {
  icon: string;
  tooltip?: string;
  /** Set in the body ink: the reader has to see it before deciding. */
  strong?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      data-tooltip={tooltip}
      className={`flex items-start ${ICON_GAP.row} text-xs ${strong ? "font-medium text-fg" : "text-fg-muted"}`}
    >
      <span className="flex h-4 shrink-0 items-center">
        <GlyphIcon d={icon} size={ICON_SIZE.inlineGlyph} />
      </span>
      <span className="min-w-0 [overflow-wrap:anywhere]">{children}</span>
    </p>
  );
}

/** What the reader has to know before deciding, a line each. */
function Warnings({ lines }: { lines: readonly string[] }) {
  return lines.map((line, i) => (
    <NoteLine key={i} icon={ICONS.triangleAlert} strong>
      {line}
    </NoteLine>
  ));
}

/**
 * The two buttons on their own, where the call stands somewhere else: they hold a press back like
 * the block's. `asked` is the question; another one starts its time anew. `warnings` stand over them
 * as in the block.
 */
export function StandingApprovalButtons({
  asked,
  warnings = [],
  ...buttons
}: {
  asked: unknown;
  warnings?: readonly string[];
  onDecide: (decision: ApprovalChoice) => Promise<void>;
  labels: ApprovalLabels;
}) {
  const row = useRef<HTMLDivElement>(null);
  const counts = useStood(row, asked);
  return (
    <div className="space-y-2">
      <Warnings lines={warnings} />
      <div ref={row} tabIndex={-1} className={`w-fit rounded-md outline-none ${EARLY_RING}`}>
        <ApprovalButtons {...buttons} counts={counts} />
      </div>
    </div>
  );
}

/** One argument of the call, whole. */
export interface ApprovalField {
  /** The argument's own name. */
  label: string;
  lines: readonly ExactLine[];
  /** Drawn in a box under its name (a command, a text of several lines), not beside it. */
  boxed?: boolean;
  /** How many rows its box shows before it scrolls. */
  rows?: number;
  /** A command or a path: laid out left to right, character by character. */
  code?: boolean;
  /** What stands for a value with nothing in it. */
  empty?: string;
}

/** What a waiting call asks of the person: what it will do, and the decision to make. */
export interface ApprovalRequest {
  /** Every argument of the call, what matters most first. */
  fields: readonly ApprovalField[];
  /** What stands in their place when the call carries none. */
  noFields?: string;
  /** What the model says about the call, under the words that name it as the model's. */
  said?: { label: string; lines: readonly ExactLine[] };
  /** What the reader has to know before deciding, each a line of its own next to the buttons. */
  warnings?: readonly string[];
  /** Why the call asks when the person's approval mode would not have: the line, and its hover explanation. */
  reason?: { text: string; hint?: string };
  /** The question itself: the same call asked again is another one, and a press waits anew. */
  asked?: unknown;
  onDecide: (decision: ApprovalChoice) => Promise<void>;
  labels: ApprovalLabels;
}

export interface ApprovalBlockProps extends ApprovalRequest {
  /** The call's name as shown on its row (an alias, when the caller resolves one). */
  name: string;
  /** The tool's own name when `name` is an alias: it stands beside it, for an alias can say anything. */
  toolName?: string;
}

function Field({ label, lines, boxed, rows, code, empty }: ApprovalField) {
  const nothing = lines.every((line) => line.length === 0) && lines.length <= 1;
  const name = <dt className="shrink-0 font-mono text-xs leading-5 text-fg-muted">{label}</dt>;
  return (
    <div className={boxed && !nothing ? "" : "flex flex-wrap gap-x-3"}>
      {name}
      <dd
        className={`min-w-0 text-xs leading-5 text-fg ${boxed && !nothing ? "" : "flex-1 basis-40"}`}
      >
        {nothing ? (
          <span className="text-fg-muted">{empty}</span>
        ) : boxed ? (
          <ExactText lines={lines} label={label} code={code} rows={rows} />
        ) : (
          <ExactInline lines={lines} code={code} className="font-mono" />
        )}
      </dd>
    </div>
  );
}

/** What may lie over a conversation's top edge: the heads of a work group and of the call's own row. */
const HEAD = 72;

/** The box `el` scrolls in; null for the window. */
function scrollerOf(el: HTMLElement): HTMLElement | null {
  let box = el.parentElement;
  while (box !== null && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
    box = box.parentElement;
  }
  return box;
}

/**
 * In the buttons' row while the start of `block` is above what is in sight: says so, and brings it.
 * It stands at the row's far end, so the two buttons never move as it comes and goes.
 */
function RequestStart({ block }: { block: RefObject<HTMLElement | null> }) {
  const strings = useUiStrings();
  const [above, setAbove] = useState(false);
  useEffect(() => {
    const el = block.current;
    // The call begins under the tool's name: with that in sight nothing of it is missing.
    const name = el?.firstElementChild;
    if (!el || !name || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => {
        // The newest: a quick scroll reports the name twice at once.
        const entry = entries.at(-1);
        if (!entry) return;
        const { isIntersecting, boundingClientRect: at, rootBounds } = entry;
        setAbove(!isIntersecting && at.top < (rootBounds?.top ?? 0));
      },
      { root: scrollerOf(el), rootMargin: `-${HEAD}px 0px 0px` },
    );
    observer.observe(name);
    return () => observer.disconnect();
  }, [block]);
  if (!above) return null;
  return (
    <Button
      size="sm"
      variant="ghost"
      className="ml-auto"
      onClick={() => {
        const el = block.current;
        if (el === null) return;
        // The press goes once the start is in sight; the focus goes there with the eye.
        el.focus({ preventScroll: true });
        const by = el.getBoundingClientRect().top - HEAD;
        const box = scrollerOf(el);
        (box ?? window).scrollBy({ top: by - (box?.getBoundingClientRect().top ?? 0) });
      }}
    >
      <GlyphIcon d={ICONS.arrowUp} size={ICON_SIZE.inlineGlyph} />
      {strings.startsAbove}
    </Button>
  );
}

export function ApprovalBlock({
  name,
  toolName,
  fields,
  noFields,
  said,
  warnings = [],
  reason,
  asked,
  onDecide,
  labels,
}: ApprovalBlockProps) {
  const block = useRef<HTMLDivElement>(null);
  const counts = useStood(block, asked, HEAD);
  return (
    <div
      ref={block}
      // The press that brings the start puts the focus here.
      tabIndex={-1}
      data-wallpaper-surface="tone"
      data-tone="warning"
      className={`space-y-2 border-t border-line-muted bg-tone-attention-bg px-3 py-2 outline-none ${EARLY_RING}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 break-all rounded-md bg-surface px-1.5 py-0.5 font-mono text-xs font-semibold text-fg">
          {name}
        </span>
        {toolName !== undefined && (
          <span className="min-w-0 break-all font-mono text-xs text-fg-muted">{toolName}</span>
        )}
      </div>
      {fields.length > 0 ? (
        <dl className="space-y-1">
          {fields.map((field, i) => (
            <Field key={i} {...field} />
          ))}
        </dl>
      ) : (
        noFields !== undefined && <p className="text-xs text-fg-muted">{noFields}</p>
      )}
      {said !== undefined && (
        <p className="text-xs text-fg-muted">
          {said.label} <ExactInline lines={said.lines} />
        </p>
      )}
      <Warnings lines={warnings} />
      {reason !== undefined && (
        <NoteLine icon={ICONS.shieldAlert} tooltip={reason.hint}>
          {reason.text}
        </NoteLine>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <ApprovalButtons onDecide={onDecide} labels={labels} counts={counts} />
        <RequestStart block={block} />
      </div>
    </div>
  );
}
