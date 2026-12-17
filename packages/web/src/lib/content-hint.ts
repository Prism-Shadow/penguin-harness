import type { TooltipHint } from "@prismshadow/penguin-kit";
import {
  hintAllowedFor,
  isCutOff,
  lineRequest,
  readingText,
  shortenedLines,
  tooltipRequest,
} from "@prismshadow/penguin-ui";

function lineStyle(element: Element) {
  const style = getComputedStyle(element);
  return {
    textOverflow: style.textOverflow,
    lineClamp: style.getPropertyValue("-webkit-line-clamp"),
    fontFamily: style.fontFamily,
  };
}

/** Resolve catalog hints and the first clipped line of a composite control at hover time. */
export function contentHint(target: Element): TooltipHint | null {
  const anchor = target.closest("[data-tooltip]");
  if (anchor) {
    const hint = tooltipRequest(anchor);
    if (!hint || !hintAllowedFor(anchor, hint.extra)) return null;
    return { anchor, label: hint.label, side: hint.placement, code: hint.content === "code" };
  }
  for (const line of shortenedLines(target, lineStyle)?.lines ?? []) {
    if (!(line instanceof HTMLElement) || !isCutOff(line) || line.closest("[title]")) continue;
    const hint = lineRequest(readingText(line), lineStyle(line));
    if (hint) return { anchor: line, label: hint.label, code: hint.content === "code" };
  }
  return null;
}
