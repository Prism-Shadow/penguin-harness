/**
 * The drawn keyboard on Settings › Keyboard: the keys follow the modifiers really held, a free key
 * clicked becomes a command's key and is undone again, and the page finds its folded rows.
 *
 * The browser is told it runs on a Mac with a German keyboard, so what the keys carry is known.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
test.use({ userAgent: MAC, viewport: { width: 1440, height: 1000 } });

const drawing = (page) => page.locator("[data-slot=drawn-keyboard]");
const key = (page, code) => drawing(page).locator(`[data-key=${code}]`);
const line = (page) => page.locator("[data-slot=drawn-keyboard-line]");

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

test("the keys show what they run with the modifiers held", async ({ page }) => {
  await open(page);
  await expect(key(page, "KeyK")).toHaveAttribute("data-look", "command");
  // The layout's own letters, on its own form of keyboard.
  await expect(key(page, "KeyY")).toHaveText(/^Z/);
  await expect(key(page, "Minus")).toHaveText("ß");
  await expect(key(page, "IntlBackslash")).toBeVisible();

  await page.keyboard.down("Alt");
  await page.keyboard.down("Meta");
  await expect(key(page, "KeyN")).toHaveAttribute("data-look", "command");
  await expect(key(page, "KeyK")).not.toHaveAttribute("data-look", "command");
  await expect(key(page, "AltLeft")).toHaveAttribute("data-look", "held");
  await page.keyboard.up("Meta");
  await page.keyboard.up("Alt");
  await expect(key(page, "KeyK")).toHaveAttribute("data-look", "command");
});

test("a key under the pointer says in full, in the line under the drawing, what it is", async ({
  page,
}) => {
  await open(page);
  const above = (await line(page).boundingBox()).height;
  for (const [code, words] of [
    ["KeyB", "Show or hide the sidebar"],
    ["Slash", "Free"],
    ["KeyD", "Browser uses it too"],
    ["KeyT", "only works in the desktop app"],
    ["Tab", "no app receives it"],
  ]) {
    await key(page, code).hover();
    await expect(line(page)).toContainText(words);
    // Nothing below the line moves for it.
    expect((await line(page).boundingBox()).height).toBe(above);
  }
  // Away from the keys it is the clicked command again.
  await page.locator("[data-settings-page] h1").first().hover();
  await expect(line(page)).toContainText("⌘K");
});

test("the line under the drawing follows the modifiers, but never under the keyboard's focus", async ({
  page,
}) => {
  await open(page);
  await key(page, "KeyB").click();
  await expect(line(page)).toContainText("⌘B");
  await page.keyboard.down("Alt");
  await page.keyboard.down("Meta");
  await expect(line(page)).toContainText("Search chats");
  await expect(key(page, "KeyS")).toHaveAttribute("data-chosen", "true");
  // Let go, what was clicked is there again.
  await page.keyboard.up("Meta");
  await page.keyboard.up("Alt");
  await expect(line(page)).toContainText("⌘B");
  // Modifiers that no command uses: one sentence, and nothing to change.
  await page.keyboard.down("Control");
  await page.keyboard.down("Shift");
  await page.keyboard.down("Meta");
  await expect(line(page)).toContainText("No command uses ⌃⇧⌘");
  await expect(line(page).getByRole("button")).toBeDisabled();
  for (const held of ["Meta", "Shift", "Control"]) await page.keyboard.up(held);

  // A screen reader presses the button with ⌃⌥Space: it stays the button of the same command.
  await page.keyboard.press("Tab");
  const change = line(page).getByRole("button");
  await change.focus();
  await page.keyboard.down("Alt");
  await page.keyboard.down("Meta");
  await expect(key(page, "KeyS")).toHaveAttribute("data-look", "command");
  await expect(line(page)).toContainText("⌘B");
  await page.keyboard.up("Meta");
  await page.keyboard.up("Alt");
});

test.describe("in the desktop app", () => {
  test.use({ userAgent: MAC.replace("Chrome/", "Electron/43.2.0 Chrome/") });

  test("a key is taken, free or the system's, and the menu's keys say what they run", async ({
    page,
  }) => {
    await open(page);
    await expect(key(page, "KeyR")).toHaveAttribute("data-look", "command");
    await expect(key(page, "KeyR")).toContainText("Reload");
    await key(page, "KeyR").hover();
    await expect(line(page)).toContainText("App menu: Reload");
    await expect(key(page, "KeyC")).toHaveAttribute("data-look", "reserved");
    await key(page, "KeyC").hover();
    await expect(line(page)).toContainText("Kept for Copy");
    for (const held of ["", "Shift", "Alt", "Control"]) {
      if (held !== "") await page.keyboard.down(held);
      await page.keyboard.down("Meta");
      await expect(drawing(page).locator("[data-look=shared]")).toHaveCount(0);
      await page.keyboard.up("Meta");
      if (held !== "") await page.keyboard.up(held);
    }
    await expect(page.locator("[data-settings-page]")).not.toContainText(/browser/i);
  });
});

test("a free key clicked is the command's new key, and Undo changes takes it back", async ({
  page,
}) => {
  await open(page);
  await key(page, "KeyK").click();
  await expect(line(page)).toContainText("⌘K");
  await line(page)
    .getByRole("button", { name: /^Change: Search$/ })
    .click();
  // Its modifiers come from the drawing or from the sets over it.
  await page.getByRole("button", { name: /^⇧⌘: / }).click();
  await expect(line(page)).toContainText("⇧⌘…");
  await page.getByRole("button", { name: /^⌘: / }).click();
  await key(page, "AltLeft").click();
  await key(page, "KeyL").click();
  await expect(line(page)).toContainText("⌥⌘L");
  await expect(key(page, "KeyL")).toHaveAttribute("data-look", "command");
  await expect(page.getByRole("button", { name: "Search: ⌥⌘L", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Undo changes" }).click();
  await expect(page.getByRole("button", { name: "Search: ⌘K", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo changes" })).toBeDisabled();
});

test("Change works from the keyboard alone, and Esc leaves the key and the page as they were", async ({
  page,
}) => {
  await open(page);
  const change = line(page).getByRole("button");
  await change.focus();
  await page.keyboard.press("Enter");
  await expect(change).toHaveText("Cancel");
  await page.keyboard.press("Escape");
  await expect(change).toHaveText("Change");
  await expect(change).toBeFocused();
  await expect(page).toHaveURL(/\/settings\/keyboard/);

  await page.keyboard.press("Enter");
  await page.keyboard.press("Alt+Meta+KeyL");
  await expect(line(page)).toContainText("⌥⌘L");
  await expect(change).toBeFocused();
});

test("the keys of Copy are refused, pressed or clicked, and the next keys are taken", async ({
  page,
}) => {
  await open(page);
  await line(page).getByRole("button").click();
  await key(page, "KeyC").click();
  await expect(line(page)).toContainText("Kept for Copy");
  await expect(line(page).getByRole("button")).toHaveText("Cancel");
  await page.keyboard.press("Escape");

  const row = page.getByRole("button", { name: "New chat: ⌥⌘N", exact: true });
  await row.click();
  await page.keyboard.press("Meta+KeyV");
  await expect(page.getByRole("status").filter({ hasText: "Kept for Paste" })).toHaveCount(1);
  await page.keyboard.press("Alt+Meta+KeyL");
  await expect(page.getByRole("button", { name: "New chat: ⌥⌘L", exact: true })).toBeVisible();
});

test("a link to a folded row opens its group", async ({ page }) => {
  await open(page);
  const row = page.getByRole("button", { name: "Save: ⌘S", exact: true });
  await expect(row).toBeHidden();
  await open(page, "#shortcut-editor.save");
  await expect(row).toBeVisible();
});

test("a narrow page has the list alone", async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 800 });
  await open(page);
  await expect(drawing(page)).toBeHidden();
  // On a phone a row is as high as its words: a name and up to two lines under it.
  await page.setViewportSize({ width: 390, height: 844 });
  const rows = page.locator("[data-settings-anchor^=shortcut-]");
  expect((await rows.first().boundingBox()).height).toBeLessThan(90);
  await expect(page.getByRole("button", { name: "Search: ⌘K", exact: true })).toBeVisible();
});
