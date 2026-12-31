import { mouseInHand } from "@prismshadow/penguin-kit";

/** A row of the list, as the keyboard reaches it: a conversation, a draft, a folder's head. */
const ROW = '[data-sidebar="menu-button"]';

/**
 * Where the focus goes when a row leaves the list by its own menu, or the next key would do
 * nothing: to the row after it, else the one before, unless it is elsewhere by then. Asked for
 * while `leaving` (the row, or a whole folder) still stands, and called once it is on its way out.
 * With the mouse in hand it goes to no row: a Space typed next would open it.
 */
export function afterLeaving(leaving: Element | null | undefined): () => void {
  const list = leaving?.closest('[data-sidebar="content"]');
  if (!leaving || !list) return () => undefined;
  const rows = [...list.querySelectorAll<HTMLElement>(ROW)].filter((row) => !leaving.contains(row));
  const isAfter = (row: Element) =>
    (leaving.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  const next = rows.find(isAfter) ?? rows.at(-1);
  return () => {
    const at = document.activeElement;
    if (!next || mouseInHand()) return;
    if (at === null || leaving.contains(at) || at.contains(next)) next.focus();
  };
}

/** The row of a conversation (`session`) or of a parked draft (`draft`) in the sidebar. */
export function rowElement(kind: "session" | "draft", id: string): Element | null {
  return document.querySelector(
    `[data-sidebar="menu-button"][data-${kind}-id="${CSS.escape(id)}"]`,
  );
}
