/**
 * Settings › Keyboard: new keys are recorded key by key and undone again, the keys of Copy are
 * refused with the reason, and a link finds a folded row.
 *
 * The browser is told it runs on a Mac with a German keyboard, so what the keys type is known.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
test.use({ userAgent: MAC, viewport: { width: 1440, height: 1000 } });

const row = (page, name) => page.getByRole("button", { name, exact: true });

async function open(page, address = "") {
  await page.goto(`${BASE}/settings/keyboard${address}`);
  await expect(page.locator("[data-settings-page] h1").first()).toBeVisible({ timeout: 60_000 });
}

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en", textSize: "m", keybindings: { v: 1 } });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "platform", { get: () => "MacIntel" });
    Object.defineProperty(navigator, "userAgentData", { get: () => undefined });
    const typed = { KeyY: "z", KeyZ: "y", KeyK: "k", KeyN: "n", Backslash: "#", Minus: "ß" };
    Object.defineProperty(navigator, "keyboard", {
      configurable: true,
      get: () => ({ getLayoutMap: async () => new Map(Object.entries(typed)) }),
    });
  });
});

test.afterEach(async ({ page }) => {
  await setAccountPrefs(page.request, { keybindings: { v: 1 } });
});

test("the keys held appear one by one, the chord is taken, and Undo changes takes it back", async ({
  page,
}) => {
  await open(page);
  await row(page, "New chat: ⌥⌘N").click();
  const recording = page.locator("[data-settings-page] button[aria-pressed=true]");
  await page.keyboard.down("Alt");
  await expect(recording.locator("[data-slot=kbd]")).toHaveText(["⌥"]);
  await page.keyboard.down("Meta");
  await expect(recording.locator("[data-slot=kbd]")).toHaveText(["⌥", "⌘"]);
  await page.keyboard.press("KeyL");
  await page.keyboard.up("Meta");
  await page.keyboard.up("Alt");
  await expect(row(page, "New chat: ⌥⌘L")).toBeVisible();

  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(row(page, "New chat: ⌥⌘N")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo changes" })).toBeDisabled();
});

test("the keys of Copy and Paste are refused with the reason, and the next keys are taken", async ({
  page,
}) => {
  await open(page);
  await row(page, "New chat: ⌥⌘N").click();
  await page.keyboard.press("Meta+KeyV");
  await expect(page.getByRole("status").filter({ hasText: "Kept for Paste" })).toHaveCount(1);
  await expect(page.locator("[data-slot=tooltip-content]")).toContainText("Kept for Paste");
  await page.keyboard.press("Alt+Meta+KeyL");
  await expect(row(page, "New chat: ⌥⌘L")).toBeVisible();
});

test("a link to a folded row opens its group, and shows and focuses the row", async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 700 });
  await open(page);
  const close = row(page, "Close the focused terminal: ⌃⌥`");
  await expect(close).toBeHidden();
  await open(page, "#shortcut-terminal.close");
  await expect(close).toBeInViewport();
  await expect(close).toBeFocused();
});

test("on a phone a row is as high as its words", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const rows = page.locator("[data-settings-anchor^=shortcut-]");
  // A name and up to two lines under it, once the page has its own font.
  await expect.poll(async () => (await rows.first().boundingBox()).height).toBeLessThan(90);
  await expect(row(page, "New chat: ⌥⌘N")).toBeVisible();
});
