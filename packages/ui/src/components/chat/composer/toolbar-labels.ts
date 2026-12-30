/**
 * Whether the composer's toolbar has room for the words of its toggles (`ToolbarToggle`). They are
 * the first thing to give way, and they give way whole: shown only while every other control keeps
 * its full width, the model's name included. So the answer is measured, not read off a width: how
 * much the row needs depends on the language, the model and what stands in it.
 *
 * The row says the answer as `data-labels` (`shown` or `hidden`), which the toggles read through
 * its `group/toolbar`, and `onChange` hears it, for a caller that names a toggle elsewhere while
 * its words are hidden. The measuring happens before the paint, and takes no part in the answer:
 * the row is always measured with the words in it.
 *
 * The muted hint after the tools takes what is left over, and is not drawn where that would cut it
 * (`data-hint="cut"`).
 */
import { useLayoutEffect, useRef } from "react";
import type { RefObject } from "react";

/** Lays the row out with the words shown and nothing allowed to shrink, and sees whether it fits. */
function labelsFit(row: HTMLElement, tools: HTMLElement, actions: HTMLElement): boolean {
  row.dataset["labels"] = "shown";
  const { flexShrink } = actions.style;
  actions.style.flexShrink = "0";
  const fits = tools.scrollWidth <= tools.clientWidth;
  actions.style.flexShrink = flexShrink;
  return fits;
}

export function useToolbarLabels(
  row: RefObject<HTMLElement | null>,
  /** Something else stands in for the tools: the last answer holds until they are back. */
  paused: boolean,
  onChange?: (shown: boolean) => void,
): void {
  const report = useRef(onChange);
  report.current = onChange;
  useLayoutEffect(() => {
    const box = row.current;
    const tools = box?.firstElementChild;
    const actions = box?.lastElementChild;
    if (paused || !box || !(tools instanceof HTMLElement) || !(actions instanceof HTMLElement)) {
      return;
    }
    let last: boolean | undefined;
    const measure = () => {
      const fits = labelsFit(box, tools, actions);
      box.dataset["labels"] = fits ? "shown" : "hidden";
      const hint = tools.children[1];
      box.dataset["hint"] = hint && hint.scrollWidth > hint.clientWidth ? "cut" : "whole";
      if (fits !== last) report.current?.(fits);
      last = fits;
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    // The row for its room, the two groups for what stands in them.
    const observer = new ResizeObserver(measure);
    for (const element of [box, tools.firstElementChild, actions]) {
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [row, paused]);
}
