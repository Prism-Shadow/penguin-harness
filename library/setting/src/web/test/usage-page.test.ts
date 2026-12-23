// @vitest-environment jsdom
/**
 * Settings › Usage & costs, the currency row.
 *
 * - Given a person who never chose, the row says "Follow language", and prices are in the currency
 *   of the interface language: USD in English, CNY in Chinese.
 * - Given "CNY" is picked, prices are in CNY at once and the choice is kept.
 * - Given "Follow language" is picked again, the kept choice is gone, so each device follows its own
 *   language.
 */
import { createElement as h } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsagePage } from "@prismshadow/penguin-library-setting/web/usage-page";
import {
  CURRENCY_KEY,
  LocaleProvider,
  ThemeProvider,
  useLocale,
  useTheme,
} from "@prismshadow/penguin-web/internal";
import { click, mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

let speak: (lang: "zh" | "en") => void = () => undefined;

/** What the rest of the app shows prices in, beside the page. */
function Prices() {
  speak = useLocale().setLang;
  return h("output", null, useTheme().currency);
}

const prices = () => document.querySelector("output")!.textContent;
const trigger = () => document.querySelector<HTMLElement>('[data-slot="select-trigger"]')!;

/** Picks an option of the open list as a mouse does: down, then click. */
async function pick(label: string) {
  await click(trigger());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (entry) => entry.textContent === label,
  )!;
  await run(() => option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
  await click(option);
}

describe("the currency row", () => {
  beforeEach(async () => {
    localStorage.clear();
    // jsdom has no media queries; the theme asks for the system's colour scheme.
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    await mount(
      h(
        MemoryRouter,
        null,
        h(LocaleProvider, null, h(ThemeProvider, null, h(UsagePage), h(Prices))),
      ),
    );
    await run(() => speak("en"));
  });
  afterEach(async () => {
    await unmountAll();
    localStorage.clear();
    vi.unstubAllGlobals();
  });

  it("follows the interface language for a person who never chose", async () => {
    expect(trigger().textContent).toContain("Follow language");
    expect(prices()).toBe("USD");
    await run(() => speak("zh"));
    expect(trigger().textContent).toContain("跟随语言");
    expect(prices()).toBe("CNY");
    expect(localStorage.getItem(CURRENCY_KEY)).toBeNull();
  });

  it("keeps a chosen currency until the language is followed again", async () => {
    await pick("CNY ¥");
    expect(trigger().textContent).toContain("CNY ¥");
    expect(prices()).toBe("CNY");
    expect(localStorage.getItem(CURRENCY_KEY)).toBe("CNY");
    await pick("Follow language");
    expect(prices()).toBe("USD");
    expect(localStorage.getItem(CURRENCY_KEY)).toBeNull();
  });
});
