/**
 * A page whose list is still on its way holds back what stands under it, since the list would push
 * it down when it comes. It holds it back for this long at most: an answer that is late or never
 * comes does not take the rest of the page with it.
 */
import { useEffect, useState } from "react";

export const ARRIVES_WITHIN = 3000;

/** Whether what stands under a list may be drawn: the list is `known`, or has had its time. */
export function useArrived(known: boolean): boolean {
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (known) return;
    const timer = setTimeout(() => setLate(true), ARRIVES_WITHIN);
    return () => clearTimeout(timer);
  }, [known]);
  return known || late;
}
