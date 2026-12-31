/**
 * When a press answers a question: once its buttons have stood in sight, in one place, for
 * STOOD_MS. A question can come up right under the pointer (the next one as the one before it is
 * answered, a card that moves as something above it closes), and the second of two quick presses
 * was not meant for it.
 */
import { useCallback, useEffect, useRef } from "react";
import type { RefObject } from "react";

export const STOOD_MS = 700;
const LOOK_MS = 100;
/** How far the buttons may shift and still stand. */
const MOVED_PX = 8;
/** For so long after a press that came too early no move counts: buttons that never rest can be pressed again. */
const PATIENCE_MS = 2_000;

/** The returned function is called for every press on the buttons in `row`, and says whether it is an answer. */
export function useStood(row: RefObject<HTMLElement | null>): () => boolean {
  const since = useRef(0);
  const place = useRef(NaN);
  const pressedAt = useRef(-Infinity);
  const look = useCallback(() => {
    const el = row.current;
    if (el === null) return;
    const { left, top, width, height } = el.getBoundingClientRect();
    const isInSight =
      !document.hidden &&
      el.contains(document.elementFromPoint(left + width / 2, top + height / 2));
    const now = performance.now();
    const at = isInSight ? left + top : NaN;
    // Out of sight is no place (NaN), and the comparison with it fails.
    if (Math.abs(at - place.current) <= MOVED_PX) return;
    if (now - pressedAt.current < PATIENCE_MS) return;
    since.current = now;
    place.current = at;
  }, [row]);
  useEffect(() => {
    // A document without a layout (a test's) can't say where anything stands.
    if (!("elementFromPoint" in document)) return;
    look();
    const timer = setInterval(look, LOOK_MS);
    return () => clearInterval(timer);
  }, [look]);
  return useCallback(() => {
    if (!("elementFromPoint" in document)) return true;
    look();
    const now = performance.now();
    if (now - since.current >= STOOD_MS) return true;
    since.current = pressedAt.current = now;
    row.current?.scrollIntoView({ block: "nearest" });
    return false;
  }, [look, row]);
}
