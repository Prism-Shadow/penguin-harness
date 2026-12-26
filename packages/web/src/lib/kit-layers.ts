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

/** Resolves when no menu is open: at once, as a rule. One that only fades out is not open. */
export async function menusClosed(): Promise<void> {
  if (!kitMenuOpen()) return;
  await new Promise<void>((done) => {
    const stop = watchKitLayers(() => {
      if (kitMenuOpen()) return;
      stop();
      done();
    });
  });
}

/** The same without popovers: what an open one holds is worked in like the page beside it. */
export function kitLayerOverPage(): boolean {
  return document.querySelector(OVER_THE_PAGE) !== null;
}

const WINDOW = ["dialog-content", "sheet-content", "alert-dialog-content"]
  .map((slot) => `[data-slot="${slot}"][data-open]${HERE}`)
  .join(", ");

/**
 * What `selector` finds in the window on top (a dialog, a sheet, an alert dialog), or that window
 * itself. Never look for "the dialog" with `document.querySelector`: one that waits on a page that
 * was left is in the document too.
 */
export function inOpenDialog(selector: string): HTMLElement | null {
  const windows = [...document.querySelectorAll<HTMLElement>(WINDOW)].reverse();
  for (const window of windows) {
    const found = window.matches(selector) ? window : window.querySelector<HTMLElement>(selector);
    if (found !== null) return found;
  }
  return null;
}

/** Puts the caret in the open dialog's first field marked wrong, once this render has marked it. */
export function focusFirstInvalid(): void {
  requestAnimationFrame(() => inOpenDialog('[aria-invalid="true"]')?.focus());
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
