/**
 * Text shown so that it can be checked: a command, a path, a file's content a person is asked to
 * approve. Nothing of it is shortened, joined or left unseen.
 *
 * It arrives in lines of pieces (core's `visibleLines` makes them): characters as they are, and a
 * mark for each one that would not be seen as itself. Blanks and tabs keep their width, a line too
 * long for the box wraps wherever the edge falls, and a text of several lines numbers them, so a
 * wrapped row, which carries no number, cannot be taken for a line of its own.
 *
 * `ExactText` is the box. It shows as many rows as its caller gives it (sixteen) and scrolls, and as long as rows are below, the
 * line under it says how many, beside the press that opens the text whole. That line stands
 * whenever the text runs past the box, at its end too, so nothing under it moves while the text is
 * scrolled. `ExactInline` is the same text in a line of its caller's.
 *
 * A command and a path are laid out left to right character by character (`code`): a word in a
 * right-to-left script would otherwise change places with its neighbours.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useUiStrings } from "../../../strings";
import { TextAction } from "../../actions/text-action/text-action";

/** A character shown by a name of its own (`ESC`, `U+202E`), or a quiet sign (a tab's arrow). */
export interface ExactMark {
  readonly mark: string;
  readonly char: string;
  /** Whether nobody would have seen the character without the mark. */
  readonly hidden: boolean;
}

/** One line: its characters, and the marks among them. */
export type ExactLine = readonly (string | ExactMark)[];

/** A longer text is drawn up to here until it is opened: the rest is counted like any row below. */
const DRAWN_LINES = 1000;

/**
 * Wrapping at any character without losing a blank, and every character its own shape: the mono
 * face would join `!=` or `->` into one sign.
 */
const EXACT = "break-all [white-space:break-spaces] [tab-size:4] [font-variant-ligatures:none]";
/** The order `code` keeps. */
const CODE_ORDER = "[direction:ltr] [unicode-bidi:bidi-override]";

function Pieces({ line }: { line: ExactLine }) {
  return line.map((piece, i) => {
    if (typeof piece === "string") return piece;
    if (piece.hidden) {
      return (
        <span
          key={i}
          data-exact-mark=""
          className="mx-px rounded-sm bg-tone-danger-bg px-0.5 font-semibold whitespace-nowrap text-tone-danger-fg"
        >
          {piece.mark}
        </span>
      );
    }
    return (
      <span key={i} className="text-fg-subtle">
        {piece.mark}
        {/* The tab itself, for its width; an ending blank is its dot. */}
        {piece.char === "\t" ? "\t" : null}
      </span>
    );
  });
}

export function ExactInline({
  lines,
  code = false,
  className = "",
}: {
  /** The text, one line as a rule; more stand under each other. */
  lines: readonly ExactLine[];
  code?: boolean;
  className?: string;
}) {
  return (
    <span className={`min-w-0 ${EXACT} ${code ? CODE_ORDER : ""} ${className}`}>
      {lines.map((line, i) => (
        <span key={i} className={i === 0 ? undefined : "block"}>
          <Pieces line={line} />
        </span>
      ))}
    </span>
  );
}

export interface ExactTextProps {
  lines: readonly ExactLine[];
  /** What the text is, for a screen reader: the box is a region of its own. */
  label: string;
  /** A command or a path: laid out left to right, character by character. */
  code?: boolean;
  /** The rows the box shows before it scrolls. */
  rows?: number;
}

export function ExactText({ lines, label, code = false, rows = 16 }: ExactTextProps) {
  const strings = useUiStrings();
  const box = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState(0);
  const [runsPast, setRunsPast] = useState(false);
  const measure = useCallback(() => {
    const el = box.current;
    if (el === null) return;
    // Measured, for a theme sets its own spacing and with it the height of a row.
    const row = parseFloat(getComputedStyle(el).lineHeight);
    setBelow(Math.max(0, Math.round((el.scrollHeight - el.clientHeight - el.scrollTop) / row)));
    setRunsPast(el.scrollHeight > el.clientHeight + 1);
  }, []);
  // Before paint, so the count is there with the text and nothing below it moves.
  useLayoutEffect(() => {
    measure();
    const el = box.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, lines, open]);

  const undrawn = open ? 0 : Math.max(0, lines.length - DRAWN_LINES);
  const drawn = undrawn > 0 ? lines.slice(0, DRAWN_LINES) : lines;
  const numbered = lines.length > 1;
  // The gutter: the widest number and the space after it.
  const gutter = numbered ? `calc(${String(lines.length).length}ch + 0.75rem)` : undefined;
  const more = below + undrawn;
  return (
    <div>
      <div
        ref={box}
        role="region"
        aria-label={label}
        // A box that scrolls is reached and scrolled from the keyboard.
        tabIndex={runsPast ? 0 : undefined}
        onScroll={measure}
        style={{ "--rows": rows } as CSSProperties}
        className={`overflow-y-auto rounded-md bg-surface px-2 pt-1.5 font-mono text-xs leading-5 text-fg ${
          open ? "" : "max-h-[calc(var(--rows)*1lh+--spacing(1.5))]"
        }`}
      >
        {drawn.map((line, i) => (
          <div
            key={i}
            data-line={numbered ? i + 1 : undefined}
            style={gutter === undefined ? undefined : { paddingLeft: gutter }}
            // The number is the row's own drawing, so copying the text leaves it out.
            className={`relative min-h-5 ${EXACT} ${code ? CODE_ORDER : ""} ${
              numbered
                ? "before:absolute before:left-0 before:text-fg-subtle before:content-[attr(data-line)]"
                : ""
            }`}
          >
            <Pieces line={line} />
          </div>
        ))}
        <div className="h-1.5" />
      </div>
      {(runsPast || undrawn > 0 || open) && (
        <div className="mt-1 flex min-h-5 flex-wrap items-baseline justify-between gap-x-3 text-xs">
          <span aria-live="off" className="font-medium text-fg">
            {more > 0 ? strings.linesBelow(more) : ""}
          </span>
          <TextAction aria-expanded={open} onClick={() => setOpen((was) => !was)}>
            {open ? strings.collapse : strings.showWhole}
          </TextAction>
        </div>
      )}
    </div>
  );
}
