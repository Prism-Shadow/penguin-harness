/**
 * Single-line truncated text: attaches a tooltip (the kit's `Tooltip`, hover or focus to see
 * the full text) **only when actually truncated**.
 *
 * The site-wide rule is "don't duplicate a tooltip when the element already shows
 * the text", but text whose tail is cut off by `truncate` isn't fully shown —
 * this is the one exception. Whether it overflows must be measured
 * (`scrollWidth > clientWidth`), and re-measured whenever the container's size
 * changes (sidebar collapse / window resize).
 *
 * A cut line never moves to show its tail: hover moves nothing, so the ellipsis stays and the
 * tooltip says the text whole. The full text always stays in the DOM, so the accessible name
 * carries it no matter how much of it is visually clipped.
 *
 * `codeTooltip` sets the panel as code, for a line that is a command rather than a name: a
 * command runs long, and reads whole only in monospace with its own line breaks. The same
 * rule decides whether the panel may open: it is held shut while the text fits.
 */
import { useLayoutEffect, useRef, useState } from "react";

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
  /** Whether the line is measurably cut: only then does it get the tooltip. */
  const [cut, setCut] = useState(false);

  // className is also a dependency: when the caller switches to font-medium in the
  // selected state, the font weight changes and content width (scrollWidth) changes
  // with it, but this element is a flex child whose width is constrained by its
  // parent, so clientWidth doesn't move -> ResizeObserver won't fire. Without
  // re-measuring, this would under-report or over-report the overflow.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    // The subpixel tolerance lives in revealDistancePx (title-reveal.ts) so a 1px
    // rounding artifact produces no spurious tooltip.
    const measure = () => setCut(revealDistancePx(el.scrollWidth, el.clientWidth) > 0);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, className]);

  const line = (
    <span ref={ref} className={cn("truncate", className)}>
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
