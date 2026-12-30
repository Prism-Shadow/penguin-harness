/** @vitest-environment jsdom */
/**
 * A copy whose text is still being put together (lib/clipboard.ts `writeClipboardLater`), with a
 * clipboard that takes an item once its text is there, as the browser's does.
 *
 * - It reaches the clipboard and says so; one the browser refuses says that.
 * - Whatever is copied meanwhile ends it, stays on the clipboard, and it says neither: another copy
 *   or cut in the page, the app's own write, and a copy button of the kit, which writes by itself.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { writeClipboard as kitWrites } from "@prismshadow/penguin-kit";
import { watchClipboard, writeClipboard, writeClipboardLater } from "../src/lib/clipboard";

let onClipboard: string | null;
let unwatch: () => void;

class Item {
  constructor(readonly data: Record<string, Blob | Promise<Blob>>) {}
}

beforeEach(() => {
  onClipboard = null;
  vi.stubGlobal("ClipboardItem", Item);
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: {
      write: async ([item]: [Item]) => {
        const read = new FileReader();
        const isRead = new Promise((resolve) => (read.onload = resolve));
        read.readAsText(await item.data["text/plain"]!);
        await isRead;
        onClipboard = read.result as string;
      },
      writeText: async (text: string) => {
        onClipboard = text;
      },
    },
  });
  unwatch = watchClipboard(document);
});

afterEach(() => {
  unwatch();
  vi.unstubAllGlobals();
});

/** A copy that waits for `finish`, and what it says in the end. */
function late() {
  let finish = () => {};
  const said = writeClipboardLater(async (signal) => {
    await new Promise<void>((resolve) => (finish = resolve));
    signal.throwIfAborted();
    return "the late text";
  });
  return { said, finish: () => finish() };
}

it("reaches the clipboard, or says that it could not", async () => {
  const { said, finish } = late();
  finish();
  expect(await said).toBe(true);
  expect(onClipboard).toBe("the late text");

  expect(await writeClipboardLater(() => Promise.reject(new Error("left")))).toBe(false);
});

it.each([
  ["a copy in the page", () => document.body.dispatchEvent(new Event("copy", { bubbles: true }))],
  ["a cut", () => document.body.dispatchEvent(new Event("cut", { bubbles: true }))],
  ["a copy button of the kit", () => kitWrites("a word")],
  ["the app's own write", () => writeClipboard("a word")],
])("is ended by %s", async (_, copies) => {
  const { said, finish } = late();
  await copies();
  finish();
  expect(await said).toBeNull();
  expect(onClipboard).not.toBe("the late text");
});
