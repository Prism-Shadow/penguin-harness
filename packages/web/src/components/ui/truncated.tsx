/**
 * Single-line truncated text: has a tooltip (the kit's `Tooltip`, hover to see the full text)
 * **only while actually truncated**.
 *
 * Overflow is measured lazily, when the pointer or the focus comes, so mounting never forces
 * synchronous layout. The line is the tooltip's trigger from the start: exchanged for one on arrival,
 * it would come under a pointer that already rests, and no tooltip opens over that. A line found cut
 * is watched from then on: the window can widen, or the text shorten, under a pointer that rests on
 * it, and a whole line has no hint.
 *
 * `scrollReveal` scrolls the clipped tail into view instead (#309): while the nearest
 * `data-title-reveal` ancestor (the sidebar conversation row) is hovered or holds keyboard focus, the
 * text slides left by the measured overflow at a constant reading speed, holds at the end, and snaps
 * back the instant the hover/focus ends. The animation itself is pure CSS (styles.css
 * `title-scroll-reveal` keyframes); this component only measures and publishes two numbers. With
 * reduced motion, where styles.css switches the keyframes off, the line has the tooltip like any
 * other; never both, which would put a tooltip over the text sliding past underneath it (#570).
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";

import { Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";
import { usePrefersReducedMotion } from "@prismshadow/penguin-ui";
import { revealDistancePx, revealDurationMs, titleDisclosure } from "../../lib/title-reveal";

/** How far the text in `el` runs past it, in px; 0 when it fits. */
function overflowPx(el: HTMLElement): number {
  const text = document.createRange();
  text.selectNodeContents(el);
  return revealDistancePx(text.getBoundingClientRect().width, el.getBoundingClientRect().width);
}

export function Truncated({
  scrollReveal = false,
  ...line
}: {
  text: string;
  className?: string;
  /** Scroll the clipped tail into view while a `data-title-reveal` ancestor is hovered / keyboard-focused (sidebar conversation rows). */
  scrollReveal?: boolean;
  /** Set the tooltip that discloses a clipped tail as code (a background process's command). */
  codeTooltip?: boolean;
}) {
  const reducedMotion = usePrefersReducedMotion();
  const scrolls = titleDisclosure({ overflowing: true, scrollReveal, reducedMotion }) === "scroll";
  return scrolls ? <ScrollingLine {...line} /> : <HintedLine {...line} />;
}

function HintedLine({
  text,
  className = "",
  codeTooltip = false,
}: {
  text: string;
  className?: string;
  codeTooltip?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  /** Whether the line is measurably cut, as last inspected on hover or focus. */
  const [cut, setCut] = useState(false);

  const checkOverflow = useCallback((): boolean => {
    const isCut = ref.current !== null && overflowPx(ref.current) > 0;
    setCut(isCut);
    return isCut;
  }, []);

  useEffect(() => {
    if (!cut || ref.current === null) return;
    // It reports once at the start, which measures a new text too.
    const observer = new ResizeObserver(checkOverflow);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [cut, text, checkOverflow]);

  /** The tooltip hears of the pointer or the focus only over a line that is cut. */
  const ask = (event: { preventBaseUIHandler: () => void }) => {
    if (!cut && !checkOverflow()) event.preventBaseUIHandler();
  };
  // While the pointer is on the line, penguin-ui's app-wide hint for cut lines leaves it alone. That
  // one asks in this same event, before React would have drawn the attribute; it still answers for
  // the button around the line, by its focus or beside the text.
  const own = (event: PointerEvent<HTMLElement>, on: boolean) =>
    event.currentTarget.toggleAttribute("data-tooltip-owned", on);

  return (
    <Tooltip>
      <TooltipTrigger
        render={<span ref={ref} className={cn("block truncate", className)} />}
        onPointerEnter={(event) => {
          own(event, true);
          ask(event);
        }}
        onPointerMove={ask}
        onPointerLeave={(event) => own(event, false)}
        onFocus={ask}
      >
        {text}
      </TooltipTrigger>
      {cut && (
        <TooltipContent
          side="bottom"
          className={cn("max-w-96 break-words", codeTooltip && "font-mono whitespace-pre-wrap")}
        >
          {text}
        </TooltipContent>
      )}
    </Tooltip>
  );
}

function ScrollingLine({ text, className = "" }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  /** Measured overflow in px (0 = fits): the scroll distance. */
  const [overflow, setOverflow] = useState(0);

  // className is also a dependency: a selected row's heavier weight widens the text while the box,
  // held by its parent, stays as it is, so ResizeObserver doesn't fire. Measuring mid-scroll is safe:
  // the animation only moves the inner span.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflow(overflowPx(el));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, className]);

  return (
    <span
      ref={ref}
      className={cn("truncate", className, overflow > 0 && "title-scroll")}
      {...(overflow > 0 && {
        // The scroll is the hint: penguin-ui's one for cut lines stays off the text sliding past.
        "data-tooltip-owned": "",
        style: {
          "--title-scroll-shift": `-${overflow}px`,
          "--title-scroll-ms": `${revealDurationMs(overflow)}ms`,
        } as CSSProperties,
      })}
    >
      {/* The keyframes make this child an inline-block and move it; at rest it is inline, like bare
          text (native ellipsis included). */}
      <span className="title-scroll-text">{text}</span>
    </span>
  );
}
