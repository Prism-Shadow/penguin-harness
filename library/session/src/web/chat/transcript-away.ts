/**
 * Whether the reader has scrolled the transcript away from its end: the main composer rests as a
 * low bar while they read history, and opens again when they come back to the end (chat-input.tsx,
 * the kit's `PromptInputStack collapsed`).
 *
 * Two thresholds, so the change cannot feed itself. Folding the composer gives its height back to
 * the transcript, which brings the end that much closer: were the fold judged at the same
 * distance that opens the composer again, a reader who stopped just past it would see the bar
 * open and close in turn. So the composer opens within `AT_END_PX` of the end (where the stream
 * also follows the newest line), and folds only past `AWAY_PX`, or past the room the fold gives
 * back plus twice the opening distance when that is more.
 *
 * Only a scroll of the transcript is judged: the composer opening or folding resizes the
 * scroller without moving it, and content arriving at the end keeps a following view at the end.
 * `byUser` says whether the last change came from the reader's own scrolling (a wheel, a touch, a
 * key, a press on the scrollbar or the jump-to-latest button in the last second); a position
 * restored when a conversation opens is not, and is applied without motion.
 */
import { useEffect, useRef, useState, type RefObject } from "react";

/** Within this distance of the end, the transcript is read to its end: the composer opens. */
export const AT_END_PX = 24;
/** Past this distance from the end (at least), the reader is reading history: the composer folds. */
export const AWAY_PX = 160;
/** A scroll this soon after the reader's own input is theirs. */
const INPUT_WINDOW_MS = 1000;

export interface TranscriptAway {
  away: boolean;
  byUser: boolean;
}

const AT_END: TranscriptAway = { away: false, byUser: false };

/** The next state for a transcript `dist` px from its end, given the room folding gives back. */
export function judgeAway(away: boolean, dist: number, foldRoomPx: number): boolean {
  if (away) return dist > AT_END_PX;
  return dist > Math.max(AWAY_PX, foldRoomPx + 2 * AT_END_PX);
}

export function useTranscriptAway(
  scrollRef: RefObject<HTMLElement | null> | undefined,
  /** The height the composer gives back when it folds (px), read when the fold is judged. */
  foldRoom: () => number,
): TranscriptAway {
  const [state, setState] = useState<TranscriptAway>(AT_END);
  const foldRoomRef = useRef(foldRoom);
  foldRoomRef.current = foldRoom;
  useEffect(() => {
    if (!scrollRef) return undefined;
    let inputAt = -Infinity;
    let watched: HTMLElement | null = null;
    const markInput = () => {
      inputAt = performance.now();
    };
    // Scrolling keys reach the transcript from wherever focus is (the page, the transcript).
    const onKey = (e: KeyboardEvent) => {
      if (SCROLL_KEYS.has(e.key)) markInput();
    };
    const watch = (el: HTMLElement | null) => {
      if (el === watched) return;
      for (const type of INPUT_EVENTS) watched?.removeEventListener(type, markInput, true);
      watched = el;
      for (const type of INPUT_EVENTS)
        el?.addEventListener(type, markInput, { capture: true, passive: true });
    };
    const judge = () => {
      const el = scrollRef.current;
      watch(el);
      if (!el || el.clientHeight === 0) return;
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      setState((prev) => {
        const away = judgeAway(prev.away, dist, foldRoomRef.current());
        if (away === prev.away) return prev;
        return { away, byUser: performance.now() - inputAt < INPUT_WINDOW_MS };
      });
    };
    // Scroll does not bubble: listen in the capture phase, for whichever element the ref holds
    // now (the transcript is remounted on a session switch and while history loads).
    const onScroll = (e: Event) => {
      if (e.target === scrollRef.current) judge();
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    document.addEventListener("keydown", onKey, { capture: true, passive: true });
    judge();
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      document.removeEventListener("keydown", onKey, { capture: true });
      watch(null);
    };
  }, [scrollRef]);
  return scrollRef ? state : AT_END;
}

/** What the reader does to scroll: these mark the next scroll as theirs. */
const INPUT_EVENTS = ["wheel", "touchmove", "pointerdown"] as const;
const SCROLL_KEYS = new Set(["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]);
