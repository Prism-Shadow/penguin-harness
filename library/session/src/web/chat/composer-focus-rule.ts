/**
 * When the composer may take the keyboard on its own (composer-autofocus.ts applies it): never
 * from someone using it — not while a dialog or menu is open, not from another field, frame or
 * embedded page that holds focus, not in a pane beside the one in front — and never where the
 * primary pointer is a finger, since focusing a field there opens the on-screen keyboard over
 * the page.
 */
/**
 * Who holds the keyboard when the composer comes on screen:
 * - `nobody`: the page itself, an element that is no longer drawn (the draft's text box,
 *   its page just hidden, keeps `activeElement` until the browser notices), or an entry of a menu
 *   that is fading out, such as the one that led here;
 * - `control`: a button or link, such as the sidebar row that opened this Session;
 * - `typing`: a field, a frame or embedded page, an app's page as a whole, or anything inside a
 *   dialog or menu.
 */
export type FocusHolder = "nobody" | "control" | "typing";

const OVERLAY = '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"]';
/** A page's own box has the focus when an app was given the keyboard as a whole (give-keyboard.ts). */
const PAGE = "[data-workspace-page]";
const CLOSING_MENU = '[role="menu"][data-closed]';
const TYPING_TAGS = new Set([
  "INPUT",
  "TEXTAREA",
  "SELECT",
  "IFRAME",
  "WEBVIEW",
  "EMBED",
  "OBJECT",
]);

export function focusHolder(active: Element | null, doc: Document): FocusHolder {
  if (!active || active === doc.body || active === doc.documentElement) return "nobody";
  if (!active.isConnected || active.closest("[inert]") || active.getClientRects().length === 0)
    return "nobody";
  if (active.closest(CLOSING_MENU)) return "nobody";
  if (active.closest(OVERLAY)) return "typing";
  if (TYPING_TAGS.has(active.tagName) || active.matches(PAGE)) return "typing";
  if ((active as HTMLElement).isContentEditable) return "typing";
  return "control";
}

export interface FocusMoment {
  /** The primary pointer is a finger. */
  coarsePointer: boolean;
  /** A dialog or menu is open (the UI package's Escape layers or an open kit popup). */
  layerOpen: boolean;
  /** This composer's page is the one in front (always true outside the page workspace). */
  paneFocused: boolean;
  holder: FocusHolder;
}

/** Whether the composer may take the keyboard at this moment. */
export function composerMayTakeFocus(moment: FocusMoment): boolean {
  return (
    !moment.coarsePointer && !moment.layerOpen && moment.paneFocused && moment.holder !== "typing"
  );
}
