/**
 * The pages' light and dark theme.
 *
 * - Given no theme picked, every page follows the device's light or dark setting, live.
 * - Given the settings page, each click on the theme switch steps Light, Dark, System; the theme is
 *   stored and drawn at once, and holds whatever the device does; System follows the device again.
 * - Given the popup open, a theme picked in another page reaches it at once, and leaves its
 *   language as it was.
 * - Given a theme picked earlier, a page opened afterwards opens in it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { stringsFor } from "../src/strings.js";
import { installChrome, type FakeChrome } from "./helpers/chrome.js";
import { openPage, settled } from "./helpers/dom.js";

const copy = stringsFor("en");
let fake: FakeChrome;

beforeEach(() => {
  fake = installChrome();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the pages' theme", () => {
  it.each(["pair", "popup", "consent"] as const)(
    "%s follows the device, live, when no theme was picked",
    async (name) => {
      const page = await openPage(name, { dark: true });
      expect(page.dark).toBe(true);
      await page.setSystemDark(false);
      expect(page.dark).toBe(false);
    },
  );

  it("a pick on the settings page is stored, drawn at once, and holds against the device", async () => {
    const page = await openPage("pair", { dark: true });

    const step = (from: string) => page.press(copy.choice(copy.themeLabel, from));

    await step(copy.themeSystem);
    expect([page.dark, fake.local.data.uiTheme]).toEqual([false, "light"]);

    await step(copy.themeLight);
    await page.setSystemDark(false);
    expect([page.dark, fake.local.data.uiTheme]).toEqual([true, "dark"]);

    await step(copy.themeDark);
    expect([page.dark, fake.local.data.uiTheme]).toEqual([false, "system"]);
  });

  it("an open popup takes a theme picked in another page, and keeps its language", async () => {
    const popup = await openPage("popup", { browserLanguage: "zh-CN" });
    const said = popup.text();

    // What the settings page writes.
    await fake.local.set({ uiTheme: "dark" });
    await settled();

    expect(popup.dark).toBe(true);
    expect([popup.lang, popup.text()]).toEqual(["zh-CN", said]);
  });

  it("a page opened after a pick opens in the picked theme", async () => {
    await fake.local.set({ uiTheme: "light" });
    expect((await openPage("pair", { dark: true })).dark).toBe(false);
  });
});
