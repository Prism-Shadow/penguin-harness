/**
 * The composer's text body: the textarea the user types in, with a Markdown highlight drawn under
 * it (design 06, 「输入框的 Markdown 高亮」).
 *
 * The textarea is the only editing surface and holds the only copy of the text: what it holds is
 * what the caller sends, byte for byte. The highlight is a layer beneath it that the pointer and
 * assistive technology never reach. It repeats the textarea's text in the same font, size, line
 * height, padding, wrapping, width and scroll position, and the textarea's own glyphs are made
 * transparent, so the highlight's glyphs show through them. The textarea stays on top, so its
 * caret, its selection and its IME are drawn over everything the layer paints, the code fills
 * included. No mark changes a glyph's advance width (weight is a shadow, code is a fill, and
 * emphasis slants only where the font is measured to slant at its upright widths:
 * composer-slant.tsx), so the two never drift apart.
 *
 * Alignment rests on three things the layer copies from the textarea on every render and resize:
 * - its text width, which a scrollbar narrows: the layer takes the box's own width less the
 *   scrollbar, so a fractional width is kept exactly and both wrap at the same point;
 * - its scroll position, applied as a translation, which no scroll limit of the layer can clamp;
 * - a draft ending in a line break, which opens one more line in the textarea: the layer's last
 *   line holds a `<br>` so it is as tall.
 *
 * The layer stands aside, leaving the textarea to draw its own text, while there is nothing to
 * highlight (no value, or an uncontrolled textarea) and while an IME composition is open, so the
 * composing text and its underline look as the platform draws them.
 */
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, Ref, TextareaHTMLAttributes } from "react";
import {
  markdownLines,
  type MarkdownLine,
  type MarkdownMark,
  type MarkdownRun,
} from "./composer-markdown";
import { useSlantFits } from "./composer-slant";

/** The text body's attributes: everything but its look and its starting height. */
export type ComposerTextareaProps = Omit<
  TextareaHTMLAttributes<HTMLTextAreaElement>,
  "className" | "rows"
> & { ref?: Ref<HTMLTextAreaElement> };

/**
 * The type shared by the textarea and its highlight: any difference would misalign them. The body
 * rung rather than the form controls' small one: this is a typing surface for prose the user
 * composes and re-reads, and the toolbar under it is the small rung.
 */
const TEXT = "px-1 py-0.5 font-sans text-base leading-6";

/**
 * Weight without a wider glyph: the glyph drawn again a hair to the right. A horizontal double
 * strike keeps the gaps between horizontal strokes open, where an outline stroke fills the
 * counters of dense Han characters.
 */
const WEIGHT = "[text-shadow:0.035em_0_0_currentColor]";

/** Each mark's look; none may change a glyph's width. A code span's fill is its group's. */
const MARK_CLASS: Record<MarkdownMark, string> = {
  marker: "text-fg-subtle",
  heading: `text-fg-emphasis ${WEIGHT}`,
  quote: "text-fg-muted",
  strong: `text-fg-emphasis ${WEIGHT}`,
  emphasis: "text-fg-emphasis group-data-[slant]/page:italic",
  code: "",
  link: "text-link underline decoration-link/40 underline-offset-2",
};

export function ComposerText({
  textarea,
  capped,
}: {
  textarea: ComposerTextareaProps;
  /** Whether the body stops growing at about six lines (no caller-sized height). */
  capped: boolean;
}) {
  const { ref, onScroll, onCompositionStart, onCompositionEnd, ...text } = textarea;
  const box = useRef<HTMLTextAreaElement | null>(null);
  const page = useRef<HTMLDivElement>(null);
  const [composing, setComposing] = useState(false);
  const { probe, fits: slants } = useSlantFits(TEXT);
  const value = typeof text.value === "string" ? text.value : "";
  const highlighted = value !== "" && !composing;
  // Only a change of text recognises the draft again, not every render of the chat input around it.
  const lines = useMemo(() => (highlighted ? markdownLines(value) : null), [highlighted, value]);

  // The layer follows the textarea's text width (a scrollbar narrows it) and scroll position.
  const follow = useCallback(() => {
    const el = box.current;
    const layer = page.current;
    if (!el || !layer) return;
    layer.style.width = `calc(100% - ${el.offsetWidth - el.clientWidth}px)`;
    layer.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`;
  }, []);
  useLayoutEffect(follow);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(follow);
    observer.observe(el);
    return () => observer.disconnect();
  }, [follow]);

  const setRef = (el: HTMLTextAreaElement | null) => {
    box.current = el;
    if (typeof ref === "function") ref(el);
    else if (ref) ref.current = el;
  };

  // Its own stacking context, so the layer sits behind the textarea and nothing else.
  return (
    <div className="relative isolate">
      <textarea
        ref={setRef}
        rows={2}
        {...text}
        onScroll={(e) => {
          follow();
          onScroll?.(e);
        }}
        onCompositionStart={(e) => {
          setComposing(true);
          onCompositionStart?.(e);
        }}
        onCompositionEnd={(e) => {
          setComposing(false);
          onCompositionEnd?.(e);
        }}
        className={`${capped ? "max-h-44" : ""} peer block min-h-[60px] w-full resize-none bg-transparent ${TEXT} placeholder:text-fg-subtle focus:outline-none disabled:cursor-not-allowed disabled:opacity-60 ${
          highlighted ? "text-transparent caret-fg selection:text-transparent" : ""
        }`}
      />
      <div
        aria-hidden
        data-slot="composer-highlight"
        hidden={!highlighted}
        className="pointer-events-none absolute inset-0 z-behind overflow-hidden peer-disabled:opacity-60"
      >
        <div
          ref={page}
          {...(slants ? { "data-slant": "" } : {})}
          className={`group/page ${TEXT} [overflow-wrap:break-word] whitespace-pre-wrap text-fg`}
        >
          {lines?.map((line, i) => (
            <Line
              key={i}
              line={line}
              joined={i < lines.length - 1}
              blockTop={line.kind === "code" && lines[i - 1]?.kind !== "code"}
              blockEnd={line.kind === "code" && lines[i + 1]?.kind !== "code"}
            />
          ))}
        </div>
      </div>
      {probe}
    </div>
  );
}

/**
 * One line of the draft as a block, so a fenced code block's fill spans the line's full width and
 * height. A line that is not the last ends with its `\n`, which keeps the layer's text the draft's
 * and, at the end of a block, opens no line of its own. The last line, when the draft ends in a
 * line break, is empty and holds a `<br>` to stand as tall as the line the textarea opens there.
 */
function LineBlock({
  line,
  joined,
  blockTop,
  blockEnd,
}: {
  line: MarkdownLine;
  /** Whether a line follows this one. */
  joined: boolean;
  /** Whether this is a code block's first line. */
  blockTop: boolean;
  /** Whether this is a code block's last line. */
  blockEnd: boolean;
}) {
  const code = line.kind === "code";
  const corners = `${blockTop ? "rounded-t-sm" : ""} ${blockEnd ? "rounded-b-sm" : ""}`;
  // A code line's fill reaches into the text body's side padding: a negative margin paid back as
  // padding leaves the text where it was. The fill is the inline code's: the transcript's code
  // background is the composer's own surface in Primer's dark mode, where it would not show.
  const fill = code ? `-mx-1 bg-fill-neutral px-1 ${corners}` : undefined;
  return (
    <div data-line={line.kind} className={fill}>
      {inlineRuns(line.runs)}
      {joined && "\n"}
      {!joined && line.runs.length === 0 && <br />}
    </div>
  );
}

/**
 * Memoised: the recogniser hands back the same object for an unchanged line, so typing redraws the
 * line being typed in, not the draft.
 */
const Line = memo(LineBlock);

/** A line's runs as spans; consecutive runs of one code span share a single fill. */
function inlineRuns(runs: readonly MarkdownRun[]): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < runs.length) {
    const from = i;
    if (runs[i]!.marks.includes("code")) {
      while (i < runs.length && runs[i]!.marks.includes("code")) i++;
      out.push(codeFill(runs.slice(from, i), from));
    } else {
      out.push(runSpan(runs[i]!, i));
      i++;
    }
  }
  return out;
}

/** One code span, its backticks included, under a single fill. */
function codeFill(runs: readonly MarkdownRun[], key: number): ReactNode {
  const fill =
    "rounded-sm bg-fill-neutral [box-decoration-break:clone] [-webkit-box-decoration-break:clone]";
  return (
    <span key={key} className={fill}>
      {runs.map((run, j) => runSpan(run, key + j))}
    </span>
  );
}

function runSpan(run: MarkdownRun, key: number): ReactNode {
  if (run.marks.length === 0) return run.text;
  return (
    <span
      key={key}
      data-mark={run.marks.join(" ")}
      className={run.marks.map((mark) => MARK_CLASS[mark]).join(" ")}
    >
      {run.text}
    </span>
  );
}
