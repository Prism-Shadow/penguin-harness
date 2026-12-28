import { expect, test } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { openTwice } from "./revisit.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { shortcutsButton } from "./shortcuts.mjs";
import { moveDock } from "./move-dock.mjs";

async function seed(page, user, lang) {
  if (user === ADMIN_ID) await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  else await provisionAndLogin(page.request, user, "password123");
  await setAccountPrefs(page.request, { lang });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const project = "/api/projects/" + projects[0].projectId;
  const model = {
    provider: "custom",
    modelId: "claude-4-8",
    baseUrl: process.env.MOCK_URL,
    apiKey: "sk-mock",
    contextWindow: 200000,
  };
  await expect(
    await page.request.put(project + "/models", {
      data: { defaultModel: model, models: [model] },
    }),
  ).toBeOK();
  // A threshold the model's window can't hold: the composer carries a notice.
  await expect(
    await page.request.put(project + "/agents/default_agent/config", {
      data: { config: { compaction: { maxContextLength: 300000 } } },
    }),
  ).toBeOK();
  const created = await page.request.post(project + "/agents/default_agent/sessions", { data: {} });
  await expect(created).toBeOK();
  const { session } = await created.json();
  return session;
}

// The Agent's configuration arrives while Shortcuts is open, with a threshold a notice is due for.
// It raises none behind the page's first frame, so nothing moves under the pointer, and the first
// click opens the catalog alongside the original draft.
test("the catalog in a conversation opens a native app beside its original draft and returns", async ({
  page,
}) => {
  const session = await seed(page, "dockedcatalog", "en");
  await page.setViewportSize({ width: 1280, height: 800 });
  const socket = await watchSocket(page);
  const config = Promise.withResolvers();
  socket.slowDown(async (call) => {
    if (call.method === "GET" && call.path.endsWith("/agents/default_agent/config")) {
      await config.promise;
    }
    return 0;
  });
  await page.goto("/chat/" + session.sessionId);
  const chat = page.locator('[data-workspace-page="chat:' + session.sessionId + '"]');
  const composer = chat.locator('[data-slot="composer"] textarea').first();
  await composer.fill("Keep my notes while browsing");
  await chat.locator('input[type="file"]:not([accept])').setInputFiles({
    name: "outline.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Keep this attachment"),
  });
  await chat.getByRole("button", { name: "Shortcuts", exact: true }).click();
  const openCatalog = page.getByRole("menuitem", { name: "Open App Center", exact: true });
  // At rest: the menu grows into its place.
  const menu = page.getByTestId("dock-launcher-fan");
  await expect(menu).toBeVisible();
  await expect(menu).not.toHaveAttribute("data-starting-style");
  await menu.evaluate((el) => Promise.allSettled(el.getAnimations().map((a) => a.finished)));
  const before = await openCatalog.boundingBox();
  const configured = socket.nextAnswer(
    (call) => call.method === "GET" && call.path.endsWith("/agents/default_agent/config"),
  );
  config.resolve();
  await configured;
  await expect(chat.getByText("Change to 175k", { exact: true })).toHaveCount(0);
  const after = await openCatalog.boundingBox();
  expect(Math.abs(after.x - before.x)).toBeLessThan(1);
  expect(Math.abs(after.y - before.y)).toBeLessThan(1);
  await openCatalog.click();
  const catalog = page.locator('[data-workspace-page="catalog"]');
  const modelsTile = catalog.locator('li[data-app="system_agent/models"] > button').first();
  await expect(catalog).toHaveAttribute("data-pane", "right");
  await modelsTile.focus();
  await page.keyboard.press("Enter");
  const models = page.locator('[data-workspace-page="app:system_agent/models"]');
  await expect(models).toHaveAttribute("data-pane", "right");
  await expect(models.getByRole("heading").first()).toBeVisible();
  await expect(chat).toHaveAttribute("data-pane", "left");
  await expect(composer).toHaveValue("Keep my notes while browsing");
  await expect(chat.getByText("outline.txt", { exact: true })).toBeVisible();
  await page.goBack();
  await expect(modelsTile).toBeVisible();
  await expect(catalog).toHaveAttribute("data-pane", "right");
  await page
    .getByRole("complementary")
    .getByRole("link", { name: /^App Center/ })
    .click();
  await expect(catalog).toHaveAttribute("data-pane", "full");
  await expect(page).toHaveURL(/\/apps$/);
  await modelsTile.click();
  await expect(models).toHaveAttribute("data-pane", "full");
});

// A shorter viewport makes the menu scroll while the keyboard is on its last shortcut. The same
// action stays focused and visible at every size.
test("the focused Session shortcut follows the available space", async ({ page }) => {
  const session = await seed(page, "resizedshortcuts", "en");
  await page.setViewportSize({ width: 390, height: 1100 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openTwice(page, "/chat/" + session.sessionId);
  const chat = page.locator('[data-workspace-page="chat:' + session.sessionId + '"]');
  await expect(chat.getByRole("button", { name: "Change to 175k" })).toBeVisible();
  const shortcuts = await shortcutsButton(chat);
  await shortcuts.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("dock-launcher-fan").locator(":focus")).toBeVisible();
  await page.keyboard.press("End");
  const last = page.getByTestId("dock-launcher-hide");
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await page.setViewportSize({ width: 390, height: 620 });
  await expect(last).toHaveText("Hide launcher");
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await page.setViewportSize({ width: 844, height: 900 });
  await expect(last).toHaveText("Hide launcher");
  await expect(last).toBeFocused();
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await page.keyboard.press("Escape");
  await expect(shortcuts).toBeFocused();
  await expect(last).toBeHidden();
});

// With the context-window notice and draft still on screen, the transcript can collapse
// entirely. A real tap on the last row must work both after rotation and on a fresh open.
test.describe("Shortcuts in a short Session", () => {
  test.use({ hasTouch: true });
  for (const startHeight of [1100, 300]) {
    test(`a tap chooses the last shortcut after opening at ${startHeight}px`, async ({ page }) => {
      const session = await seed(page, "touchshortcuts" + startHeight, "en");
      await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true });
      await page.setViewportSize({ width: 390, height: startHeight });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await openTwice(page, "/chat/" + session.sessionId);
      const chat = page.locator('[data-workspace-page="chat:' + session.sessionId + '"]');
      const notice = chat.getByRole("button", { name: "Change to 175k" });
      await expect(notice).toBeVisible();
      const composer = chat.locator('[data-slot="composer"] textarea').first();
      await composer.fill("Keep this draft");
      if (startHeight === 300) {
        // The notice and the draft leave no room for the button. It steps aside, and is back once
        // the notice is put away.
        const ball = chat.locator(
          '[data-slot="floating-ball-trigger"], [data-slot="floating-ball-handle"]',
        );
        await expect(ball.filter({ visible: true })).toHaveCount(0);
        await chat.getByRole("button", { name: "Dismiss", exact: true }).tap();
        await expect(notice).toHaveCount(0);
      }
      const shortcuts = await shortcutsButton(chat);
      await shortcuts.tap();
      const list = page.getByTestId("dock-launcher-fan");
      const last = list.getByRole("menuitem", { name: "Hide launcher", exact: true });
      await expect(last).toBeVisible();
      if (startHeight === 300) {
        // Too low for all of its rows: the list scrolls under a finger.
        const box = await list.boundingBox();
        const x = box.x + box.width / 2;
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x, y: box.y + box.height * 0.8 }],
        });
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: box.y + box.height * 0.2 }],
        });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await expect.poll(() => list.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
        await cdp.detach();
      }
      await page.keyboard.press("End");
      await page.setViewportSize({ width: 390, height: 300 });
      await expect(last).toHaveText("Hide launcher");
      await expect(last).toBeFocused();
      await expect(last).toBeInViewport({ ratio: 0.99 });
      const box = await last.boundingBox();
      await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
      await expect(shortcuts).toBeHidden();
      if (startHeight === 1100) await expect(notice).toBeVisible();
      await expect(composer).toHaveValue("Keep this draft");
    });
  }
});

for (const lang of ["en", "zh"]) {
  test(`the right dock and Shortcuts offer the same actions and keep the narrow catalog usable in ${lang}`, async ({
    page,
  }) => {
    const session = await seed(page, "dock_actions_" + lang, lang);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto("/chat/" + session.sessionId);
    const chat = page.locator('[data-workspace-page="chat:' + session.sessionId + '"]');
    const composer = chat.locator('[data-slot="composer"] textarea').first();
    await composer.fill("Draft from the original Session");
    await chat
      .getByRole("button", { name: lang === "en" ? "Shortcuts" : "快捷方式", exact: true })
      .click();
    const fan = page.locator(
      '[data-testid^="dock-launcher-open-"],[data-testid="dock-launcher-hide"]',
    );
    const labels = (node) =>
      node.evaluateAll((rows) =>
        rows.map((row) => row.getAttribute("aria-label") || row.textContent.trim()),
      );
    await expect(fan.first()).toBeVisible();
    // The ball's own "hide launcher" row is not a "+" menu choice.
    const choices = (await labels(fan)).slice(0, -1);
    await expect(page.getByTestId("dock-launcher-hide")).toHaveCount(1);
    const launch = page.getByTestId("dock-launcher-open-app-center");
    await launch.focus();
    await page.keyboard.press("Enter");
    const catalog = page.locator('[data-workspace-page="catalog"][data-pane="right"]');
    const models = catalog.locator('li[data-app="system_agent/models"] > button').first();
    await expect(models).toBeVisible();
    const handle = chat.getByTestId("dock-resizer").filter({ visible: true }).first();
    // The dock is still opening: its divider stands once two frames find it in one place. (The
    // strip that takes the pointer there is the page's own, `data-dock-edge`, over the divider.)
    let box = null;
    await expect
      .poll(async () => {
        const before = box?.x;
        box = await handle.boundingBox();
        return box?.x === before;
      })
      .toBe(true);
    // Halfway down, under the notice a new account has over the page's top.
    const middle = box.y + box.height / 2;
    await page.mouse.move(box.x + box.width / 2, middle);
    await page.mouse.down();
    await page.mouse.move(box.x + 245, middle, { steps: 10 });
    await page.mouse.up();
    const scroller = catalog.locator("[data-app-center-scroll]");
    await expect.poll(() => scroller.evaluate((el) => el.clientWidth)).toBeLessThan(380);
    expect(await scroller.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    await expect(models).toBeInViewport({ ratio: 1 });
    const actions = catalog.getByRole("button", {
      name: lang === "en" ? "More actions" : "更多操作",
      exact: true,
    });
    await actions.focus();
    await page.keyboard.press("Enter");
    const more = page.getByRole("dialog", { name: lang === "en" ? "More actions" : "更多操作" });
    await expect(more).toBeVisible();
    // On the header's row while its word fits there, in the menu otherwise: in one of the two.
    const group = { name: lang === "en" ? "New group" : "新建分组", exact: true };
    await expect(
      catalog
        .getByRole("button", { ...group, includeHidden: true })
        .filter({ visible: true })
        .or(more.getByRole("button", group)),
    ).toHaveCount(1);
    const starts = await more
      .getByRole("button")
      .evaluateAll((rows) => rows.map((row) => row.firstElementChild.getBoundingClientRect().left));
    expect(new Set(starts.map(Math.round)).size, "the menu's rows start at one line").toBe(1);
    await page.keyboard.press("Escape");
    await expect(more).toHaveCount(0);
    const add = chat.getByTestId("dock-add").filter({ visible: true }).first();
    await add.click();
    const rows = page.getByRole("menu").locator('[data-testid^="dock-add-"]');
    await expect(rows.first()).toBeVisible();
    expect(await labels(rows)).toEqual(choices);
    await expect(page.getByTestId("dock-add-hide")).toHaveCount(0);
    await rows.first().focus();
    await page.keyboard.press("Enter");
    await expect(models).toBeVisible();
    const contributed = catalog.locator('li[data-app="default_agent/slides"] > button').first();
    await contributed.click();
    const frame = page.locator('[data-workspace-page^="app:"][data-pane="right"] iframe').first();
    await expect(frame).toBeVisible();
    // The App's own page, not the empty one its frame begins with.
    const title = frame.contentFrame().getByRole("heading", { level: 1 });
    await expect(title.filter({ visible: true }).first()).toBeVisible();
    const appBody = frame.contentFrame().locator("body");
    await appBody.evaluate((body) => {
      body.dataset.resizeCheck = "kept";
    });
    const location = page.url();
    const divider = chat.locator('[data-testid="dock-resizer"][aria-orientation="vertical"]');
    const dividerBox = await divider.boundingBox();
    await page.mouse.move(
      dividerBox.x + dividerBox.width / 2,
      dividerBox.y + dividerBox.height / 2,
    );
    await page.mouse.down();
    await page.mouse.move(1, dividerBox.y + dividerBox.height / 2, { steps: 6 });
    await page.mouse.move(dividerBox.x + 32, dividerBox.y + dividerBox.height / 2, { steps: 6 });
    await page.mouse.up();
    await expect(appBody).toHaveAttribute("data-resize-check", "kept");
    await expect(chat.locator('[data-position="right"][data-fullscreen]')).toHaveCount(0);
    expect(page.url()).toBe(location);
    await expect(composer).toHaveValue("Draft from the original Session");
    await add.click();
    await page.getByTestId("dock-add-app-center").click();
    await expect(models).toBeVisible();
    await expect(chat).toHaveAttribute("data-pane", "left");
  });
}

test("a page's search and buttons share one line in a panel with room for them, and stay in its header without", async ({
  page,
}) => {
  const { sessionId } = await seed(page, "panelheader", "en");
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/chat/" + sessionId);
  await (await shortcutsButton(page.locator('[data-workspace-page^="chat:"]'))).click();
  await page.getByTestId("dock-launcher-open-app-center").click();
  const catalog = page.locator('[data-workspace-page="catalog"]');
  // On the right the panel is narrow: the search has a line of its own, and every button stays.
  await expect(catalog.getByRole("button", { name: "New group", exact: true })).toBeVisible();
  await expect(catalog.getByRole("button", { name: "Create with AI", exact: true })).toBeVisible();
  await moveDock(page);
  await expect(catalog.getByRole("button", { name: "New group", exact: true })).toBeVisible();
  // How far below the title's line each control stands. The page's own header holds its h1: what
  // Models has open beside its list, a provider, has a header of its own with an h2.
  const lines = (at) =>
    at.locator('[data-slot="page-header"]:has(h1)').evaluate((header) => {
      const middle = (el) => {
        const { top, bottom } = el.getBoundingClientRect();
        return (top + bottom) / 2;
      };
      const title = middle(header.querySelector("h1"));
      return [...header.querySelectorAll("input, button")]
        .filter((el) => el.checkVisibility({ visibilityProperty: true }))
        .map((el) => Math.round((middle(el) - title) / 4));
    });
  await expect.poll(async () => new Set(await lines(catalog))).toEqual(new Set([0]));

  // A panel that gets narrower changes its header once: from one line to all of it under the title.
  const heights = [];
  for (let width = 1440; width >= 900; width -= 6) {
    await page.setViewportSize({ width, height: 900 });
    heights.push(
      await catalog.locator('[data-slot="page-header"]').evaluate(
        (header) =>
          new Promise((done) => {
            requestAnimationFrame(() => requestAnimationFrame(() => done(header.offsetHeight)));
          }),
      ),
    );
  }
  expect(heights.filter((height, i) => i > 0 && height !== heights[i - 1])).toHaveLength(1);
  await page.setViewportSize({ width: 1440, height: 900 });

  // Models has a search beside its buttons.
  await catalog.locator('li[data-app="system_agent/models"] > button').first().click();
  const models = page.locator('[data-workspace-page="app:system_agent/models"]');
  await expect(models.locator('[data-slot="page-header"] input')).toBeVisible();
  await expect.poll(async () => new Set(await lines(models))).toEqual(new Set([0]));

  // With less room they stay in the header.
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(models.locator('[data-slot="page-header"] input')).toBeVisible();
  await expect(models.getByRole("button", { name: "Add provider", exact: true })).toBeVisible();
});

// Two Sessions can keep their own Browser Dock. Opening and revisiting the resource
// directories should give each directory one global row throughout those switches.
test("only an opened resource directory appears in Apps when two Sessions use Browser", async ({
  page,
}) => {
  const first = await seed(page, ADMIN_ID, "en");
  const created = await page.request.post(
    "/api/projects/" + first.projectId + "/agents/default_agent/sessions",
    { data: {} },
  );
  await expect(created).toBeOK();
  const { session: second } = await created.json();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/chat/" + first.sessionId);
  const sidebar = page.getByRole("navigation", { name: "Apps", exact: true });
  const appRows = sidebar.locator("[data-app-row]");
  const browser = "builtin-browser";
  const tab = (session) =>
    page.locator(
      '[data-testid="dock-tab"][data-tab-id^=":app:session-tool/' +
        browser +
        '/"][data-tab-id$="/' +
        session.sessionId +
        '"]:visible',
    );
  const sessionRow = (session) =>
    page.locator('button[data-session-id="' + session.sessionId + '"]:visible');
  const shortcuts = page.getByRole("button", { name: "Shortcuts", exact: true });
  await shortcuts.click();
  await page.getByTestId("dock-launcher-open-" + browser).click();
  await expect(tab(first)).toBeVisible();
  await sessionRow(second).click();
  await shortcuts.click();
  await page.getByTestId("dock-launcher-open-workspace").click();
  // The "+" moves while the dock slides in, and a press that lands on it then can be released
  // beside it: no click, no menu. Its box alone cannot tell, since it also stands still before the
  // slide begins, outside the window. So: wholly in view, and nothing of the dock moving any more.
  const add = page.getByTestId("dock-add").filter({ visible: true });
  await expect(add).toBeInViewport({ ratio: 1 });
  await add.evaluate((el) =>
    Promise.allSettled(
      el
        .closest('[data-testid="dock"]')
        .getAnimations({ subtree: true })
        .map((a) => a.finished),
    ),
  );
  await add.click();
  await page.getByTestId("dock-add-" + browser).click();
  await expect(tab(second)).toBeVisible();
  const browserAddress = page.url();
  await expect(appRows).toHaveCount(0);

  const catalog = page.getByRole("complementary").getByRole("link", { name: /^App Center/ });
  for (const [index, kind] of [browser, "terminal"].entries()) {
    await catalog.click();
    const key = "system_agent/session-tools-" + kind;
    await page
      .locator('li[data-app="' + key + '"] > button')
      .first()
      .click();
    await expect(sidebar.locator('[data-app-row="' + key + '"]')).toBeVisible();
    await expect(appRows).toHaveCount(index + 1);
  }
  for (const session of [first, second, first]) {
    await sessionRow(session).click();
    await expect(tab(session)).toBeVisible();
    await expect(appRows).toHaveCount(2);
  }
  await tab(first).locator('xpath=../*[@data-slot="dock-tab-close"]').click();
  await expect(appRows).toHaveCount(2);
  await sessionRow(second).click();
  await expect(tab(second)).toBeVisible();
  await page.goto(browserAddress);
  await expect(tab(second)).toBeVisible();
  await page.reload();
  await expect(tab(second)).toBeVisible();
  await expect(appRows).toHaveCount(0);
});
