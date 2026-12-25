/**
 * Gives the keyboard to a page of the page area that could not have it yet: it is drawn only after a
 * reload, its panel is laid out only after the shell is back, or the command palette that led here
 * is still fading with the caret in its field. The page's box takes the focus itself, as a frame
 * does, so that the message box beside it leaves it there (composer-focus-rule.ts).
 *
 * A page may draw its content anew for the panel, and the field that had the caret is gone with it:
 * the keyboard is looked after for as long as that takes, and the page has it again.
 */
import { afterPalette, slotDomId } from "@prismshadow/penguin-web/internal";

/** How long the page is waited for, and its keyboard looked after (ms). */
const WAIT_MS = 2000;

/** Whether the element, or something in it, has the focus now. */
const has = (element: Element) => element.contains(document.activeElement);

/**
 * Focuses `before` when it is an element of the page `id`, else the page's box, as soon as the page
 * takes it, and the box again when what had it is gone. Off as soon as the person presses anything,
 * where a dialog is open, and once something else has taken it from the page. Returns the way to
 * call it off.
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
