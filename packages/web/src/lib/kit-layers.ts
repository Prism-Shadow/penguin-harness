/**
 * Whether one of the component kit's layers is open: a dialog, an alert dialog, a sheet, a
 * popover, a menu or a listbox (Base UI marks an open popup `data-open`). A Select's and a
 * Combobox's popup is matched by its slot: the listbox is the list inside it, and the popup itself
 * has no role of its own. No global shortcut runs behind one, as none runs behind the UI package's
 * Escape layers (main.tsx joins the two). Tooltips are not layers: they take no keys.
 */
const OPEN_KIT_LAYER = [
  '[data-slot][data-open][role="dialog"]',
  '[data-slot][data-open][role="alertdialog"]',
  '[data-slot][data-open][role="menu"]',
  '[data-slot][data-open][role="listbox"]',
  '[data-slot="select-content"][data-open]',
  '[data-slot="combobox-content"][data-open]',
].join(", ");

export function kitLayerOpen(
  doc: Pick<Document, "querySelector"> | undefined = globalThis.document,
): boolean {
  return doc !== undefined && doc.querySelector(OPEN_KIT_LAYER) !== null;
}

/**
 * Calls `watcher` whenever one of them may have opened or closed; returns how to stop. A popup hangs
 * in the body while it is open, and one that stays there closed loses its mark.
 */
export function watchKitLayers(watcher: () => void): () => void {
  const popups = new MutationObserver(watcher);
  popups.observe(document.body, { childList: true });
  const marks = new MutationObserver(watcher);
  marks.observe(document.body, { subtree: true, attributeFilter: ["data-open"] });
  return () => {
    popups.disconnect();
    marks.disconnect();
  };
}
