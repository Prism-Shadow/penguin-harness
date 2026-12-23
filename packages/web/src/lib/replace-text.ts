/**
 * Changes the text of a box while someone may be typing in it: the caret and the selection stay
 * at the words they were at, and the change is one step of the box's own undo history, apart from
 * what was typed before and after it.
 */

/** How much of both texts is the same at the start, and behind that at the end. */
function sameEnds(a: string, b: string): [start: number, end: number] {
  const most = Math.min(a.length, b.length);
  let start = 0;
  while (start < most && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < most - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return [start, end];
}

/**
 * Makes `el` read `next`, whose places are the old ones moved by `place`. False when the browser
 * did not do it (the box has no focus, so it has no undo step to add to either): the caller then
 * sets the text its own way, and calls `restore` once it stands in the box.
 */
export function replaceText(
  el: HTMLTextAreaElement,
  next: string,
  place: (at: number) => number,
): { done: boolean; restore: () => void } {
  const now = el.value;
  const [from, to] = [place(el.selectionStart), place(el.selectionEnd)];
  const direction = el.selectionDirection;
  const { scrollTop, scrollHeight } = el;
  const [start, end] = sameEnds(now, next);
  const isAbove = start < el.selectionStart;
  const restore = () => {
    el.setSelectionRange(from, to, direction);
    // The lines in view stay where they are when others come in above them.
    if (isAbove) el.scrollTop = scrollTop + el.scrollHeight - scrollHeight;
  };
  if (document.activeElement !== el) return { done: false, restore };
  const put = next.slice(start, next.length - end);
  // A selection that moves ends the step typing is in, on both sides of the change.
  el.setSelectionRange(0, 0);
  el.setSelectionRange(start, now.length - end);
  // Deprecated, and still the only way to edit onto the browser's own undo history.
  if (put === "") document.execCommand?.("delete");
  else document.execCommand?.("insertText", false, put);
  const done = el.value === next;
  if (done) {
    el.setSelectionRange(0, 0);
    restore();
  }
  return { done, restore };
}
