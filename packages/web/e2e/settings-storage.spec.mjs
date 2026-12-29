/**
 * Settings › Storage and backup, in a browser against the real server.
 *
 * - The review of old chats, which deletes them, opens with nothing chosen.
 * - A backup of two parts holds those two; restoring it offers them, a part left out is not
 *   restored, and the card says what was done.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";

const BASE = process.env.BASE_URL;

test.use({
  viewport: { width: 1280, height: 900 },
  locale: "en-US",
  contextOptions: { reducedMotion: "reduce" },
});

test.beforeEach(async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  // The save dialog is the system's, which a test can't answer; without it the file goes to the
  // browser's downloads.
  await page.addInitScript(() => delete window.showSaveFilePicker);
});

test("the old chats' review opens with nothing chosen", async ({ page }) => {
  await page.goto(`${BASE}/settings/storage`);
  await page
    .locator('[data-settings-anchor="all-chats"]')
    .getByRole("button", { name: /30/ })
    .click();
  await expect(page).toHaveURL(/\/old-chats$/);
  await expect(page.locator('[data-slot="storage-review"]').last()).toBeVisible();
  await expect(page.locator('[data-slot="storage-review"] [aria-checked="true"]')).toHaveCount(0);
});

test("a backup holds the parts chosen, and a restore only those still ticked", async ({
  page,
}, info) => {
  const socket = await watchSocket(page);
  await page.goto(`${BASE}/settings/storage#backup`);
  const tile = (part) => page.locator(`[data-settings-anchor="backup-${part}"]`);
  await tile("plugins").click();
  await tile("traces").click();
  const button = page.getByRole("button", { name: /^(备份所选 2 项|Back up 2 parts)$/ });
  const downloading = page.waitForEvent("download");
  await button.click();
  const file = info.outputPath("two-parts.tar.gz");
  await (await downloading).saveAs(file);
  await expect(page.locator('[role="status"]').filter({ hasText: ".tar.gz" })).toBeVisible();

  const choosing = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /^(从文件恢复…|Restore from a file…)$/ }).click();
  await (await choosing).setFiles(file);
  const dialog = page.getByRole("dialog");
  const parts = dialog.getByRole("checkbox");
  await expect(parts).toHaveCount(2);
  // The Agents are left out; the Projects are all here already, and are kept.
  await parts.nth(1).click();
  await expect(parts.nth(0)).toBeChecked();
  await expect(parts.nth(1)).not.toBeChecked();
  await dialog.getByRole("radio").nth(1).click();
  await dialog.getByRole("button", { name: /^(替换并恢复|Replace and restore)$/ }).click();
  await expect(dialog).toBeHidden();
  const writes = socket.calls
    .map(({ path }) => path)
    .filter((path) => /\/backup\/restore\/(?!plan)/.test(path));
  expect(new Set(writes)).toEqual(new Set(["/api/admin/backup/restore/projects"]));
  await expect(page.locator('[role="status"]').last()).toContainText(
    /已替换 \d+ 个 Project。|Replaced \d+ Projects?\./,
  );
});
