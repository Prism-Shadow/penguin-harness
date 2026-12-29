/**
 * A long list of cards arrives a few at a time, one step a frame, from the top down, so that no
 * frame of a page opening is spent on cards far below. Once whole it stays whole, but with `again`,
 * for a list whose every answer is a new one (search results).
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
