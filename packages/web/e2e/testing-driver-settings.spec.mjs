/**
 * `openSettings` of the Electron Testing plugin, against the Web App it drives: plugin authors reach
 * Settings with it, and nothing in the plugin's own tests runs it without a desktop.
 *
 * - Given either language and the window on the start page, it opens Settings.
 * - Given each page the helper names, in either language, that page opens. They are the ones the
 *   sidebar lists.
 * - Given a plugin with options, its page opens; given one that isn't there, it says so.
 */
import { test, expect } from "@playwright/test";
import {
  SETTINGS_PAGES,
  openSettings,
} from "../../../plugins/penguin-testing-electron/src/open-settings.ts";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

test.use({ viewport: { width: 1280, height: 800 } });

const TITLES = { en: "Agent access", zh: "Agent 权限" };

for (const lang of ["en", "zh"])
  test(`the testing driver opens Settings and each of its pages (${lang})`, async ({ page }) => {
    test.setTimeout(120_000);
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang });
    await page.goto("/");
    await openSettings({ window: page });
    const rows = page.locator('a[href^="/settings/"][data-slot="sidebar-menu-button"]');
    await expect(rows.first()).toBeVisible();
    expect(await rows.evaluateAll((all) => all.map((a) => a.getAttribute("href")))).toEqual(
      SETTINGS_PAGES.map((name) => `/settings/${name}`),
    );
    for (const name of SETTINGS_PAGES) {
      await openSettings({ window: page }, { page: name });
      await expect(page).toHaveURL(new RegExp(`/settings/${name}$`));
    }
    await openSettings({ window: page }, { page: "access" });
    await expect(page.getByRole("heading", { level: 1, name: TITLES[lang] })).toBeVisible();
  });

test("the testing driver opens a plugin's options, and says when there are none", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const said = await (
    await page.request.get(`${process.env.BASE_URL}/api/admin/plugin-config`)
  ).json();
  const dial = {
    name: "dial",
    plugin: "@acme/dial",
    configuration: { title: "Dial", properties: { path: { type: "string", title: "Path" } } },
    values: {},
  };
  const socket = await watchSocket(page);
  socket.answer("GET", "/api/admin/plugin-config", {
    status: 200,
    body: { ...said, plugins: [...said.plugins, dial] },
  });
  await page.goto("/");
  await openSettings({ window: page }, { page: "plugins/@acme/dial" });
  await expect(page).toHaveURL(/\/settings\/plugins\/@acme\/dial$/);
  await expect(page.getByRole("heading", { level: 1, name: "Dial" })).toBeVisible();
  await expect(openSettings({ window: page }, { page: "plugins/@acme/none" })).rejects.toThrow(
    "openSettings: plugins/@acme/none did not open; the window is at /plugins",
  );
});
