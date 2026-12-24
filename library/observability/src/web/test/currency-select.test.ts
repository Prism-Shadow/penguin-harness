// @vitest-environment jsdom
/**
 * The currency in the Cost Center (usage/currency-select.tsx).
 *
 * - Given a person who never chose, it says "Follow language" with the sign prices have now.
 * - Given another choice, every price's currency changes at once and the choice is kept; following
 *   the language again forgets it.
 * - Given `/usage#currency`, the control takes the focus, once per arrival.
 */
import { createElement as h } from "react";
import { MemoryRouter, useNavigate, type NavigateFunction } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  CURRENCY_KEY,
  LocaleProvider,
  ThemeProvider,
  useLocale,
  useTheme,
} from "@prismshadow/penguin-web/internal";
import { click, mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { CurrencySelect } from "../usage/currency-select";

let speak: (lang: "zh" | "en") => void;
let navigate: NavigateFunction;

/** What the rest of the app shows prices in. */
function Prices() {
  speak = useLocale().setLang;
  navigate = useNavigate();
  return h("output", null, useTheme().currency);
}
const prices = () => document.querySelector("output")!.textContent;
const trigger = () => document.querySelector<HTMLElement>('[data-slot="select-trigger"]')!;

async function open(at: string) {
  await mount(
    h(
      MemoryRouter,
      { initialEntries: [at] },
      h(LocaleProvider, null, h(ThemeProvider, null, h(CurrencySelect), h(Prices))),
    ),
  );
  await run(() => speak("en"));
}

/** Picks an option of the open list as a mouse does: down, then click. */
async function pick(label: string) {
  await click(trigger());
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (entry) => entry.textContent === label,
  )!;
  await run(() => option.dispatchEvent(new MouseEvent("pointerdown", { bubbles: true })));
  await click(option);
}

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it("changes every price at once and keeps the choice until the language is followed again", async () => {
  await open("/usage");
  expect(document.activeElement).not.toBe(trigger());
  expect(trigger().textContent).toContain("Follow language $");
  await pick("CNY ¥");
  expect(prices()).toBe("CNY");
  expect(localStorage.getItem(CURRENCY_KEY)).toBe("CNY");
  await pick("Follow language $");
  expect(prices()).toBe("USD");
  expect(localStorage.getItem(CURRENCY_KEY)).toBeNull();
  await run(() => speak("zh"));
  expect(trigger().textContent).toContain("跟随语言 ¥");
});

it("takes the focus when the address names it, once per arrival", async () => {
  await open("/usage#currency");
  expect(document.activeElement).toBe(trigger());
  expect(trigger().hasAttribute("data-highlight")).toBe(true);
  await run(() => trigger().blur());
  await run(() => speak("zh"));
  expect(document.activeElement).not.toBe(trigger());
  await run(() => navigate("/usage#currency"));
  expect(document.activeElement).toBe(trigger());
});
