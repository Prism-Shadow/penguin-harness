/** Lands on the address's anchor once a page that loads on demand is in the DOM. */
import { useLayoutEffect } from "react";
import { useLocation } from "react-router";
import { landOnHash } from "./hash-arrival";

/**
 * The navigation whose anchor a page last landed on. Module state, like useRouteScroll's, so
 * the remount a language switch causes does not jump again.
 */
let landedFor = "";

/**
 * Land on the address's anchor (a shared `#fn-3`, `/#cases` or `/download#cli` link) once its
 * target is in the DOM, as the browser would have at load had the page been there
 * (lib/hash-arrival.ts): the target is marked, and scrolled clear of the sticky header once the
 * page has finished rising. The layout's own route scroll runs when the route commits, which for
 * a page or a body still on its way is before the target exists. Jumps made inside the page are
 * the browser's own.
 */
export function useHashLanding(ready = true) {
  const { key } = useLocation();
  useLayoutEffect(() => {
    if (!ready || key === landedFor) return;
    let live = true;
    void landOnHash(window, () => live).then(() => {
      if (live) landedFor = key;
    });
    return () => {
      live = false;
    };
  }, [ready, key]);
}
