/**
 * A link to what a conversation asks: `/chat/<id>#question` opens it at the approval that waits,
 * wherever the reader had left the transcript. The Task Manager's waiting rows lead here.
 *
 * The transcript goes to its end first, by the glide of the button back to the latest message: a
 * question stands in the last turn, and that one is drawn there. Then its card comes into view, the
 * first of several. A conversation whose question was answered meanwhile opens as it always does.
 */
import { useEffect, useRef, type RefObject } from "react";
import { showQuestion } from "./approval-keys";

const QUESTION_HASH = "#question";

/** How long the question may take to be drawn, once the server has said that one waits. */
const DRAWN_WITHIN_MS = 3000;

/** The visit that asks for the question, by its key; null for any other address. */
export const questionVisit = (location: { hash: string; key: string }): string | null =>
  location.hash === QUESTION_HASH ? location.key : null;

export function useOpenAtQuestion({
  visit,
  waits,
  scrollRef,
  resting,
  toLatest,
}: {
  /** `questionVisit` of the page's address: each visit is answered once. */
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
  const answered = useRef<string | null>(null);
  useEffect(() => {
    if (visit === null || !waits || answered.current === visit) return;
    latest.current.toLatest();
    const until = performance.now() + DRAWN_WITHIN_MS;
    let frame = requestAnimationFrame(function look() {
      const el = scrollRef.current;
      if ((el && latest.current.resting() && showQuestion(el)) || performance.now() > until) {
        answered.current = visit;
        return;
      }
      frame = requestAnimationFrame(look);
    });
    return () => cancelAnimationFrame(frame);
  }, [visit, waits, scrollRef]);
}
