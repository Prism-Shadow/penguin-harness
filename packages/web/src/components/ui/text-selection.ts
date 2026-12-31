/**
 * What the menus that act on selected text share: whether a press is on the selection, and putting
 * the selection back after a menu acted on it (the Files panel preview's and the conversation's).
 *
 * Both menus hand the selection to the composer, and the composer focuses its textarea to take
 * it; focusing a text field drops whatever the document had selected. Contributing a quote to
 * the conversation is not an edit to what was quoted, and losing the highlight would cost the
 * reader their place, so the highlight is restored by hand afterwards.
 */

/** How far a line's highlight reaches past its text's own box: half the leading of loose text. */
const LEADING_PX = 5;

/**
 * Whether a point is on `range`, as a browser asks it before a right-click: the caret that a press
 * there would set lies inside, so a gap between two lines and the room after a short one count.
 * Beside, above or below it a right-click is about what is under the pointer.
 */
export function onSelection(range: Range, x: number, y: number): boolean {
  const { top, bottom } = range.getBoundingClientRect();
  if (y < top - LEADING_PX || y > bottom + LEADING_PX) return false;
  if (document.caretPositionFromPoint) {
    const caret = document.caretPositionFromPoint(x, y);
    return caret !== null && range.isPointInRange(caret.offsetNode, caret.offset);
  }
  // The older name for the same, for a browser that has it alone.
  const caret = document.caretRangeFromPoint(x, y);
  return caret !== null && range.isPointInRange(caret.startContainer, caret.startOffset);
}

/**
 * Puts `range` back as the document's one selection, a frame after the caller hands text to
 * the composer: the composer focuses its textarea inside a requestAnimationFrame of its own,
 * scheduled first, and that focus is what clears the selection this restores.
 *
 * A range whose ends have since left the document is dropped rather than re-applied — the
 * content it was read from is no longer on screen, and re-selecting detached nodes would
 * either throw or select nothing.
 */
export function restoreSelection(range: Range): void {
  requestAnimationFrame(() => {
    if (!range.startContainer.isConnected || !range.endContainer.isConnected) return;
    const selection = window.getSelection();
    if (selection === null) return;
    selection.removeAllRanges();
    selection.addRange(range);
  });
}
