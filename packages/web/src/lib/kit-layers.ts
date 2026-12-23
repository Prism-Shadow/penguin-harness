/**
 * Whether one of the component kit's layers is open: a dialog, an alert dialog, a sheet, a
 * popover, a menu or a listbox (Base UI marks an open popup `data-open`). A Select's and a
 * Combobox's popup is matched by its slot: the listbox is the list inside it, and the popup itself
 * has no role of its own. No global shortcut runs behind one, as none runs behind the UI package's
 * Escape layers (shortcuts/open-layers.ts joins the two). Tooltips are not layers: they take no keys.
 * Neither is what a page that was left keeps open for its return (page-overlays.ts).
 */
const OF_A_PAGE = "data-overlays";
const HERE = `:not([${OF_A_PAGE}="left"] *, [${OF_A_PAGE}="away"] *)`;
const DIALOG = `[data-slot][data-open][role="dialog"]${HERE}`;
const MENU = `[data-slot][data-open][role="menu"]${HERE}`;
const OTHERS = [
  `[data-slot][data-open][role="alertdialog"]${HERE}`,
  MENU,
  `[data-slot][data-open][role="listbox"]${HERE}`,
  `[data-slot="select-content"][data-open]${HERE}`,
  `[data-slot="combobox-content"][data-open]${HERE}`,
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

/**
 * Calls `watcher` whenever one of them may have opened or closed; returns how to stop. A popup hangs
 * in the body, or in its page's layer there, while it is open, and one that stays there closed loses
 * its mark.
 */
export function watchKitLayers(watcher: () => void): () => void {
  const popups = new MutationObserver(() => {
    watch();
    watcher();
  });
  const watch = () => {
    popups.observe(document.body, { childList: true });
    for (const layer of document.querySelectorAll(`body > [${OF_A_PAGE}]`))
      popups.observe(layer, { childList: true });
  };
  watch();
  const marks = new MutationObserver(watcher);
  marks.observe(document.body, { subtree: true, attributeFilter: ["data-open", OF_A_PAGE] });
  return () => {
    popups.disconnect();
    marks.disconnect();
  };
}
