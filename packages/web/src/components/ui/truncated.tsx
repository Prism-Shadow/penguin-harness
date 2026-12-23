/**
 * Single-line truncated text: attaches a tooltip (the kit's `Tooltip`, hover or focus to see
 * the full text) **only when actually truncated**.
 *
 * Overflow is measured lazily on pointer enter or focus so mounting lists of rows never forces
 * synchronous layout or allocates per-row ResizeObservers/Tooltip listeners while at rest. A line
 * found cut is watched from then on: the window can widen, or the text shorten, under a pointer that
 * rests on it, and a whole line has no hint.
 */
import { useCallback, useEffect, useRef, useState } from "react";

import { Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";
import { revealDistancePx } from "../../lib/title-reveal";

export function Truncated({
  text,
  className = "",
  codeTooltip = false,
}: {
  text: string;
  className?: string;
  /** Set the tooltip that discloses a clipped tail as code (a background process's command). */
  codeTooltip?: boolean;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  /** Whether the line is measurably cut when inspected on hover/focus: only then does it mount a Tooltip. */
  const [cut, setCut] = useState(false);

  const checkOverflow = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const text = document.createRange();
    text.selectNodeContents(el);
    const isCut =
      revealDistancePx(text.getBoundingClientRect().width, el.getBoundingClientRect().width) > 0;
    setCut((prev) => (prev === isCut ? prev : isCut));
  }, []);

  useEffect(() => {
    if (!cut || ref.current === null) return;
    // It reports once at the start, which measures a new text too.
    const observer = new ResizeObserver(checkOverflow);
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [cut, text, checkOverflow]);

  const line = (
    <span
      ref={ref}
      className={cn("block truncate", className)}
      onPointerEnter={checkOverflow}
      onFocus={checkOverflow}
    >
      {text}
    </span>
  );
  if (!cut) return line;
  // The line is cut: the tooltip says it whole.
  return (
    <Tooltip>
      <TooltipTrigger render={line} />
      <TooltipContent
        side="bottom"
        className={cn("max-w-96 break-words", codeTooltip && "font-mono whitespace-pre-wrap")}
      >
        {text}
      </TooltipContent>
    </Tooltip>
  );
}
