// @vitest-environment jsdom
/**
 * Words from elsewhere put into a box someone types in (lib/replace-text.ts): the caret and the
 * selection stay with their words, and nothing is typed for the person, so no step of the undo
 * history can take the words out or put them in twice.
 */
import { expect, it, vi } from "vitest";
import { joinText } from "../src/lib/account-sync/join-text";
import { replaceText } from "../src/lib/replace-text";

/**
 * A box with the undo history of a browser, which jsdom has not: the steps from before a script
 * sets the text stay. Undone they change nothing, and done again they type (Chromium 2026-12).
 */
function historyBox() {
  const box = document.createElement("textarea");
  document.body.append(box);
  const done: Array<{ before: string; after: string }> = [];
  const undone: typeof done = [];
  const say = (type: "beforeinput" | "input", inputType: string) =>
    box.dispatchEvent(
      new InputEvent(type, { inputType, cancelable: type === "beforeinput", bubbles: true }),
    );
  const change = (after: string) => {
    if (!say("beforeinput", "insertText")) return;
    done.push({ before: box.value, after });
    undone.length = 0;
    box.value = after;
    say("input", "insertText");
  };
  const undo = () => {
    if (done.length === 0 || !say("beforeinput", "historyUndo")) return;
    const step = done.pop()!;
    undone.push(step);
    if (box.value === step.after) box.value = step.before;
    say("input", "historyUndo");
  };
  const redo = () => {
    if (undone.length === 0 || !say("beforeinput", "historyRedo")) return;
    const step = undone.pop()!;
    done.push(step);
    box.value = box.value === step.before ? step.after : box.value + step.after;
    say("input", "historyRedo");
  };
  const come = (next: string) => replaceText(box, next, (at) => at);
  const times = (n: number, f: () => void) => Array.from({ length: n }).forEach(f);
  return { box, change, undo, redo, come, times };
}

it("ends undo where words came in, however often it is pressed, and redo at the last own word", () => {
  const { box, change, undo, redo, come, times } = historyBox();
  change("mine");
  come("mine phone");
  change("mine phone yes");
  times(5, undo);
  expect(box.value).toBe("mine phone");
  times(5, redo);
  expect(box.value).toBe("mine phone yes");
  come("mine phone yes more");
  times(3, undo);
  times(3, redo);
  expect(box.value).toBe("mine phone yes more");
});

it("does not do again what was undone before the words came", () => {
  const { box, change, undo, redo, come } = historyBox();
  change("mine");
  undo();
  come("phone");
  redo();
  expect(box.value).toBe("phone");
});

it("goes back through words typed and deleted since", () => {
  const { box, change, undo, redo, come, times } = historyBox();
  change("mine");
  come("phone");
  change("phone one");
  change("phone");
  change("phone two");
  times(2, undo);
  expect(box.value).toBe("phone one");
  times(4, undo);
  expect(box.value).toBe("phone");
  times(6, redo);
  expect(box.value).toBe("phone two");
  times(2, undo);
  expect(box.value).toBe("phone one");
});

it("keeps the selection at its words and types nothing", () => {
  const box = document.createElement("textarea");
  document.body.append(box);
  box.value = "one two three";
  box.setSelectionRange(4, 7, "backward");
  const typed = vi.fn();
  box.addEventListener("input", typed);
  document.execCommand = vi.fn(() => true);
  const { text, place } = joinText("one two three", "zero one two three", box.value);
  replaceText(box, text, place);
  expect(box.value).toBe("zero one two three");
  expect(box.value.slice(box.selectionStart, box.selectionEnd)).toBe("two");
  expect(box.selectionDirection).toBe("backward");
  expect(typed).not.toHaveBeenCalled();
  expect(document.execCommand).not.toHaveBeenCalled();
});
