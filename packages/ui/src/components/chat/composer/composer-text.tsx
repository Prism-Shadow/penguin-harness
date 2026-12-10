/**
 * The composer's text body: the textarea the user types in, with a Markdown highlight drawn over
 * it (design 06, 「输入框的 Markdown 高亮」).
 *
 * The textarea is the only editing surface and holds the only copy of the text: what it holds is
 * what the caller sends, byte for byte. The highlight is a layer above it that the pointer and
 * assistive technology pass through. It repeats the textarea's text in the same font, size, line
 * height, padding, wrapping, width and scroll position, and the textarea's own glyphs are made
 * transparent under it, so the caret, the selection and the IME stay the textarea's. No mark
 * changes a glyph's advance width (weight is a stroke, code is a fill), so the two never drift
 * apart.
 *
 * The layer stands aside, leaving the textarea to draw its own text, while there is nothing to
 * highlight (no value, or an uncontrolled textarea) and while an IME composition is open, so the
 * composing text and its underline look as the platform draws them.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { ReactNode, Ref, TextareaHTMLAttributes } from "react";
import { markdownRuns, type MarkdownMark } from "./composer-markdown";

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

/** Each mark's look; none may change a glyph's width. */
const MARK_CLASS: Record<MarkdownMark, string> = {
  marker: "text-fg-subtle",
  heading: "text-fg-emphasis [-webkit-text-stroke:0.04em_currentColor]",
  quote: "text-fg-muted",
  strong: "text-fg-emphasis [-webkit-text-stroke:0.04em_currentColor]",
  emphasis: "text-fg-emphasis",
  strike: "line-through decoration-fg-muted",
  code: "rounded-sm bg-fill-neutral",
  codeBlock: "bg-fill-neutral",
  link: "text-link",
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
  const layer = useRef<HTMLDivElement>(null);
  const page = useRef<HTMLDivElement>(null);
  const [composing, setComposing] = useState(false);
  const value = typeof text.value === "string" ? text.value : "";
  const highlighted = value !== "" && !composing;
  // Only a change of text redraws the highlight, not every render of the chat input around it.
  const drawn = useMemo(() => (highlighted ? highlight(value) : null), [highlighted, value]);

  // The layer follows the textarea's text width (a scrollbar narrows it) and scroll position.
  const follow = useCallback(() => {
    const el = box.current;
    if (!el || !layer.current || !page.current) return;
    page.current.style.width = `${el.clientWidth}px`;
    layer.current.scrollTop = el.scrollTop;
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

  return (
    <div className="relative">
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
        ref={layer}
        aria-hidden
        data-slot="composer-highlight"
        hidden={!highlighted}
        className="pointer-events-none absolute inset-0 overflow-hidden peer-disabled:opacity-60"
      >
        <div
          ref={page}
          className={`${TEXT} [overflow-wrap:break-word] whitespace-pre-wrap text-fg`}
        >
          {drawn}
        </div>
      </div>
    </div>
  );
}

function highlight(value: string): ReactNode {
  const runs = markdownRuns(value).map((run, i) =>
    run.marks.length === 0 ? (
      run.text
    ) : (
      <span
        key={i}
        data-mark={run.marks.join(" ")}
        className={run.marks.map((mark) => MARK_CLASS[mark]).join(" ")}
      >
        {run.text}
      </span>
    ),
  );
  // A trailing newline opens a line the textarea scrolls to; the layer needs it to scroll as far.
  return value.endsWith("\n") ? [...runs, <br key="end" />] : runs;
}
