// Page transitions on a live app.
//
// - Given each built-in theme, a page change starts no view transition: the page area fades it. A
//   pack that gives a page motion of its own (its three page tokens) does start one.
// - Given a transition under way, a second sidebar click and Back still reach the requested page,
//   and the shell stays the same live elements. With reduced motion (the system's or the app's) the
//   page changes at once, whatever motion the pack gives it.
// - Given a draft, sending its first message and opening a new chat stay on the chat page, so
//   neither starts a transition; leaving for another page does.
// - Given a pack that moves a page, opening the parts of an Agent's page and the sub-pages of its
//   Plugins starts none: a part belongs to its page, and only a page change moves.
//
// No built-in theme moves a page, so the scenarios that need one lay a pack's page tokens over the
// theme: a duration and a pair of keyframes.
import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
/** The sidebar's links to a page: "/agents" and "/apps" are always there. */
const mainNav = (page) => page.getByRole("navigation", { name: "主导航" });
const nav = (page, href) => mainNav(page).locator(`a[href="${href}"]`);

/** Gives every page change the motion a pack would: `duration` and keyframes of its own. */
async function givePagesMotion(page, duration = "200ms") {
  await page.addStyleTag({
    content: `@keyframes pack-page-in { from { translate: 40px; } }
      @keyframes pack-page-out { to { translate: -40px; } }
      :root { --ui-page-duration: ${duration} !important; --ui-page-enter: pack-page-in !important; --ui-page-exit: pack-page-out !important; }`,
  });
}

/**
 * Watches the view transitions the page starts, from before the app loads: how many so far, and
 * the keyframes the last one that was ready plays on the page's two pictures.
 */
async function watchTransitions(page) {
  await page.addInitScript(() => {
    window.transitions = { started: 0, plays: [] };
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (...args) => {
      window.transitions.started += 1;
      window.transitions.plays = [];
      const transition = start(...args);
      transition.ready.then(
        () => {
          window.transitions.plays = document
            .getAnimations()
            .filter(
              (a) =>
                [
                  "::view-transition-old(penguin-page)",
                  "::view-transition-new(penguin-page)",
                ].includes(a.effect?.pseudoElement) && a.effect.getTiming().duration > 0,
            )
            .map((a) => a.animationName)
            .sort();
        },
        // Skipped by a later navigation.
        () => {},
      );
      return transition;
    };
  });
  return {
    started: () => page.evaluate(() => window.transitions.started),
    plays: () => page.evaluate(() => window.transitions.plays),
  };
}

test("page transitions leave the navigation live, and move nothing with reduced motion", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "navmotion", "password123");
  await page.request.put("/api/me/prefs", {
    data: { initialPasswordBannerDismissed: true },
  });
  const transitions = await watchTransitions(page);
  // Not a draft: with no model configured, the draft page opens a dialog over the sidebar.
  await page.goto("/apps");
  const agents = nav(page, "/agents");
  const apps = nav(page, "/apps");
  await expect(agents).toBeVisible();
  // Hold the transition long enough to interact during it, independent of machine speed.
  await givePagesMotion(page, "2s");
  const viewport = page.locator("[data-page-viewport]");
  const kept = { nav: await mainNav(page).elementHandle(), page: await viewport.elementHandle() };
  await agents.click();
  await expect(page).toHaveURL(/\/agents$/);
  await expect.poll(transitions.plays).toEqual(["pack-page-in", "pack-page-out"]);
  expect(
    await page.evaluate(() => document.documentElement.matches(":active-view-transition")),
    "the page is still moving",
  ).toBe(true);
  // The next real click can reach the sidebar before the currently moving picture finishes.
  await apps.click();
  await expect(page).toHaveURL(/\/apps$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/agents$/);
  await expect(agents).toHaveAttribute("aria-current", "page");
  expect(await mainNav(page).evaluate((el, first) => el === first, kept.nav)).toBe(true);
  expect(await viewport.evaluate((el, first) => el === first, kept.page)).toBe(true);
  const moving = () =>
    page.evaluate(() => document.documentElement.matches(":active-view-transition"));
  await expect.poll(moving).toBe(false);

  await page.emulateMedia({ reducedMotion: "reduce" });
  /** A change of page that starts a transition, which has ended and has moved nothing. */
  const changesAtOnce = async (link) => {
    const before = await transitions.started();
    await link.click();
    await expect(link).toHaveAttribute("aria-current", "page");
    await expect.poll(transitions.started).toBe(before + 1);
    await expect.poll(moving).toBe(false);
    expect(await transitions.plays()).toEqual([]);
  };
  await changesAtOnce(apps);

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(() => {
    document.documentElement.dataset.motion = "reduced";
  });
  await changesAtOnce(agents);
});

test("sending from a draft and opening a new chat stay on one page, so nothing transitions", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "navsend", "password123");
  await page.request.put("/api/me/prefs", {
    data: { initialPasswordBannerDismissed: true },
  });
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const models = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(models.ok(), "put models").toBeTruthy();
  const { started } = await watchTransitions(page);

  await page.goto("/chat/new");
  await givePagesMotion(page);
  const composer = page.getByPlaceholder(/输入消息/);
  await composer.fill("hello from a draft");
  await page.getByRole("button", { name: "发送", exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/session-/, { timeout: 15_000 });
  await expect(page.getByText("hello from a draft").first()).toBeVisible();
  expect(await started()).toBe(0);

  await page.getByRole("button", { name: "新建对话" }).first().click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  expect(await started()).toBe(0);

  // A real page change from the same place does start one, so the zeros above are not a
  // transition that could never start.
  await nav(page, "/agents").click();
  await expect(page).toHaveURL(/\/agents$/);
  await expect.poll(started).toBe(1);
});

test("no built-in theme transitions a page change, and a pack that moves pages does", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "navthemes", "password123");
  const { started } = await watchTransitions(page);
  for (const themeId of ["github", "modern", "geek", "doodle"]) {
    await page.request.put("/api/me/prefs", {
      data: { themeId, initialPasswordBannerDismissed: true },
    });
    await page.goto("/agents");
    // The account's theme came in on the window's own fade, which is no page's.
    await expect(page.locator("html")).toHaveAttribute("data-theme", themeId);
    const before = await started();
    const apps = nav(page, "/apps");
    await apps.click();
    await expect(apps).toHaveAttribute("aria-current", "page");
    // The next page is on screen; a transition would have been asked for on the click.
    await expect(page.locator("[data-page-viewport]")).toBeVisible();
    expect(await started(), themeId).toBe(before);
  }

  // The same click under a pack's page motion does start one, so the counts above are not of a
  // transition that could never start.
  await givePagesMotion(page);
  const before = await started();
  await nav(page, "/agents").click();
  await expect(page).toHaveURL(/\/agents$/);
  await expect.poll(started).toBe(before + 1);
});

test("opening the parts of an Agent's page and Plugins sub-pages starts no transition", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "navtabs", "password123");
  await page.request.put("/api/me/prefs", {
    data: { initialPasswordBannerDismissed: true },
  });
  const { started } = await watchTransitions(page);
  await page.goto("/agents/default_agent");
  await givePagesMotion(page);
  const title = page.getByRole("heading", { level: 1 });
  const trail = page.getByRole("navigation", { name: "面包屑" });
  for (const [part, name] of [
    ["prompt", "指令"],
    ["runtime", "运行参数"],
    ["tools", "工具"],
    ["memory", "记忆"],
    ["vault", "密钥"],
    ["schedules", "定时任务"],
    ["api", "API"],
    ["plugins", "插件"],
  ]) {
    await page.locator(`main a[href$="tab=${part}"]`).click();
    await expect(title).toHaveText(name);
    if (part !== "plugins") await trail.getByRole("link", { name: "General Agent" }).click();
  }
  const subPages = page.getByRole("radiogroup", { name: "插件的子页面" });
  for (const name of ["技能", "钩子", "工作台", "插件"]) {
    await subPages.getByRole("radio", { name, exact: true }).click();
    await expect(subPages.getByRole("radio", { name, exact: true })).toBeChecked();
  }
  expect(await started()).toBe(0);

  // Leaving for another page from the same place does start one, so the zero above is not a
  // transition that could never start.
  await nav(page, "/apps").click();
  await expect(page).toHaveURL(/\/apps$/);
  await expect.poll(started).toBe(1);
});
