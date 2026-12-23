// @vitest-environment jsdom
/**
 * Words from elsewhere put into a box someone types in (lib/replace-text.ts): the caret and the
 * selection stay with their words, and nothing is typed for the person, so no step of the undo
 * history can take the words out or put them in twice. What the browser's own undo does then is
 * looked at in a browser.
 */
import { expect, it, vi } from "vitest";
import { joinText } from "../src/lib/account-sync/join-text";
import { replaceText } from "../src/lib/replace-text";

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
