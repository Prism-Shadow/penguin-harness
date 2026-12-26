/**
 * An app's page has the look of the window it is in, in every frame (lib/workbench-theme.ts).
 *
 * - Given an app is open, in its window, beside a conversation, under it, or as a full page, when the
 *   system turns dark and light, also twice in quick succession, then the page turns in the same
 *   frame as the window, though the window's colours land inside a cross-fade.
 * - And so it does when the person chooses the mode, a theme or an accent.
 * - And a page that was out of sight meanwhile, or that was opened during the switch, has the look
 *   of the window when it is seen.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openShellPage, shellPages } from "./shell-pages.mjs";
import { moveDock } from "./move-dock.mjs";

const BASE = process.env.BASE_URL;
const APP = "/apps?app=default_agent%2Fimages";

test.use({ viewport: { width: 1440, height: 860 }, locale: "zh-CN", colorScheme: "light" });
test.describe.configure({ timeout: 240_000 });

/** Notes each look of the window beside that of the app's page on screen, in every frame. */
function watch() {
  const looks = (window.__looks = []);
  const lookOf = (root) =>
    `${root.classList.contains("dark") ? "dark" : "light"} ${root.dataset.accent ?? ""}`.trim();
  const frame = () => {
    for (const el of document.querySelectorAll("iframe")) {
      const page = el.contentDocument?.documentElement;
      // A page that has no look yet is not shown.
      if (!page?.hasAttribute("data-workbench-frame")) continue;
      if (!el.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const seen = `window ${lookOf(document.documentElement)}, page ${lookOf(page)}`;
      if (looks.at(-1) !== seen) looks.push(seen);
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

const both = (...looks) => looks.map((look) => `window ${look}, page ${look}`);
const looks = (page) => page.evaluate(() => window.__looks);
const app = (page) => page.locator("iframe").filter({ visible: true });
/** The app's page itself is drawn: the Project has no image model, which is what the page says. */
const content = (page) =>
  app(page).contentFrame().getByRole("button", { name: "选择图像模型", exact: true });

async function ready(page) {
  await expect(content(page)).toBeVisible({ timeout: 60_000 });
  await expect.poll(() => looks(page), { timeout: 30_000 }).toEqual(both("light"));
}

async function begin(page) {
  await page.addInitScript(watch);
  await provisionAndLogin(page.request, "page_mode", "password123");
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    themeMode: "system",
    lang: "zh",
  });
}

/** Four switches, each after the last has landed, and two at once. */
async function turns(page) {
  const seen = ["light"];
  for (const mode of ["dark", "light", "dark", "light"]) {
    await page.emulateMedia({ colorScheme: mode });
    seen.push(mode);
    await expect.poll(() => looks(page), { timeout: 30_000 }).toEqual(both(...seen));
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForTimeout(1500);
  const all = await looks(page);
  expect(all.at(-1)).toBe(both("light")[0]);
  expect(all.filter((look) => !both("light", "dark").includes(look))).toEqual([]);
}

test("in its window and as a full page it turns with the window", async ({ page }) => {
  await begin(page);
  await page.goto(BASE + APP);
  await ready(page);
  await turns(page);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  await page.goto(`${BASE}/app/${projects[0].projectId}/default_agent/images`);
  await ready(page);
  await turns(page);
});

test("in the panel beside a conversation and under it, it turns with the window", async ({
  page,
}) => {
  await page.addInitScript(watch);
  const pages = await shellPages(page, "page_mode_dock", "password123");
  await setAccountPrefs(page.request, { themeMode: "system", lang: "zh" });
  await openShellPage(
    page,
    pages.find(({ name }) => name === "right dock"),
  );
  await page.getByTestId("dock-pick-app-center").filter({ visible: true }).click();
  await page.locator('li[data-app="default_agent/images"] > button').first().click();
  await ready(page);
  await turns(page);
  await moveDock(page);
  await expect(
    page.locator('[data-testid="dock-resizer"][aria-orientation="horizontal"]').first(),
  ).toBeVisible();
  await page.evaluate(() => (window.__looks.length = 0));
  await ready(page);
  await turns(page);
});

test("it takes the mode, the theme and the accent a person chooses, and has them when it comes back", async ({
  page,
}) => {
  await begin(page);
  await page.goto(BASE + APP);
  await ready(page);
  const settings = async (choose) => {
    await page.evaluate(() => {
      history.pushState({ idx: history.state.idx + 1 }, "", "/settings/appearance");
      dispatchEvent(new PopStateEvent("popstate", { state: history.state }));
    });
    await expect(app(page)).toHaveCount(0);
    await choose();
    await page.goBack();
    await expect(app(page)).toHaveCount(1);
  };
  await settings(async () => {
    await page.getByRole("radio", { name: "深色", exact: true }).first().click();
    await expect(page.locator("html")).toHaveClass(/\bdark\b/);
  });
  await expect.poll(() => looks(page)).toEqual(both("light", "dark"));
  // Another theme with one of its accents lands on the window's root in the same way.
  await page.evaluate(() =>
    Object.assign(document.documentElement.dataset, { theme: "github", accent: "blue" }),
  );
  await expect.poll(() => looks(page)).toEqual(both("light", "dark", "dark blue"));
});

test("an app opened during the switch has the window's look when it is seen", async ({ page }) => {
  await begin(page);
  await page.goto(`${BASE}/apps`);
  const tile = page.locator('li[data-app="default_agent/images"] > button').first();
  await expect(tile).toBeVisible({ timeout: 60_000 });
  await tile.click();
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(content(page)).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(1500);
  const all = await looks(page);
  expect(all.at(-1)).toBe(both("dark")[0]);
  expect(all.filter((look) => !both("light", "dark").includes(look))).toEqual([]);
});
