/**
 * Gives the keyboard to a page that could not have it yet: it is drawn only after a reload, its
 * panel is laid out only after the shell is back, or the command palette is still fading. The
 * page's box takes the focus itself, as a frame does, so the message box beside it leaves it there
 * (composer-focus-rule.ts). A page may draw its content anew, so it is looked after for a while.
 */
import { afterPalette, slotDomId } from "@prismshadow/penguin-web/internal";

/** How long the page is waited for, and its keyboard looked after (ms). */
const WAIT_MS = 2000;

/** Whether the element, or something in it, has the focus now. */
const has = (element: Element) => element.contains(document.activeElement);

/**
 * Focuses `before` when it is in the page `id`, else the page's box, as soon as the page takes it,
 * and again when what had it is gone. Off once the person presses anything, a dialog is open or
 * something else has taken the focus. Returns the way to call it off.
 */
export function giveKeyboard(id: string, before: Element | null = null): () => void {
  const until = performance.now() + WAIT_MS;
  let frame = 0;
  let over = false;
  let given = false;
  const stop = () => {
    over = true;
    cancelAnimationFrame(frame);
    window.removeEventListener("pointerdown", stop, true);
    window.removeEventListener("keydown", pressed, true);
  };
  /** A key held down is still the press that led here. */
  const pressed = (event: KeyboardEvent) => {
    if (!event.repeat) stop();
  };
  const attempt = () => {
    if (over) return;
    const page = document.getElementById(slotDomId(id));
    const dialog = document.activeElement?.closest('[role="dialog"], [role="alertdialog"]');
    if (dialog || performance.now() > until) return stop();
    const mine = page !== null && has(page);
    const nobodys = document.activeElement === null || document.activeElement === document.body;
    if (given && !mine && !nobodys) return stop();
    if (page && !page.inert && !mine) {
      if (before instanceof HTMLElement && page.contains(before))
        before.focus({ preventScroll: true });
      if (!has(page)) {
        page.tabIndex = -1;
        page.addEventListener("blur", () => page.removeAttribute("tabindex"), { once: true });
        page.focus({ preventScroll: true });
      }
    }
    given ||= page !== null && has(page);
    frame = requestAnimationFrame(attempt);
  };
  window.addEventListener("pointerdown", stop, true);
  window.addEventListener("keydown", pressed, true);
  const cancelWait = afterPalette(attempt);
  return () => {
    cancelWait();
    stop();
  };
}
