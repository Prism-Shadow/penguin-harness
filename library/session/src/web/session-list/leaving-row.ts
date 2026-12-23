import { mouseInHand } from "@prismshadow/penguin-kit";

/** A row of the list, as the keyboard reaches it: a conversation, a draft, a folder's head. */
const ROW = '[data-sidebar="menu-button"]';

/**
 * Where the focus goes when a row leaves the list by its own menu (archived, deleted): taken with
 * the row it would be on the page itself, and the next press of a key would do nothing. Asked for
 * while `leaving` (the row, or a whole folder) still stands; the answer, called once it is on its
 * way out, puts the focus on the row after it, else the one before, unless it is somewhere else by
 * then (the message box). With the row gone, a dialog leaves the focus on what the rows stand in.
 * With the mouse in hand it stays there: a Space typed next would open that other row.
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
