/**
 * Settings › Storage and backup, in a browser against the real server.
 *
 * - Given the storage page opened before its numbers are there, the rows that make room stand where
 *   they will stand: when the usage and the amounts arrive, nothing on the page has moved. The old
 *   chats' review opens from there with nothing selected.
 * - Given any width and text size, the legend of the bar shows each name whole, one under another.
 * - Given a backup of two parts, the file that lands holds those two; restoring it offers them, a
 *   part left out is not restored, and the card says what was done.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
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

test("the numbers arrive without moving the page, and the old chats open unselected", async ({
  page,
}) => {
  const socket = await watchSocket(page);
  const { promise: held, resolve: release } = Promise.withResolvers();
  // Every answer about storage waits.
  let measured = false;
  socket.answerLate(
    ({ path }) => /^\/api\/me\/storage(\/freeable|\?wait.*)?$/.test(path),
    async () => {
      measured = true;
      await held;
    },
  );
  await page.goto(`${BASE}/settings/storage`);
  const rows = ["temporary-files", "all-chats", "archived"].map((name) =>
    page.locator(`[data-settings-anchor="${name}"]`),
  );
  const places = async () => {
    const boxes = await Promise.all(rows.map((row) => row.boundingBox()));
    return boxes.map(({ y, height }) => [Math.round(y), Math.round(height)]);
  };
  await expect(rows[2]).toBeVisible();
  await expect.poll(() => measured).toBe(true);
  await expect(
    page.locator('[data-settings-anchor="storage"] [data-slot="skeleton"]'),
  ).not.toHaveCount(0);
  // Long enough for the empty places to have been seen.
  await page.waitForTimeout(500);
  const before = await places();
  release();
  await expect(rows[0]).toContainText(/最多可腾出|没有可腾出的|Frees up to|Nothing to free/);
  await expect(rows[1].getByRole("button", { name: /30/ })).toHaveText(/\d+$/);
  expect(await places()).toEqual(before);

  await rows[1].getByRole("button", { name: /30/ }).click();
  await expect(page).toHaveURL(/\/old-chats$/);
  await expect(page.locator('[data-slot="storage-review"]').last()).toBeVisible();
  await expect(page.locator('[data-slot="storage-review"] [aria-checked="true"]')).toHaveCount(0);
});

for (const [width, textSize] of [
  [320, "xl"],
  [390, "xl"],
  [390, "m"],
  [430, "m"],
  [768, "xl"],
  [1280, "xl"],
  [1280, "m"],
])
  test(`the bar's legend shows whole names in columns (${width}, ${textSize})`, async ({
    page,
  }) => {
    await setAccountPrefs(page.request, { lang: "en", textSize });
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${BASE}/settings/storage`);
    const legend = page.locator('[data-slot="usage-bar-legend"]');
    await expect(legend).toBeVisible();
    const { cut, starts, columns, over } = await legend.evaluate((list) => {
      const names = [...list.querySelectorAll("li > span:nth-child(2)")];
      return {
        cut: names.filter((n) => n.scrollWidth > n.clientWidth).map((n) => n.textContent),
        starts: new Set(names.map((n) => Math.round(n.getBoundingClientRect().left))).size,
        over: list.scrollWidth - list.clientWidth,
        columns: getComputedStyle(list).gridTemplateColumns.split(" ").length,
      };
    });
    expect(cut).toEqual([]);
    expect(over).toBeLessThanOrEqual(0);
    expect(starts).toBe(columns);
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
