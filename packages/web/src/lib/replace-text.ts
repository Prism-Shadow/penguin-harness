/**
 * Changes the text of a box while someone may be typing in it, to words from elsewhere: the caret
 * and the selection stay at the words they were at. The box's undo history starts anew, for its
 * steps are places in a text that is no longer there.
 */
export function replaceText(
  el: HTMLTextAreaElement,
  next: string,
  place: (at: number) => number,
): void {
  const now = el.value;
  const [from, to] = [place(el.selectionStart), place(el.selectionEnd)];
  const direction = el.selectionDirection;
  const { scrollTop, scrollHeight } = el;
  let start = 0;
  while (start < now.length && now[start] === next[start]) start += 1;
  const isAbove = start < el.selectionStart;
  // Set by a script, the text begins a history of its own.
  el.value = next;
  el.setSelectionRange(from, to, direction);
  // The lines in view stay where they are when others come in above them.
  if (isAbove) el.scrollTop = scrollTop + el.scrollHeight - scrollHeight;
}
