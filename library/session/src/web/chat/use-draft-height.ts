import { useLayoutEffect, useState, type KeyboardEvent, type RefObject } from "react";
import {
  chordEquals,
  chordOf,
  currentPlatform,
  parseChord,
} from "@prismshadow/penguin-web/internal";

const taller = parseChord("Alt+Shift+ArrowDown");
const shorter = parseChord("Alt+Shift+ArrowUp");

/** The start page's draft takes more of the window than a conversation's box: two fifths of what the
 * on-screen keyboard leaves, or, sized by hand, up to three. */
const AUTO = 0.4;
const BY_HAND = 0.58;
/** What stays of the page over the foot: the quick starts, whole, up to two rows of them, and the
 * least air around them (prompt-action-row.tsx, start-dashboard.tsx), in rem. */
const TWO_ROWS_REM = 4.675;
const AIR_REM = 0.275;
const STARTS = '[data-slot="examples"]';

/** How tall the box is with so many lines in it, its inset over the first one included. */
function heightOf(box: HTMLElement, lines: number): number {
  const { lineHeight, borderTopWidth } = getComputedStyle(box);
  return parseFloat(lineHeight) * lines + parseFloat(borderTopWidth);
}

/**
 * The most the text may take now: its share of the window, and no more than the page has left
 * beside what stands around the text in the foot (notices, chips, the buttons, the row under the
 * box). A share of the window alone would push Send under its edge on a phone with a notice up.
 * Where that would leave less than two lines, the page's own strip goes first.
 */
export function mostHeight(box: HTMLElement, share: number): number {
  const ofWindow = (window.visualViewport?.height ?? window.innerHeight) * share;
  const foot = box.closest<HTMLElement>('[data-slot="prompt-input-dock"]');
  const page = foot?.closest<HTMLElement>("[data-prompt-input-room]");
  if (!foot || !page || !page.clientHeight || foot.hasAttribute("data-expanded")) return ofWindow;
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const starts = page.querySelector<HTMLElement>(STARTS)?.scrollHeight ?? 0;
  // A pixel more than that: a fraction less than two rows would show one.
  const strip = Math.min(starts, TWO_ROWS_REM * rem) + AIR_REM * rem + 1;
  const left = page.clientHeight - (foot.offsetHeight - box.offsetHeight);
  const roomy = Math.max(left - strip, Math.min(left, heightOf(box, 2)), heightOf(box, 1));
  return Math.min(ofWindow, roomy);
}

/**
 * The start page's text, sized from the keyboard: Alt+Shift+Down makes it taller, Alt+Shift+Up
 * shorter. The height set by hand is local to this draft and gives way to the text's own again
 * once the draft is cleared or back to one line. `tall` while one is set.
 */
export function useDraftHeight(
  textarea: RefObject<HTMLTextAreaElement | null>,
  text: string,
  enabled: boolean,
): { tall: boolean; onResizeKey: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean } {
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const box = textarea.current;
    if (!box || !enabled) return;
    const viewport = window.visualViewport;
    const cap = () => {
      box.style.maxHeight = `${Math.floor(mostHeight(box, height === null ? AUTO : BY_HAND))}px`;
    };
    cap();
    (viewport ?? window).addEventListener("resize", cap);
    // A notice or a row of chips that comes or goes, the quick starts, and the page's own room.
    const foot = box.closest('[data-slot="prompt-input-dock"]');
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(cap);
    const page = foot?.closest("[data-prompt-input-room]");
    for (const el of [foot, page, page?.querySelector(STARTS)]) if (el) observer?.observe(el);
    return () => {
      (viewport ?? window).removeEventListener("resize", cap);
      observer?.disconnect();
    };
  }, [enabled, height, textarea]);

  useLayoutEffect(() => {
    const box = textarea.current;
    if (!box || height === null) return;
    box.style.height = "0px";
    const lines = box.scrollHeight / parseFloat(getComputedStyle(box).lineHeight);
    const byHand = text !== "" && lines >= 2;
    box.style.height = byHand ? `${height}px` : "";
    if (!byHand) setHeight(null);
  }, [height, text, textarea]);

  const onResizeKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    const down = event.key === "ArrowDown";
    if (!enabled || event.nativeEvent.isComposing || (!down && event.key !== "ArrowUp"))
      return false;
    const chord = chordOf(event.nativeEvent, currentPlatform());
    if (!chordEquals(chord, down ? taller : shorter)) return false;
    event.preventDefault();
    const box = event.currentTarget;
    const least = heightOf(box, 2);
    const most = mostHeight(box, BY_HAND);
    setHeight(Math.round(Math.max(least, Math.min(most, box.offsetHeight + (down ? 16 : -16)))));
    return true;
  };
  return { tall: height !== null, onResizeKey };
}
