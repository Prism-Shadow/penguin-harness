/** Brings what an address asks of a part into sight, unless the reader is there already. */
import { useEffect, useRef } from "react";
import type { RefObject } from "react";
import { NavigationType, useLocation, useNavigationType } from "react-router";
import { untilMoved } from "../../lib/map/in-sight";

/**
 * `asked` says whether the address names something in the part. Gives back a ref for the address
 * the part goes to itself: the page stays where it is then.
 */
export function useArrival(
  root: RefObject<HTMLElement | null>,
  asked: boolean,
  /** Finds the exact place in the part; the part itself without one. */
  target = "",
): RefObject<string | null> {
  const location = useLocation();
  const arrival = useNavigationType();
  const own = useRef<string | null>(null);
  const start = useRef<string | null>(location.key);
  useEffect(() => {
    const here = own.current === location.pathname + location.search;
    const arrived = start.current === location.key;
    if (!arrived) start.current = null;
    const restored = arrival === NavigationType.Pop && !arrived;
    own.current = null;
    if (!asked || here || restored || location.state?.still) return;
    // Smooth is the site's way within a page; on arrival there is nothing to come from.
    const show = (behavior: ScrollBehavior) =>
      ((target && root.current!.querySelector(target)) || root.current!).scrollIntoView({
        block: "start",
        behavior,
      });
    show(arrived ? "instant" : "auto");
    // The parts above it may still be loading: it is kept in sight until the reader moves the page.
    let size = document.body.clientHeight;
    return untilMoved(document.body, () => {
      if (document.body.clientHeight === size) return;
      size = document.body.clientHeight;
      show("instant");
    });
  }, [root, asked, target, location, arrival]);
  return own;
}
