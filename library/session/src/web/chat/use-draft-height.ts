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
      const room = viewport?.height ?? window.innerHeight;
      box.style.maxHeight = `${Math.round(room * (height === null ? AUTO : BY_HAND))}px`;
    };
    cap();
    (viewport ?? window).addEventListener("resize", cap);
    return () => (viewport ?? window).removeEventListener("resize", cap);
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
    const { lineHeight, borderTopWidth } = getComputedStyle(box);
    const least = parseFloat(lineHeight) * 2 + parseFloat(borderTopWidth);
    const most = (window.visualViewport?.height ?? window.innerHeight) * BY_HAND;
    setHeight(Math.round(Math.max(least, Math.min(most, box.offsetHeight + (down ? 16 : -16)))));
    return true;
  };
  return { tall: height !== null, onResizeKey };
}
