/**
 * Text shown so that it can be checked: the call a person is asked to approve. Nothing of it is
 * shortened, joined or left unseen. It arrives in lines of pieces (core's `visibleLines`):
 * characters as they are, and a mark for each that would not be seen. Blanks and tabs keep their
 * width; a long line wraps, and the lines of a longer text are numbered, so that a wrapped row
 * cannot be taken for a line of its own.
 */
import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useUiStrings } from "../../../strings";
import { TextAction } from "../../actions/text-action/text-action";

/** One line: its characters, and the marks among them; a mark is `hidden` when nobody would have seen what it stands for. */
export type ExactLine = readonly (string | { readonly mark: string; readonly hidden: boolean })[];

/** Every blank and every character its own shape: the mono face would join `!=` into one sign. */
const EXACT = "break-all [white-space:break-spaces] [tab-size:4] [font-variant-ligatures:none]";

export function ExactLines({
  lines,
  code = false,
}: {
  lines: readonly ExactLine[];
  /** A command or a path: its characters stand from left to right in any script. */
  code?: boolean;
}) {
  const isNumbered = lines.length > 1;
  // The widest number and the space after it.
  const gutter = isNumbered ? `calc(${String(lines.length).length}ch + 0.75rem)` : undefined;
  return lines.map((line, i) => (
    <div
      key={i}
      data-line={isNumbered ? i + 1 : undefined}
      style={{ paddingLeft: gutter }}
      className={`relative min-h-5 ${EXACT} ${code ? "[direction:ltr] [unicode-bidi:bidi-override]" : ""} ${
        isNumbered
          ? "before:absolute before:left-0 before:text-fg-subtle before:content-[attr(data-line)]"
          : ""
      }`}
    >
      {line.map((piece, at) =>
        typeof piece === "string" ? (
          piece
        ) : (
          <span
            key={at}
            data-exact-mark={piece.hidden || undefined}
            className={
              piece.hidden
                ? "mx-px rounded-sm bg-tone-danger-bg px-0.5 font-semibold text-tone-danger-fg"
                : "text-fg-subtle"
            }
          >
            {piece.mark}
          </span>
        ),
      )}
    </div>
  ));
}

export interface ExactField {
  /** The argument's own name. */
  label: string;
  lines: readonly ExactLine[];
  code?: boolean;
}

/** Named texts in one box, which scrolls when they are long and says how many lines are below. */
export function ExactText({ fields, label }: { fields: readonly ExactField[]; label: string }) {
  const strings = useUiStrings();
  const box = useRef<HTMLDivElement>(null);
  const [isOpen, setOpen] = useState(false);
  const [runsPast, setRunsPast] = useState(false);
  const [below, setBelow] = useState(0);
  const measure = useCallback(() => {
    const el = box.current;
    if (el === null) return;
    const row = parseFloat(getComputedStyle(el).lineHeight);
    setBelow(Math.max(0, Math.round((el.scrollHeight - el.clientHeight - el.scrollTop) / row)));
    setRunsPast(el.scrollHeight > el.clientHeight + 1);
  }, []);
  // Before paint, so the count is there with the text and nothing under it moves.
  useLayoutEffect(() => {
    measure();
    const el = box.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, fields, isOpen]);
  return (
    <div>
      <div
        ref={box}
        role="region"
        aria-label={label}
        // A box that scrolls is reached and scrolled from the keyboard.
        tabIndex={runsPast ? 0 : undefined}
        onScroll={measure}
        className={`space-y-1 overflow-y-auto rounded-md bg-surface px-2 py-1.5 font-mono text-xs leading-5 text-fg ${
          isOpen ? "" : "max-h-[min(20rem,40dvh)]"
        }`}
      >
        {fields.map(({ label: name, lines, code }, i) => (
          <div key={i} className="flex flex-wrap gap-x-3">
            <span className="text-fg-muted">{name}</span>
            <div className={`min-w-0 flex-1 ${lines.length > 1 ? "basis-full" : "basis-40"}`}>
              <ExactLines lines={lines} code={code} />
            </div>
          </div>
        ))}
      </div>
      {(runsPast || isOpen) && (
        <div className="mt-1 flex min-h-5 flex-wrap items-baseline justify-between gap-x-3 text-xs">
          <span className="font-medium text-fg">{below > 0 ? strings.linesBelow(below) : ""}</span>
          <TextAction aria-expanded={isOpen} onClick={() => setOpen((was) => !was)}>
            {isOpen ? strings.collapse : strings.showWhole}
          </TextAction>
        </div>
      )}
    </div>
  );
}
