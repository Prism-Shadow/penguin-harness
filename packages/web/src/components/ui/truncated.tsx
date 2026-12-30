/**
 * Single-line truncated text: has a tooltip (the kit's `Tooltip`, hover or focus to see the full
 * text) **only while actually truncated**.
 *
 * Overflow is measured lazily, when the pointer or the focus comes, so mounting never forces
 * synchronous layout. The line is the tooltip's trigger from the start: exchanged for one on arrival,
 * it would come under a pointer that already rests, and no tooltip opens over that. A line found cut
 * is watched from then on: the window can widen, or the text shorten, under a pointer that rests on
 * it, and a whole line has no hint.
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
  /** Whether the line is measurably cut, as last inspected on hover or focus. */
  const [cut, setCut] = useState(false);

  const checkOverflow = useCallback((): boolean => {
    const el = ref.current;
    if (!el) return false;
    const text = document.createRange();
    text.selectNodeContents(el);
    const isCut =
      revealDistancePx(text.getBoundingClientRect().width, el.getBoundingClientRect().width) > 0;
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

  return (
    <Tooltip>
      <TooltipTrigger
        render={<span ref={ref} className={cn("block truncate", className)} />}
        onPointerEnter={ask}
        onPointerMove={ask}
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
