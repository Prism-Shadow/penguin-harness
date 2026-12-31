// @vitest-environment jsdom
/**
 * An app has the keyboard as its full screen begins and ends (give-keyboard.ts): it goes to what held
 * it before, else to the page, as soon as that takes it, and not once the person pressed something.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { focusHolder } from "@prismshadow/penguin-library-session/web/chat/composer-focus-rule";
import { giveKeyboard } from "@prismshadow/penguin-library-workspace/web/page-workspace/give-keyboard";
import { closePalette, paletteGone } from "../src/lib/palette/palette-store";

vi.mock("@prismshadow/penguin-web/internal", async () => ({
  ...(await import("../src/lib/palette/palette-store")),
  slotDomId: (id: string) => `slot-${id}`,
}));

const page = () => document.getElementById("slot-app:a/b")!;
const box = () => document.querySelector("textarea")!;
const field = () => page().querySelector("input")!;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  document.body.innerHTML =
    '<div id="slot-app:a/b" data-workspace-page="app:a/b"><input></div><textarea></textarea>';
  box().focus();
});

afterEach(() => {
  closePalette();
  paletteGone();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it("goes to what held it before, else to the page, where the message box leaves it", () => {
  giveKeyboard("app:a/b", field());
  expect(document.activeElement).toBe(field());
  box().focus();
  giveKeyboard("app:a/b", box());
  expect(document.activeElement).toBe(page());
  expect(focusHolder(document.activeElement, document)).toBe("typing");
  box().focus();
  expect(page().hasAttribute("tabindex")).toBe(false);
});

it("waits for the panel to take it, and no longer once the person pressed something", () => {
  page().inert = true;
  giveKeyboard("app:a/b");
  vi.advanceTimersByTime(100);
  expect(document.activeElement).toBe(box());
  page().inert = false;
  vi.advanceTimersByTime(20);
  expect(document.activeElement).toBe(page());

  box().focus();
  page().inert = true;
  giveKeyboard("app:a/b");
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
  page().inert = false;
  vi.advanceTimersByTime(100);
  expect(document.activeElement).toBe(box());
});
