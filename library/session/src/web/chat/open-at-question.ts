/**
 * A link that ends in `#question` opens a conversation at the approval that waits: the transcript
 * goes to its end, then the first card comes into view. Once a visit, and only as the page opens:
 * it is over when the question is shown or answered, the reader moves, or after three seconds.
 */
import { useEffect, useRef, type RefObject } from "react";
import { PROJECT_CREATE_PARAM, PROJECT_SETTINGS_PARAM } from "@prismshadow/penguin-web/internal";
import { showQuestion } from "./approval-keys";

const QUESTION_HASH = "#question";

/** How long a visit looks for its question, from the first read of the conversation on. */
const LOOKS_MS = 3000;

/** What tells that the reader has the transcript in hand. */
const HANDS = ["wheel", "touchmove", "pointerdown", "keydown"] as const;

/** The visits that are over, by their entry in the history: also when the page is drawn anew. */
const over = new Set<string>();

/**
 * The visit that asks for it, by its key. A dialog over the page has an entry of its own with the
 * same address, and doesn't count.
 */
export function questionVisit(at: { hash: string; key: string; search: string }): string | null {
  if (at.hash !== QUESTION_HASH) return null;
  const params = new URLSearchParams(at.search);
  return params.has(PROJECT_SETTINGS_PARAM) || params.has(PROJECT_CREATE_PARAM) ? null : at.key;
}

export function useOpenAtQuestion({
  visit,
  waits,
  scrollRef,
  resting,
  toLatest,
}: {
  /** `questionVisit` of the page's address, once the conversation's first read is there. */
  visit: string | null;
  /** An approval waits in this conversation. */
  waits: boolean;
  scrollRef: RefObject<HTMLElement | null>;
  /** The transcript is not on its way to its end. */
  resting: () => boolean;
  toLatest: () => void;
}): void {
  const latest = useRef({ resting, toLatest });
  latest.current = { resting, toLatest };
  /** The visit that is on its way to its question. */
  const goes = useRef<string | null>(null);
  useEffect(() => {
    // Its question was answered under way, or the page went on to another address.
    if (goes.current !== null && (goes.current !== visit || !waits)) over.add(goes.current);
    goes.current = null;
    if (visit === null || over.has(visit)) return;
    const transcript = scrollRef.current;
    let frame = 0;
    const end = () => {
      over.add(visit);
      leave();
    };
    const timer = setTimeout(end, LOOKS_MS);
    for (const hand of HANDS) transcript?.addEventListener(hand, end, { passive: true });
    const leave = () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
      for (const hand of HANDS) transcript?.removeEventListener(hand, end);
    };
    if (waits) {
      goes.current = visit;
      latest.current.toLatest();
      frame = requestAnimationFrame(function look() {
        const el = scrollRef.current;
        if (el && latest.current.resting() && showQuestion(el)) end();
        else frame = requestAnimationFrame(look);
      });
    }
    return leave;
  }, [visit, waits, scrollRef]);
}
