/**
 * Changes the text of a box while someone may be typing in it, to words from elsewhere: the caret
 * and the selection stay at the words they were at. The box's undo history starts anew, for its
 * steps are places in a text that is no longer there.
 */

/**
 * Where a box stands in what was typed since the last words from elsewhere. A browser keeps the
 * steps from before them: undone, they change nothing, and done again they type their words a
 * second time. So undo ends at the text that came in, and redo at the last step undone since.
 */
interface OwnSteps {
  /** The text that came in. */
  base: string;
  /** How often the box had come back to `base` by the state shown now, by typing or deleting. */
  returns: number;
  /** The steps undone, which can be done again. */
  undone: number;
}

const ownSteps = new WeakMap<HTMLTextAreaElement, OwnSteps>();

function beginHistory(el: HTMLTextAreaElement, base: string): void {
  const known = ownSteps.get(el);
  if (known !== undefined) {
    Object.assign(known, { base, returns: 0, undone: 0 });
    return;
  }
  const steps: OwnSteps = { base, returns: 0, undone: 0 };
  ownSteps.set(el, steps);
  let leavesBase = false;
  el.addEventListener("beforeinput", (event) => {
    const { inputType } = event;
    if (inputType === "historyUndo") {
      leavesBase = el.value === steps.base;
      if (leavesBase && steps.returns === 0) event.preventDefault();
    } else if (inputType === "historyRedo" && steps.undone === 0) event.preventDefault();
  });
  el.addEventListener("input", (event) => {
    const inputType = event instanceof InputEvent ? event.inputType : "";
    if (inputType === "historyUndo") {
      steps.undone += 1;
      if (leavesBase) steps.returns -= 1;
      return;
    }
    steps.undone = inputType === "historyRedo" ? steps.undone - 1 : 0;
    if (el.value === steps.base) steps.returns += 1;
  });
}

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
  el.value = next;
  beginHistory(el, next);
  el.setSelectionRange(from, to, direction);
  // The lines in view stay where they are when others come in above them.
  if (isAbove) el.scrollTop = scrollTop + el.scrollHeight - scrollHeight;
}
