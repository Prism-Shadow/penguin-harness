/**
 * Text shown so that it can be checked: a command, a path, a file's content a person is asked to
 * approve. Nothing of it is shortened, joined or left unseen.
 *
 * It arrives in lines of pieces (core's `visibleLines` makes them): characters as they are, and a
 * mark for each one that would not be seen as itself. Blanks and tabs keep their width, a line too
 * long for the box wraps wherever the edge falls, and a text of several lines numbers them, so a
 * wrapped row, which carries no number, cannot be taken for a line of its own.
 *
 * `ExactText` is the kit's code well. It shows a number of whole rows and scrolls, without the well's
 * edge fade: a dimmed row is a row half read. As long as rows are below, its foot says how many,
 * beside the button that opens the text whole. The foot stands whenever the text runs past the
 * box, at its end too, so nothing under it moves while the text is scrolled. `ExactInline` is the
 * same text in a line of its caller's.
 */
import { useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import {
  Button,
  CodeBlock,
  CodeBlockContent,
  CodeBlockFooter,
  CodeBlockLine,
  cn,
} from "@prismshadow/penguin-kit";
import type { VisibleLine } from "@prismshadow/penguin-core/interfaces";
import { S } from "../../lib/strings";

/** A sample is drawn up to here until it is opened: the rest is counted like any row below. */
const SAMPLE_LINES = 1000;

/** Every character its own shape: the mono face would join `!=` or `->` into one sign. */
const EXACT = "break-all whitespace-break-spaces [tab-size:4] [font-variant-ligatures:none]";
/**
 * A command and a path are laid out left to right character by character: a word in a right-to-left
 * script would otherwise change places with its neighbours.
 */
const CODE_ORDER = "[direction:ltr] [unicode-bidi:bidi-override]";

function Pieces({ line }: { line: VisibleLine }) {
  return line.map((piece, i) => {
    if (typeof piece === "string") return piece;
    if (piece.hidden) {
      return (
        <span
          key={i}
          data-exact-mark=""
          className="mx-px rounded-sm bg-warning/12 px-0.5 font-medium whitespace-nowrap text-[color-mix(in_oklab,var(--warning)_45%,var(--foreground))]"
        >
          {piece.mark}
        </span>
      );
    }
    return (
      <span key={i} className="text-muted-foreground">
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
  className,
}: {
  /** The text, one line as a rule; more stand under each other. */
  lines: readonly VisibleLine[];
  /** A command or a path: laid out left to right, character by character. */
  code?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("min-w-0", EXACT, code && CODE_ORDER, className)}>
      {lines.map((line, i) => (
        <span key={i} className={i === 0 ? undefined : "block"}>
          <Pieces line={line} />
        </span>
      ))}
    </span>
  );
}

export function ExactText({
  lines,
  label,
  code = false,
  sample = false,
  rows = 16,
  size,
}: {
  lines: readonly VisibleLine[];
  /** What the text is, for a screen reader: the box is a region of its own. */
  label: string;
  /** A command or a path: laid out left to right, character by character. */
  code?: boolean;
  /** A file's content, the model's own words: the start and how much follows are enough to decide by (approval-keys.ts). */
  sample?: boolean;
  /** How many rows are in sight until it is scrolled or opened. */
  rows?: number;
  size?: "default" | "sm";
}) {
  const box = useRef<HTMLPreElement>(null);
  const [open, setOpen] = useState(false);
  const [below, setBelow] = useState(0);
  const [runsPast, setRunsPast] = useState(false);
  const measure = useCallback(() => {
    const el = box.current;
    if (el === null) return;
    // Measured, for a theme sets its own spacing and with it the height of a row.
    const { lineHeight, paddingBottom } = getComputedStyle(el);
    const past = el.scrollHeight - el.clientHeight;
    const rest = past - el.scrollTop - parseFloat(paddingBottom);
    setBelow(Math.max(0, Math.round(rest / parseFloat(lineHeight))));
    setRunsPast(past > 1);
  }, []);
  // Before paint, so the count is there with the text and nothing below it moves.
  useLayoutEffect(() => {
    measure();
    const el = box.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    // The text's own height: a face that arrives late wraps it anew.
    if (el.firstElementChild !== null) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [measure, lines, open]);

  const undrawn = sample && !open ? Math.max(0, lines.length - SAMPLE_LINES) : 0;
  const drawn = undrawn > 0 ? lines.slice(0, SAMPLE_LINES) : lines;
  const more = below + undrawn;
  return (
    <CodeBlock size={size}>
      <CodeBlockContent
        ref={box}
        wrap
        lineNumbers={lines.length > 1}
        role="region"
        aria-label={label}
        onScroll={measure}
        {...(sample ? { "data-sample": "" } : {})}
        className={cn(
          "[--scroll-fade-mask:linear-gradient(#000,#000)] data-wrap:break-all data-wrap:whitespace-break-spaces",
          !open &&
            "max-h-[calc(var(--rows)*1lh+--spacing(4))] group-data-[size=sm]/code-block:max-h-[calc(var(--rows)*1lh+--spacing(2.5))]",
        )}
        style={{ "--rows": rows } as CSSProperties}
      >
        {drawn.map((line, i) => (
          <CodeBlockLine key={i} className={cn(EXACT, code && CODE_ORDER)}>
            {line.length > 0 && <Pieces line={line} />}
          </CodeBlockLine>
        ))}
      </CodeBlockContent>
      {(runsPast || undrawn > 0 || open) && (
        <CodeBlockFooter className="flex-wrap justify-between pt-2">
          <span className="text-foreground">{more > 0 ? S.chat.linesBelow(more) : ""}</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            aria-expanded={open}
            onClick={() => setOpen((was) => !was)}
          >
            {open ? S.nav.collapseGroup : S.chat.showWhole}
          </Button>
        </CodeBlockFooter>
      )}
    </CodeBlock>
  );
}
