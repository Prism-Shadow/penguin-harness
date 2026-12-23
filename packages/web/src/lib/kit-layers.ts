/**
 * Whether one of the component kit's layers is open: a dialog, an alert dialog, a sheet, a
 * popover, a menu or a listbox (Base UI marks an open popup `data-open`). A Select's and a
 * Combobox's popup is matched by its slot: the listbox is the list inside it, and the popup itself
 * has no role of its own. No global shortcut runs behind one, as none runs behind the UI package's
 * Escape layers (main.tsx joins the two). Tooltips are not layers: they take no keys.
 */
const DIALOG = '[data-slot][data-open][role="dialog"]';
const MENU = '[data-slot][data-open][role="menu"]';
const OTHERS = [
  '[data-slot][data-open][role="alertdialog"]',
  MENU,
  '[data-slot][data-open][role="listbox"]',
  '[data-slot="select-content"][data-open]',
  '[data-slot="combobox-content"][data-open]',
];
const OPEN_KIT_LAYER = [DIALOG, ...OTHERS].join(", ");
const OVER_THE_PAGE = [`${DIALOG}:not([data-slot="popover-content"])`, ...OTHERS].join(", ");

export function kitLayerOpen(
  doc: Pick<Document, "querySelector"> | undefined = globalThis.document,
): boolean {
  return doc !== undefined && doc.querySelector(OPEN_KIT_LAYER) !== null;
}

/** Whether a menu is open. */
export function kitMenuOpen(): boolean {
  return document.querySelector(MENU) !== null;
}

/** The same without popovers: what an open one holds is worked in like the page beside it. */
export function kitLayerOverPage(): boolean {
  return document.querySelector(OVER_THE_PAGE) !== null;
}
