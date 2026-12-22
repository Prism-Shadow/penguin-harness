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
 * What is judged: a new transcript element (a conversation opened, history read again) once the
 * stream has put it at its place, every scroll of it, and every resize of it or of its content.
 * As it is mounted a transcript stands at its top, far from its end: judged there, the composer
 * would be drawn folded for one frame of every switch, and the text jump as it opened. A resize
 * folds the composer only when the reader had already left the end before it (they scrolled up
 * while a reply streams on below): content arriving under a view that follows the end can be
 * measured a moment before the stream follows it down, and must not fold it. The composer opening
 * or folding resizes the scroller without moving its content, which the thresholds above absorb.
 *
 * `byUser` says whether a change is drawn with motion: a scroll the reader made (any key, press,
 * wheel or touch in the page just before, so the jump-to-latest glide counts) and a fold under a
 * reader already reading are; a new element, any other resize and a scroll nobody asked for (the
 * position restored when a conversation opens) draw the composer as it stands. With no transcript on screen (an empty conversation), it is at the end.
 */
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/** Within this distance of the end, the transcript is read to its end: the composer opens. */
export const AT_END_PX = 24;
/** Past this distance from the end (at least), the reader is reading history: the composer folds. */
export const AWAY_PX = 160;

export interface TranscriptAway {
  away: boolean;
  byUser: boolean;
}

const AT_END: TranscriptAway = { away: false, byUser: false };

/** The next state for a transcript `dist` px from its end; `foldRoom` is read only to fold. */
export function judgeAway(away: boolean, dist: number, foldRoom: number | (() => number)): boolean {
  if (away) return dist > AT_END_PX;
  if (dist <= AWAY_PX) return false;
  const room = typeof foldRoom === "function" ? foldRoom() : foldRoom;
  return dist > Math.max(AWAY_PX, room + 2 * AT_END_PX);
}

export type JudgeCause = "element" | "scroll" | "resize";

/**
 * The next state for a judgement of `cause`, `dist` px from the end, `lastDist` where the last
 * judgement found it: a resize folds only a view that had already left the end.
 */
export function nextAway(
  prev: TranscriptAway,
  cause: JudgeCause,
  dist: number,
  foldRoom: () => number,
  readerActed: boolean,
  lastDist = 0,
): TranscriptAway {
  const away = judgeAway(prev.away, dist, foldRoom);
  const detached = lastDist > AT_END_PX;
  if (away === prev.away || (away && cause === "resize" && !detached)) return prev;
  return { away, byUser: (cause === "scroll" && readerActed) || (away && cause === "resize") };
}

/**
 * When the reader last pressed a key or a pointer, turned a wheel or moved a touch anywhere in
 * the page: a scroll or a focus that follows within a second is theirs.
 */
let readerInputAt = -Infinity;
let readerKeyAt = -Infinity;
let readerInputHeard = false;
export function readerJustActed(): boolean {
  return performance.now() - readerInputAt < 1000;
}
/** Tab was the reader's last input, just now: a focus that follows is one they moved there. */
export function readerJustTabbed(): boolean {
  return readerKeyAt >= readerInputAt && performance.now() - readerKeyAt < 1000;
}
export function hearReaderInput(): void {
  if (readerInputHeard || typeof document === "undefined") return;
  readerInputHeard = true;
  const mark = (e: Event) => {
    readerInputAt = performance.now();
    if (e.type === "keydown" && (e as KeyboardEvent).key === "Tab") readerKeyAt = readerInputAt;
  };
  for (const type of ["pointerdown", "keydown", "wheel", "touchmove"])
    document.addEventListener(type, mark, { capture: true, passive: true });
}

export function useTranscriptAway(
  scrollRef: RefObject<HTMLElement | null> | undefined,
  /** The height the composer gives back when it folds (px), read only when a fold is judged. */
  foldRoom: () => number,
  /** Where the reader left this transcript: the composer's first frame, until its place is read. */
  leftAway = false,
): TranscriptAway {
  const [state, setState] = useState<TranscriptAway>(
    leftAway ? { away: true, byUser: false } : AT_END,
  );
  const foldRoomRef = useRef(foldRoom);
  foldRoomRef.current = foldRoom;
  const judgeRef = useRef<(cause: JudgeCause) => void>(() => {});
  // The element judged last, and the observer that watches it.
  const watched = useRef<{ el: HTMLElement | null; ro: ResizeObserver | null }>({ el: null, ro: null });
  const lastDist = useRef(0);

  useEffect(() => {
    if (!scrollRef) return undefined;
    hearReaderInput();
    const judge = (given: JudgeCause) => {
      const el = scrollRef.current;
      const same = el === watched.current.el;
      const cause = same ? given : "element";
      if (!same) {
        watched.current.ro?.disconnect();
        // Its first reading comes after the layout of the frame the element appears in, and after
        // the stream's own observer has scrolled it to its place: that one judges the element.
        let first = true;
        const read = () => {
          judge(first ? "element" : "resize");
          first = false;
        };
        const ro = el && typeof ResizeObserver !== "undefined" ? new ResizeObserver(read) : null;
        if (el && ro) {
          ro.observe(el);
          if (el.firstElementChild) ro.observe(el.firstElementChild);
        }
        watched.current = { el, ro };
        if (ro) return;
      }
      if (!el || el.clientHeight === 0) {
        if (!el && !same) setState((prev) => (prev.away ? AT_END : prev));
        return;
      }
      const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
      const acted = readerJustActed();
      const last = cause === "element" ? 0 : lastDist.current;
      lastDist.current = dist;
      setState((prev) => nextAway(prev, cause, dist, () => foldRoomRef.current(), acted, last));
    };
    judgeRef.current = judge;
    // Scroll does not bubble: listen in the capture phase, for whichever element the ref holds.
    const onScroll = (e: Event) => {
      if (e.target === scrollRef.current) judge("scroll");
    };
    document.addEventListener("scroll", onScroll, { capture: true, passive: true });
    judge("element");
    return () => {
      document.removeEventListener("scroll", onScroll, { capture: true });
      watched.current.ro?.disconnect();
      watched.current = { el: null, ro: null };
      judgeRef.current = () => {};
    };
  }, [scrollRef]);

  // The transcript element comes and goes without this component remounting (history loading,
  // a conversation with nothing yet): each commit checks whether the ref holds another element.
  useLayoutEffect(() => {
    if (scrollRef && scrollRef.current !== watched.current.el) judgeRef.current("element");
  });

  return scrollRef ? state : AT_END;
}
