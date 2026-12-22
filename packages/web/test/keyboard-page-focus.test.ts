// @vitest-environment jsdom
/**
 * The Keyboard page (keyboard-page.tsx) for somebody who works it by the keyboard: a reset takes its
 * own button away, or leaves it with nothing to do, and the focus stays where it was.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { S } from "../src/lib/strings";
import { KeyboardPage } from "@prismshadow/penguin-library-setting/web/keyboard-page";
import { configureKeybindingsStoreForTests, setBinding } from "../src/lib/shortcuts/store";
import { setHostForTests, setPlatformForTests } from "../src/lib/shortcuts/platform";
import { button, click, mount, unmountAll, waitFor } from "./helpers/dom";
import { memoryStorage } from "./helpers/storage";

const { commands, resetRow, resetAll } = S.shortcuts;
const focused = () => document.activeElement?.getAttribute("aria-label") ?? null;

describe("the Keyboard page's resets", () => {
  beforeEach(() => {
    setPlatformForTests("mac");
    setHostForTests("browser");
    configureKeybindingsStoreForTests({ storage: memoryStorage({}), layout: null });
    setBinding("editor.save", null);
  });
  afterEach(async () => {
    await unmountAll();
    setPlatformForTests(null);
    setHostForTests(null);
    configureKeybindingsStoreForTests({ storage: null, layout: null });
  });

  it("leave the focus on the row's keys", async () => {
    await mount(h(KeyboardPage));
    const reset = button(`${resetRow}: ${commands["editor.save"]}`);
    reset.focus();
    await click(reset);
    expect(focused()).toBe(`${commands["editor.save"]}: ⌘S`);
  });

  it("leave the focus on Reset all, though nothing is left to reset", async () => {
    await mount(h(KeyboardPage));
    button(resetAll).focus();
    await click(button(resetAll));
    await waitFor(() => document.querySelector('[role="alertdialog"]') !== null);
    const confirm = [...document.querySelectorAll('[role="alertdialog"] button')].find(
      (b) => b.textContent === resetAll,
    ) as HTMLElement;
    await click(confirm);
    await waitFor(() => document.querySelector('[role="alertdialog"]') === null);
    expect(focused()).toBe(resetAll);
    expect(button(resetAll).getAttribute("aria-disabled")).toBe("true");
  });
});
