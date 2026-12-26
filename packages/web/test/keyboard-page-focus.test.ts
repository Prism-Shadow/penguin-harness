// @vitest-environment jsdom
/**
 * The Keyboard page (keyboard-page.tsx) for somebody who works it by the keyboard: a reset takes its
 * own button away, or leaves it with nothing to do, and the focus stays where it was.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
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

  it("a finger anywhere on a row records, a mouse only on the keys, and the reset stays its own", async () => {
    let coarse = false;
    const media = window.matchMedia;
    vi.stubGlobal("matchMedia", (query: string) =>
      query === "(pointer: coarse)" ? { ...media?.(query), matches: coarse } : media(query),
    );
    try {
      await mount(h(KeyboardPage));
      const row = document.querySelector<HTMLElement>(
        '[data-settings-anchor="shortcut-editor.save"]',
      )!;
      const text = row.querySelector<HTMLElement>('[data-slot="item-title"]')!;
      const recording = () => row.querySelector('[aria-pressed="true"]') !== null;
      await click(text);
      expect(recording()).toBe(false);
      coarse = true;
      await click(button(`${resetRow}: ${commands["editor.save"]}`));
      expect(recording()).toBe(false);
      await click(text);
      expect(recording()).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
