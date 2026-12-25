/**
 * Room at the end of a page for the toasts that stay (an error, one with an action): they lie over
 * the window's lower right corner, and a Save at the end of a page could not be scrolled out from
 * under them. While one stands, every page scroller it lies on can be scrolled that much further.
 *
 * Nothing that is in sight moves: the room is added past the end, and taken back only where the
 * reader isn't in it, at the latest when they scroll up again.
 */

/** What scrolls a page: the kit's page frame, a page's own scroller, a page of a large dialog. */
const SCROLLERS = '.pk-page-frame, [data-pane-scroller], [data-slot="paged-dialog-pane"]';
const STAYS =
  '[data-slot="toast"]:is([data-type="error"], :has([data-slot="toast-action"])):not([data-ending-style])';
/** Between the end of the page and the toasts, px. */
const GAP = 16;

interface Room {
  room: number;
  /** The scroller's own padding, computed and as it stood inline. */
  own: number;
  inline: string;
  leave: () => void;
}

/** Follows the toasts in one viewport. Returns how to end it, which takes every room back. */
export function keepToastRoom(viewport: HTMLElement): () => void {
  const given = new Map<HTMLElement, Room>();

  const takeBack = (scroller: HTMLElement, { room, inline, leave }: Room, now = false) => {
    const past = scroller.scrollTop + scroller.clientHeight - (scroller.scrollHeight - room);
    if (!now && past > 0 && scroller.isConnected) return;
    scroller.style.paddingBottom = inline;
    leave();
    given.delete(scroller);
  };

  /** The top edge of the toasts that stay and their left one; null without any. Read off the layout,
   * where a toast that still slides in already has its place. */
  const covered = () => {
    const staying = [...viewport.querySelectorAll<HTMLElement>(STAYS)];
    if (staying.length === 0) return null;
    const box = viewport.getBoundingClientRect();
    return { top: box.bottom - Math.max(...staying.map((toast) => toast.offsetHeight)), box };
  };

  let frame = 0;
  const look = () => {
    frame = 0;
    const toasts = covered();
    const needed = new Map<HTMLElement, number>();
    if (toasts !== null)
      for (const scroller of document.querySelectorAll<HTMLElement>(SCROLLERS)) {
        if (scroller.closest("[inert]") !== null) continue;
        const { left, right, bottom, height } = scroller.getBoundingClientRect();
        if (height === 0 || right <= toasts.box.left || left >= toasts.box.right) continue;
        const room = given.get(scroller)?.room ?? 0;
        // A page that fits needs it only when its end lies under them, and never one that fills the
        // height it is given: that one would shrink.
        const page = scroller.firstElementChild?.getBoundingClientRect();
        const fits = scroller.scrollHeight - room <= scroller.clientHeight;
        if (fits && (page === undefined || page.bottom <= toasts.top || page.height >= height))
          continue;
        const under = Math.ceil(bottom - toasts.top + GAP);
        if (under > GAP) needed.set(scroller, under);
      }
    for (const [scroller, was] of [...given]) if (!needed.has(scroller)) takeBack(scroller, was);
    for (const [scroller, room] of needed) {
      const was = given.get(scroller);
      if (was !== undefined) {
        // It only grows while it stands, so a toast that gets shorter moves nothing.
        if (room > was.room) {
          was.room = room;
          scroller.style.paddingBottom = `${was.own + room}px`;
        }
        continue;
      }
      const own = Number.parseFloat(getComputedStyle(scroller).paddingBottom) || 0;
      const scrolled = () => {
        const here = given.get(scroller);
        if (here !== undefined && covered() === null) takeBack(scroller, here);
      };
      scroller.addEventListener("scroll", scrolled, { passive: true });
      given.set(scroller, {
        room,
        own,
        inline: scroller.style.paddingBottom,
        leave: () => scroller.removeEventListener("scroll", scrolled),
      });
      scroller.style.paddingBottom = `${own + room}px`;
    }
  };
  const update = () => {
    if (frame === 0) frame = requestAnimationFrame(look);
  };

  // Another page may have come under the toasts since: it is looked at once it is scrolled.
  const scrolledAny = ({ target }: Event) => {
    if (!(target instanceof HTMLElement) || given.has(target) || !target.matches(SCROLLERS)) return;
    if (covered() !== null) update();
  };
  // A toast comes, goes, or turns from progress into an error.
  const changed = new MutationObserver(update);
  changed.observe(viewport, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ["data-type", "data-ending-style"],
  });
  window.addEventListener("resize", update);
  window.addEventListener("scroll", scrolledAny, { capture: true, passive: true });
  update();
  return () => {
    cancelAnimationFrame(frame);
    changed.disconnect();
    window.removeEventListener("resize", update);
    window.removeEventListener("scroll", scrolledAny, { capture: true });
    for (const [scroller, room] of [...given]) takeBack(scroller, room, true);
  };
}
