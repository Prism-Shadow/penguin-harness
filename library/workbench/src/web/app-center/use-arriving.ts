/**
 * A long list of cards arrives a row or so at a time, from the top down, one step a frame, so that
 * no frame of a page opening is spent on cards far below the ones first seen. The first cards are
 * there at once, and what arrives only ever adds below them, so nothing on screen moves.
 *
 * A list that has arrived stays whole however it changes, since its cards glide to their places;
 * `again` is for one whose every answer is a new list (search results), where cards added later
 * arrive in steps too.
 */
import { useEffect, useState } from "react";

export function useArriving(
  total: number,
  { first, step, again = false }: { first: number; step: number; again?: boolean },
): number {
  const [arrived, setArrived] = useState(first);
  if (again && arrived > Math.max(first, total)) setArrived(Math.max(first, total));
  const whole = arrived >= total;
  useEffect(() => {
    if (whole) {
      if (!again) setArrived(Infinity);
      return;
    }
    const frame = requestAnimationFrame(() => setArrived(arrived + step));
    return () => cancelAnimationFrame(frame);
  }, [whole, again, arrived, step]);
  return Math.min(arrived, total);
}
