/**
 * A background and its text through an element's states: a rule for `:hover`, `:disabled` or
 * `.active` that changes one of them leaves the other as it was, and the two need not be a pair.
 */
import { background, isStrong, textOn, type Fill, type Themed } from "./theme.js";

/**
 * What `/workbench-ui.css`, which comes before a plain page's own sheet, gives a button the page
 * gave no background: it weighs as little as the bare element, so any rule of the page's wins.
 */
export const BASE_BUTTON = { selector: "button", background: "var(--wb-bg)" } as const;

/** The pair to write where the background became `kind` over something that rests on `rest`. */
export function statePair(
  kind: Fill,
  rest: Fill | null,
  off: boolean,
  surface: Themed,
): { fill: Fill; back: string; text: string } {
  // A pressed or hovered button stays the button it was.
  const stays = rest !== null && isStrong(rest) && !isStrong(kind) && !off;
  const fill: Fill = !stays
    ? kind
    : rest === "accent" || rest === "accent-hover"
      ? "accent-hover"
      : rest.startsWith("solid-") && !rest.startsWith("solid-hover-")
        ? (rest.replace("solid-", "solid-hover-") as Fill)
        : rest;
  return { fill, back: background(fill, surface), text: textOn(fill, null, surface) };
}
