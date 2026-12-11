/**
 * Whether one of the component kit's layers is open: a dialog, an alert dialog, a sheet, a
 * popover, a menu or a listbox (Base UI marks an open popup `data-open`). No global shortcut runs
 * behind one, as none runs behind the UI package's Escape layers (main.tsx joins the two). Tooltips
 * are not layers: they take no keys.
 */
const OPEN_KIT_LAYER = [
  '[data-slot][data-open][role="dialog"]',
  '[data-slot][data-open][role="alertdialog"]',
  '[data-slot][data-open][role="menu"]',
  '[data-slot][data-open][role="listbox"]',
].join(", ");

export function kitLayerOpen(
  doc: Pick<Document, "querySelector"> | undefined = globalThis.document,
): boolean {
  return doc !== undefined && doc.querySelector(OPEN_KIT_LAYER) !== null;
}
