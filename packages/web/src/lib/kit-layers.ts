const WINDOW = ["dialog-content", "sheet-content", "alert-dialog-content"]
  .map((slot) => `[data-slot="${slot}"][data-open]`)
  .map((open) => `${open}:not([data-overlays]:not([data-overlays="here"]) *)`)
  .join(", ");

/**
 * What `selector` finds in the kit's window on top (a dialog, a sheet, an alert dialog), or that
 * window itself. Never look for "the dialog" with `document.querySelector`: one that waits on a page
 * that was left (page-slot.tsx) is in the document too.
 */
function inOpenDialog(selector: string): HTMLElement | null {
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
