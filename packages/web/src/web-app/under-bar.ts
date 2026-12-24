/**
 * Marks what is scrolled under the top bar (`data-under-bar`). With the sidebar hidden no card's
 * edge says where the page ends there, and window-chrome.css draws a hairline over a marked scroller.
 *
 * A scroller is known by where it stands, not by its name: a page, a panel or an app has its own.
 * The mark is on the scroller itself, so it goes with a page that is left or a tab that is closed.
 */
import { useEffect } from "react";

const MARK = "data-under-bar";
/** How far a scroller may start from the bar's lower edge and still be cut by it, in px. */
const NEAR = 2;

function atBar(scroller: HTMLElement): boolean {
  const bar = document.querySelector('[data-slot="window-nav"]');
  if (bar === null || scroller.closest("[data-page-viewport]") === null) return false;
  const edge = bar.getBoundingClientRect().bottom;
  return Math.abs(scroller.getBoundingClientRect().top - edge) < NEAR;
}

/** Scrollers that stand elsewhere, until they rest: each is measured once as it starts to scroll. */
const elsewhere = new WeakSet<HTMLElement>();

function mark({ target }: Event): void {
  if (!(target instanceof HTMLElement)) return;
  const scrolled = target.scrollTop > 0;
  if (scrolled === target.hasAttribute(MARK)) return;
  if (!scrolled) target.removeAttribute(MARK);
  else if (elsewhere.has(target)) return;
  else if (atBar(target)) target.setAttribute(MARK, "");
  else elsewhere.add(target);
}

function rest({ target }: Event): void {
  if (target instanceof HTMLElement) elsewhere.delete(target);
}

export function useUnderBar(): void {
  useEffect(() => {
    // A scroll does not bubble, so it is caught on its way down.
    const way = { capture: true, passive: true };
    document.addEventListener("scroll", mark, way);
    document.addEventListener("scrollend", rest, way);
    return () => {
      document.removeEventListener("scroll", mark, way);
      document.removeEventListener("scrollend", rest, way);
    };
  }, []);
}
