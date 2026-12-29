/**
 * The language of the extension's pages and of its listing.
 *
 * - Given no language picked, the settings page and the popup open in Chrome's language: Chinese
 *   for any zh-* locale, English for any other.
 * - Given the settings page in an English Chrome, when the user picks 中文, the choice is stored and
 *   the page turns Chinese at once, the outcome of a pairing included; a popup opened afterwards
 *   opens in Chinese.
 * - Given a Chinese Chrome, when the user picks English, the pages stay English from then on: a
 *   pick wins over Chrome's language.
 * - Given the popup open, a pick made in another page reaches it at once, System included, which
 *   returns it to Chrome's language.
 * - Given the manifest's localized name and description, every message it names exists in every
 *   locale the package ships, the default one included, within the Chrome Web Store's lengths.
 */
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LANGUAGE_NAMES, stringsFor } from "../src/strings.js";
import { installChrome, type FakeChrome } from "./helpers/chrome.js";
import { openPage, settled, type FakePage } from "./helpers/dom.js";

const HAN = /\p{Script=Han}/u;

let fake: FakeChrome;

const en = stringsFor("en");
const zh = stringsFor("zh");

/** The user picks a language from the settings page's list. */
async function pick(page: FakePage, option: string): Promise<void> {
  await page.press(page.lang === "zh-CN" ? zh.languageLabel : en.languageLabel);
  await page.press(option);
}

beforeEach(() => {
  fake = installChrome();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the pages' language", () => {
  it.each([
    ["the settings page", "pair", "zh-CN", "zh-CN"],
    ["the popup", "popup", "zh-TW", "zh-CN"],
    ["the settings page", "pair", "en-US", "en"],
    ["the popup", "popup", "fr-FR", "en"],
  ] as const)(
    "%s opens in Chrome's language when none was picked (Chrome in %s)",
    async (_page, name, browserLanguage, lang) => {
      const page = await openPage(name, { browserLanguage });

      expect(page.lang).toBe(lang);
      expect(HAN.test(page.text())).toBe(lang === "zh-CN");
    },
  );

  it("picking 中文 on the settings page turns it Chinese at once and is kept for the next page", async () => {
    const settings = await openPage("pair");
    settings.type(en.serverUrlLabel, "ph.example.com");
    settings.type(en.codeLabel, "too-short");
    await settings.press(en.connect);
    expect(settings.text()).toContain(en.errorCode);

    await pick(settings, LANGUAGE_NAMES.zh);

    expect(fake.local.data.uiLanguage).toBe("zh");
    expect(settings.lang).toBe("zh-CN");
    expect(settings.text()).toContain(zh.pairIntro);
    expect(settings.text()).toContain(zh.errorCode);

    const popup = await openPage("popup");
    expect(popup.lang).toBe("zh-CN");
    expect(popup.text()).toContain(zh.popupNotPaired);
  });

  it("a pick of English in a Chinese Chrome keeps the pages English", async () => {
    const settings = await openPage("pair", { browserLanguage: "zh-CN" });
    expect(settings.lang).toBe("zh-CN");

    await pick(settings, LANGUAGE_NAMES.en);
    expect(fake.local.data.uiLanguage).toBe("en");
    expect(settings.lang).toBe("en");

    const popup = await openPage("popup", { browserLanguage: "zh-CN" });
    expect(popup.lang).toBe("en");
    expect(popup.text()).not.toMatch(HAN);
  });

  it("an open popup follows a pick made in another page, back to Chrome's language too", async () => {
    const popup = await openPage("popup", { browserLanguage: "zh-CN" });
    expect(popup.text()).toMatch(HAN);

    // What the settings page writes.
    await fake.local.set({ uiLanguage: "en" });
    await settled();
    expect(popup.lang).toBe("en");
    expect(popup.text()).not.toMatch(HAN);

    await fake.local.set({ uiLanguage: "system" });
    await settled();
    expect(popup.lang).toBe("zh-CN");
    expect(popup.text()).toMatch(HAN);
  });
});

describe("the manifest's localized name and description", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const manifest = JSON.parse(readFileSync(path.join(root, "manifest.json"), "utf8")) as Record<
    string,
    unknown
  >;
  const locales = readdirSync(path.join(root, "_locales"));
  const messages = (locale: string) =>
    JSON.parse(
      readFileSync(path.join(root, "_locales", locale, "messages.json"), "utf8"),
    ) as Record<string, { message?: string }>;
  const named = [...JSON.stringify(manifest).matchAll(/__MSG_(\w+)__/g)].map(([, key]) => key!);

  it("names messages that every shipped locale has, the default locale among them", () => {
    expect(named).toEqual(expect.arrayContaining(["extName", "extDescription"]));
    expect(locales).toEqual(expect.arrayContaining([manifest.default_locale, "zh_CN"]));
    for (const locale of locales) {
      const table = messages(locale);
      for (const key of named) expect(table[key]?.message, `${locale}/${key}`).toBeTruthy();
    }
  });

  it.each(["en", "zh_CN"])(
    "keeps the %s name and description within the Store's limits",
    (locale) => {
      const table = messages(locale);
      expect(table.extName!.message!.length).toBeLessThanOrEqual(75);
      expect(table.extDescription!.message!.length).toBeLessThanOrEqual(132);
    },
  );
});
