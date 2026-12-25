/**
 * The notices about the whole app move nothing by themselves (web-app/app-layout.tsx).
 *
 * Every frame is read between its layout and its paint, from the page's first one on.
 *
 * - Given an account that still has its initial password, when a page is opened, then the notice
 *   stands above it in the first painted frame, and the page's title never moves.
 * - Given somebody closed that notice, when the page is opened again, then it is in no frame.
 * - Given the page is on screen and only now the app learns that the Project's config file cannot
 *   be read, or that the host has a suggestion, then a strip lies over the page: the title, the
 *   rows, the message box and the top row's buttons stand where they stood, in every frame, and the
 *   strip lies over none of them.
 * - Given a page of Settings, then the strip touches neither the page's icon nor its first heading,
 *   with the largest text too.
 * - Given both, then one strip is there, and it says what is broken.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin, userFor } from "./auth.mjs";

const BASE = process.env.BASE_URL;

// The next spec on this server finds the administrator's language as it was.
test.afterEach(async ({ page }) => {
  await setAccountPrefs(page.request, { lang: null });
});
const WIDTHS = [1440, 390];
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const BANNER = "[data-shell-notices] [data-banner]";
const FAULT = {
  file: "/srv/penguin/projects/demo/.project_config.toml",
  line: "7",
  column: "1",
  reason: "expected a value",
};
const OFFERS = [
  {
    command: "install-cli",
    label: "Install the penguin command…",
    labelZh: "安装 penguin 命令…",
    notice: {
      text: "The 'penguin' command is not installed: adding it to /usr/local/bin needs administrator permission.",
      textZh: "penguin 命令尚未安装：写入 /usr/local/bin 需要管理员权限。",
    },
  },
];

/** Reads in every frame where what matches `parts` stands, and whether `notice` is there. */
function watchPlaces({ parts, notice }) {
  const seen = { frames: 0, noticed: 0, moved: [], first: new Map() };
  window.__still = seen;
  const read = () => {
    const now = [...document.querySelectorAll(parts)].filter(
      (el) => el.closest(notice) === null && el.checkVisibility({ visibilityProperty: true }),
    );
    if (now.length === 0) return;
    seen.frames += 1;
    if (document.querySelector(notice) !== null) seen.noticed += 1;
    for (const el of now) {
      const { left, top } = el.getBoundingClientRect();
      const was = seen.first.get(el);
      if (was === undefined) seen.first.set(el, [left, top]);
      // Up to 2 px is the line of a font's sample, which is as tall as the face that draws it.
      else if (Math.abs(was[0] - left) > 2 || Math.abs(was[1] - top) > 2)
        seen.moved.push(
          `${el.dataset.slot ?? el.tagName} ${el.ariaLabel ?? ""} ${was.map(Math.round)} then ${[left, top].map(Math.round)}`,
        );
    }
  };
  const tick = () => {
    const observer = new ResizeObserver(() => {
      observer.disconnect();
      read();
    });
    if (document.documentElement) observer.observe(document.documentElement);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
const places = (page) =>
  page.evaluate(() => {
    const { frames, noticed, moved } = window.__still;
    return { frames, noticed, moved: [...new Set(moved)] };
  });

const picture = async (page, name) =>
  page.screenshot({ path: test.info().outputPath(`${name}.png`) });

for (const width of WIDTHS)
  test(`the initial password's notice is there from the first frame at ${width}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 900 });
    await provisionAndLogin(page.request, userFor(`notice${width}`), "password123");
    await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: false });
    const open = async () => {
      await page.goto(`${BASE}/settings/account`);
      await expect(page.locator("h1")).toBeVisible();
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(800);
    };
    // The first visit fetches the fonts.
    await open();
    await page.addInitScript(watchPlaces, { parts: "main h1", notice: BANNER });
    await open();
    await picture(page, `password-${width}`);
    const { frames, noticed, moved } = await places(page);
    expect(frames).toBeGreaterThan(20);
    expect(moved).toEqual([]);
    expect(noticed).toBe(frames);

    await page.locator(BANNER).getByRole("button", { name: "Close" }).click();
    await expect(page.locator(BANNER)).toHaveCount(0);
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`${BASE}/api/me/prefs`)).json()).prefs
            .initialPasswordBannerDismissed,
      )
      .toBe(true);
    await open();
    expect((await places(page)).noticed).toBe(0);
  });

/** What the strip lies over by more than its rule: a part of the page one reads or presses. */
const under = (page, strip) =>
  page.evaluate((selector) => {
    const s = document.querySelector(selector).getBoundingClientRect();
    const parts =
      "[data-top-row] button, [data-slot=page-bar-row] button, [data-slot=composer], h1";
    return [...document.querySelectorAll(parts)]
      .filter((el) => el.checkVisibility({ visibilityProperty: true }))
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return (
          Math.min(r.right, s.right) - Math.max(r.left, s.left) > 2 &&
          Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top) > 2
        );
      })
      .map((el) => el.ariaLabel ?? el.textContent.slice(0, 40));
  }, strip);

const CONFIG = "[data-project-config]";
const HOST = "[data-host-notice]";

const PARTS =
  "main h1, main [data-slot=item], main [data-slot=composer], [data-top-row] button, [data-slot=page-bar-row] button";
const PAGES = [
  ["settings", "/settings/appearance"],
  ["start", "/chat"],
];

/** Holds the answer to one call until `give`. */
function heldAnswer(socket, path, body) {
  let give;
  const given = new Promise((resolve) => (give = resolve));
  socket.answer("GET", path, async () => {
    await given;
    return { status: 200, body };
  });
  return give;
}

/** Opens the page, lets it come to rest, gives the answer, and says what that moved or covers. */
async function learns(page, path, give, strip) {
  await page.goto(`${BASE}${path}`);
  await expect(page.locator("main")).toBeVisible();
  // An administrator without a model is asked for one first.
  if (path === "/chat")
    await page
      .getByRole("button", { name: "Later" })
      .click({ timeout: 3000 })
      .catch(() => undefined);
  await page.waitForTimeout(1500);
  await page.evaluate(watchPlaces, { parts: PARTS, notice: `:is(${CONFIG}, ${HOST})` });
  await page.waitForTimeout(300);
  give();
  await expect(page.locator(strip)).toBeVisible();
  await page.waitForTimeout(800);
  const { frames, moved } = await places(page);
  expect(frames).toBeGreaterThan(20);
  expect(moved).toEqual([]);
  expect(await under(page, strip)).toEqual([]);
  // The words are read, not only cut: a phone shows the first of them.
  const words = await page.locator(`${strip} [data-slot=alert-title]`).boundingBox();
  expect(words.width).toBeGreaterThan(150);
}

const broken = (projects) => ({
  projects: projects.map((project) => ({ ...project, configFault: FAULT })),
});

for (const width of WIDTHS)
  for (const [name, path] of PAGES) {
    test(`the host's suggestion lies over the page at ${width}, ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
      await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
      const socket = await watchSocket(page);
      const give = heldAnswer(socket, "/api/command", { offers: OFFERS });
      await learns(page, path, give, HOST);
      await picture(page, `host-${name}-${width}`);
    });

    test(`the broken config file is named over the page at ${width}, ${name}`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await provisionAndLogin(page.request, userFor(`config${width}${name}`), "password123");
      await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
      const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
      const put = await page.request.put(`${BASE}/api/projects/${projects[0].projectId}/models`, {
        data: {
          defaultModel: MODEL,
          // Above the default compaction threshold: no notice over the message box.
          models: [
            {
              ...MODEL,
              apiKey: "sk-mock",
              baseUrl: process.env.MOCK_URL,
              contextWindow: 1_000_000,
            },
          ],
        },
      });
      expect(put.ok(), await put.text()).toBeTruthy();
      const socket = await watchSocket(page);
      const give = heldAnswer(socket, "/api/projects", broken(projects));
      await learns(page, path, give, CONFIG);
      await picture(page, `config-${name}-${width}`);
      await page.locator(CONFIG).getByRole("button").first().click();
      await expect(page.getByRole("dialog").getByText(FAULT.file)).toBeVisible();
    });
  }

/** The strip and what stands around it on a Settings page, each as it is drawn: [top, bottom]. */
const around = (page) =>
  page.evaluate((selector) => {
    const box = (el) => {
      const { top, bottom } = el.getBoundingClientRect();
      return [top, bottom];
    };
    const words = (el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return box(range);
    };
    const hero = document.querySelector("main [data-slot=settings-hero]");
    const shapes = [...hero.querySelectorAll("svg :is(path, circle, ellipse, rect)")].filter(
      (el) => el.getBoundingClientRect().height > 0,
    );
    // The browser's box of a shape leaves out the outer half of its outline.
    const icon = Math.max(
      ...shapes.map((el) => {
        const { stroke, strokeWidth } = getComputedStyle(el);
        const line = stroke === "none" ? 0 : (parseFloat(strokeWidth) * el.getScreenCTM().d) / 2;
        return el.getBoundingClientRect().bottom + line;
      }),
    );
    return {
      strip: box(document.querySelector(selector)),
      icon,
      title: words(hero.querySelector("h1")),
      next: words(document.querySelector("main [data-slot=inset-group-label]")),
    };
  }, CONFIG);

for (const width of WIDTHS)
  for (const textSize of ["m", "xl"])
    test(`the strip touches neither the icon nor the first heading at ${width}, text ${textSize}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height: 900 });
      await provisionAndLogin(page.request, userFor(`touch${width}${textSize}`), "password123");
      await setAccountPrefs(page.request, {
        lang: "zh",
        themeMode: "dark",
        textSize,
        initialPasswordBannerDismissed: true,
      });
      const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
      const socket = await watchSocket(page);
      heldAnswer(socket, "/api/projects", broken(projects))();
      for (const path of ["appearance", "chat", "keyboard", "account"]) {
        await page.goto(`${BASE}/settings/${path}`);
        await expect(page.locator(CONFIG)).toBeVisible();
        // The icon plays its entrance.
        await page.waitForTimeout(1500);
        const { strip, icon, title, next } = await around(page);
        // Under Account's icon the strip has no px to spare, and on a slow machine it takes its place
        // while the icon still swings in: 0.75 px higher at the most.
        expect.soft(strip[0], `${path}: under the icon`).toBeGreaterThan(icon - 0.9);
        expect.soft(strip[0], `${path}: under the title`).toBeGreaterThan(title[1]);
        // The strip's own line, 1 px, may lie on the empty top of the words' box, as under Account's
        // icon, which is a little taller: the letters begin some 5 px under that.
        expect.soft(strip[1], `${path}: over the first heading`).toBeLessThan(next[0] + 1);
        if (path === "appearance") await picture(page, `touch-${width}-${textSize}`);
      }
    });

test("what is broken comes before a suggestion, in one strip", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const socket = await watchSocket(page);
  heldAnswer(socket, "/api/command", { offers: OFFERS })();
  const give = heldAnswer(socket, "/api/projects", broken(projects));
  await page.goto(`${BASE}/settings/appearance`);
  await expect(page.locator(HOST)).toBeVisible();
  give();
  await expect(page.locator(CONFIG)).toBeVisible();
  await expect(page.locator(HOST)).toHaveCount(0);
});
