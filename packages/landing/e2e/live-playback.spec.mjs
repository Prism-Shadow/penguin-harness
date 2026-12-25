/**
 * The homepage plays a single evolution round when its frame comes into view: the request is
 * sent, then the default Agent's Self-Evolution Workbench (the pinned package's page, in a frame
 * of its own inside the app) opens the round's Benchmark, and the app is dragged from the sidebar
 * onto the conversation's right dock, so that both end side by side. A phone, which has no right
 * dock, ends on the curve. At its end the app stays as it is and the button offers Play again,
 * also when a step of the walkthrough is no longer there. Stopping restores a new chat, and
 * reduced motion waits for Play. Setup prompts stay out of the walkthrough. The AMSP player has independent pause and resume controls.
 */
import { test, expect } from "@playwright/test";

const composer = '[data-slot="composer"] textarea';
/** The workbench's page frame inside the app, wherever it is shown. */
const WORKBENCH = 'iframe[src*="/workbenches/benchmark/ui/"]';
/** The workbench's page shown under `root` (the app's frame, or one of its panes). */
const workbenchPage = (root) => root.locator(`${WORKBENCH}:visible`).first().contentFrame();

async function openHero(page, lang = "zh", useVirtualClock = true) {
  await page.addInitScript((lang) => {
    localStorage.setItem("penguin-site.lang", lang);
    localStorage.setItem("penguin-site.theme", "light");
  }, lang);
  if (useVirtualClock) await page.clock.install({ time: new Date("2026-10-28T00:00:00Z") });
  await page.goto("/");
  await page
    .getByRole("button", { name: /^(Play demo|Stop demo|播放演示|停止演示)$/ })
    .scrollIntoViewIfNeeded();
  const iframe = page.locator('iframe[src*="fresh=1"]');
  await iframe.scrollIntoViewIfNeeded();
  const frame = iframe.contentFrame();
  await expect(frame.locator(composer)).toBeVisible();
  // Keep the controls and the app in view together; an offscreen walkthrough waits on visibility.
  await iframe
    .locator("xpath=../..")
    .locator(":scope > div")
    .first()
    .evaluate((bar) =>
      window.scrollTo({
        top: bar.getBoundingClientRect().top + scrollY - 120,
        behavior: "instant",
      }),
    );
  return { iframe, frame };
}

/**
 * Runs the page's clock on until `done`. The app's pages load in real time, so each step leaves
 * them some: a clock racing ahead would run out the walkthrough's patience with a page.
 */
async function playUntil(page, done, step = 500, limit = 300) {
  for (let count = 0; count < limit && !(await done()); count++) {
    await page.clock.runFor(step);
    await page.waitForTimeout(Math.min(step / 5, 100));
  }
}

const LANGUAGES = {
  en: { play: "Play demo", stop: "Stop demo", benchmark: "Docs QA v1" },
  zh: { play: "播放演示", stop: "停止演示", benchmark: "文档问答 v1" },
};

for (const [lang, device] of [
  ["en", "desktop"],
  ["zh", "desktop"],
  ["en", "phone"],
  ["zh", "phone"],
]) {
  test(`plays a single evolution round to its end, and again (${lang}, ${device})`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    if (device === "phone") await page.setViewportSize({ width: 390, height: 844 });
    const words = LANGUAGES[lang];
    const play = page.getByRole("button", { name: words.play, exact: true });
    const stop = page.getByRole("button", { name: words.stop, exact: true });
    const { frame } = await openHero(page, lang);
    const guide = frame.getByRole("dialog", {
      name: lang === "en" ? "Connect a model provider first" : "先连接一个模型供应商",
    });
    const passwordNotice = frame.getByText(
      lang === "en" ? /this account is using its initial password/i : /当前账号正在使用初始密码/,
    );
    await expect(frame.locator(composer)).not.toHaveValue("");
    await expect(stop).toBeVisible();
    await expect(guide).toHaveCount(0);
    await expect(passwordNotice).toHaveCount(0);

    await playUntil(page, () => play.isVisible());
    await expect(play).toBeVisible();
    const last = device === "phone" ? frame : frame.locator('[data-pane="right"]');
    await expect(
      workbenchPage(last).getByRole("heading", { name: words.benchmark, exact: true }),
    ).toBeVisible();
    await expect(workbenchPage(last).locator("svg.ui-chart:visible").first()).toBeVisible();
    await expect(frame.locator('[data-pane="left"] [data-slot="composer"]')).toHaveCount(
      device === "phone" ? 0 : 1,
    );
    await expect(frame.getByTestId("session-app-drop-preview")).toHaveCount(0);

    await play.click();
    await expect(stop).toBeVisible();
    await expect(frame.locator('[data-pane="right"]')).toHaveCount(0);
    await expect(frame.locator(composer)).not.toHaveValue("");
    await stop.click();
    await expect(play).toBeVisible();
    await expect(frame.locator(composer)).toHaveValue("");
    await expect(guide).toHaveCount(0);
    await expect(passwordNotice).toHaveCount(0);
  });
}

// What the walkthrough reaches for, taken away: an app without it must not leave the demo running.
for (const [step, missing] of [
  ["the App Center's workbench", 'li[data-app="default_agent/benchmark"]'],
  ["the workbench's page", WORKBENCH],
  ["the running app's sidebar row", '[data-app-row="default_agent/benchmark"]'],
  ["the conversation's dock", "[data-dock-row]"],
]) {
  test(`ends and offers Play again without ${step}`, async ({ page }) => {
    test.setTimeout(120_000);
    const { frame } = await openHero(page, "en");
    // The dock is part of the conversation the round plays in: it goes once the workbench is open.
    if (missing === "[data-dock-row]")
      await playUntil(page, () => frame.locator(`${WORKBENCH}:visible`).first().isVisible());
    await frame.locator("head").evaluate((head, selector) => {
      const style = document.createElement("style");
      style.textContent = `${selector} { display: none !important; }`;
      head.append(style);
    }, missing);
    const play = page.getByRole("button", { name: "Play demo", exact: true });
    await expect(play).toHaveCount(0);
    await playUntil(page, () => play.isVisible());
    await expect(play).toBeVisible();
    await expect(frame.locator('[data-pane="right"]')).toHaveCount(0);
    await expect(frame.getByTestId("session-app-drop-preview")).toHaveCount(0);
  });
}

test("the desktop walkthrough finishes with its conversation beside the score curve in real time", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const { frame } = await openHero(page, "en", false);
  const conversation = frame.locator('[data-pane="left"] [data-slot="composer"] textarea');
  const benchmark = workbenchPage(frame.locator('[data-pane="right"]'));
  await expect(benchmark.getByRole("heading", { name: "Docs QA v1", exact: true })).toBeVisible({
    timeout: 45_000,
  });
  await expect(benchmark.getByText("Score over time", { exact: true })).toBeVisible();
  await expect(conversation).toBeVisible();
  const plot = benchmark.locator("svg.ui-chart:visible").first();
  await expect(plot).toBeVisible();
  await expect
    .poll(() =>
      plot.evaluate(
        (svg) =>
          new Promise((resolve) => {
            const observer = new IntersectionObserver(
              ([entry]) => {
                observer.disconnect();
                resolve(entry.intersectionRatio);
              },
              { root: svg.ownerDocument.documentElement },
            );
            observer.observe(svg);
          }),
      ),
    )
    .toBeGreaterThan(0.99);
  const [inputBox, plotBox] = await Promise.all([conversation.boundingBox(), plot.boundingBox()]);
  expect(inputBox.x + inputBox.width).toBeLessThanOrEqual(plotBox.x + 1);
});

test("the live homepage preview uses the new chat header and shortcut strip", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { frame } = await openHero(page, "en");
  await expect(
    frame.getByText("Create your first self-evolving Harness OS.", { exact: true }),
  ).toBeVisible();
  await expect(frame.locator('[data-slot="counts"]')).toHaveCount(0);
  await expect(frame.locator('[data-slot="examples"]')).toBeVisible();
  await expect(frame.locator('[data-slot="version"]')).toContainText(
    /v[\d.]+ · Last updated \w+ \d+/,
  );
  expect(await frame.locator(composer).evaluate((el) => getComputedStyle(el).resize)).toBe("none");
});

for (const lang of ["en", "zh"]) {
  test(`the homepage keeps the App Center and skips setup prompts (${lang})`, async ({ page }) => {
    const { frame } = await openHero(page, lang);
    await expect(frame.getByRole("dialog")).toHaveCount(0);
    await frame
      .getByRole("link", { name: lang === "en" ? /^App Center(?: ·|$)/ : /^应用中心(?: ·|$)/ })
      .click();
    await expect(frame.locator('li[data-app="default_agent/slides"]')).toBeVisible();
  });
}

test("opens the installed workbenches without navigating away from the homepage", async ({
  page,
}) => {
  const { frame } = await openHero(page, "en");
  await page.clock.resume();
  const catalog = frame.getByRole("link", { name: /^App Center(?: ·|$)/ }).first();
  await catalog.click();
  for (const id of [
    "default_agent/benchmark",
    "default_agent/slides",
    "default_agent/images",
    "penguin_support/support",
  ]) {
    const app = id.split("/")[1];
    await frame.locator('li[data-app="' + id + '"] > button').click();
    const workbench = frame
      .locator('iframe[src*="/demo-workbenches/api/"][src*="/workbenches/' + app + '/ui/"]:visible')
      .contentFrame();
    if (app === "benchmark") {
      await expect(workbench.getByText("Example Benchmark", { exact: true })).toBeVisible();
    } else if (app === "slides") {
      await workbench.locator("[data-open-deck]").first().click();
      const editor = workbench.locator("iframe#editor").contentFrame();
      await expect
        .poll(() => editor.locator("body").evaluate(() => window.bento?.read()?.slides?.length))
        .toBe(4);
    } else if (app === "images") {
      const image = workbench.locator("#stage img");
      await expect
        .poll(() => image.evaluate((el) => el.complete && el.naturalWidth))
        .toBeGreaterThan(0);
      await workbench.locator("#ideas button").first().click();
      await expect(workbench.locator("#prompt")).not.toHaveValue("");
    } else {
      await workbench.locator("[data-ticket]").first().click();
      await expect(workbench.locator("#messages")).toContainText("sidebar");
    }
    await expect(page.getByRole("button", { name: "Play demo", exact: true })).toBeVisible();
    await catalog.click();
    await expect(frame.locator('li[data-app="' + id + '"]')).toBeVisible();
  }
  await expect(page).toHaveURL(/\/$/);
});

test("keeps the visitor's draft on keyboard takeover and replays only on request", async ({
  page,
}) => {
  const { frame, iframe } = await openHero(page, "en");
  const play = page.getByRole("button", { name: "Play demo", exact: true });
  const stop = page.getByRole("button", { name: "Stop demo", exact: true });
  const draft = frame.locator(composer);
  await expect(draft).not.toHaveValue("");
  // An unrelated message, a synthetic click and a hover cannot take the demo over.
  await page.evaluate(() =>
    window.postMessage("penguin:homepage-demo-taken-over", location.origin),
  );
  await draft.evaluate((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await draft.hover();
  await expect(stop).toBeVisible();
  // Focus the document via plain content, then enter text without clicking the control.
  await frame.getByRole("heading", { name: "PenguinHarness", exact: true }).click();
  await draft.focus();
  await page.keyboard.type("A visitor's draft");
  await expect(play).toBeVisible();
  await expect(draft).toBeFocused();
  const typed = await draft.inputValue();
  expect(typed).toContain("A visitor's draft");
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await page.clock.runFor(1000);
  await iframe.scrollIntoViewIfNeeded();
  await page.clock.fastForward(60_000);
  await expect(draft).toHaveValue(typed);
  await play.click();
  await expect(stop).toBeVisible();
  await expect(draft).not.toHaveValue(typed);
  await expect(draft).not.toHaveValue("");
});

test("selecting the scripted draft from the keyboard preserves the visitor's selection", async ({
  page,
}) => {
  const { frame } = await openHero(page, "en");
  const draft = frame.locator(composer);
  await expect(draft).not.toHaveValue("");
  await frame.getByRole("heading", { name: "PenguinHarness", exact: true }).click();
  await draft.focus();
  await page.keyboard.press("Control");
  await expect(page.getByRole("button", { name: "Stop demo", exact: true })).toBeVisible();
  await draft.press("ControlOrMeta+a");
  const selection = () =>
    draft.evaluate((field) => ({
      text: field.value,
      start: field.selectionStart,
      end: field.selectionEnd,
    }));
  const selected = await selection();
  expect(selected.text.length).toBeGreaterThan(0);
  expect(selected).toMatchObject({ start: 0, end: selected.text.length });
  await expect(page.getByRole("button", { name: "Play demo", exact: true })).toBeVisible();
  await page.clock.fastForward(60_000);
  expect(await selection()).toEqual(selected);
});

test("a keyboard-activated navigation link keeps its destination while the scripted reply stops", async ({
  page,
}) => {
  const { frame } = await openHero(page, "en");
  const stop = frame.getByRole("button", { name: "Stop", exact: true });
  for (let step = 0; step < 12 && !(await stop.first().isVisible()); step++)
    await page.clock.runFor(500);
  await expect(stop.first()).toBeVisible();
  const apps = frame.locator('a[href="/apps"]:visible').first();
  await frame.locator("main").click({ position: { x: 2, y: 2 } });
  await apps.focus();
  await apps.press("Enter");
  await expect(page.getByRole("button", { name: "Play demo", exact: true })).toBeVisible();
  const tile = frame.locator('li[data-app="default_agent/benchmark"] > button');
  await expect(tile).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect(tile).toBeVisible();
  await expect(frame.locator(WORKBENCH)).toHaveCount(0);
});

test("taking over the dock preview releases the scripted drag", async ({ page }) => {
  const { frame } = await openHero(page, "en");
  await page.clock.pauseAt(await page.evaluate(() => new Date(Date.now() + 250).toISOString()));
  const results = frame.locator('[data-workspace-page^="chat:"][data-pane] table:visible').first();
  for (let step = 0; step < 140 && !(await results.isVisible()); step++)
    await page.clock.runFor(450);
  await expect(results).toBeVisible();
  const tile = frame.locator('li[data-app="default_agent/benchmark"] > button:visible');
  await playUntil(page, () => tile.isVisible(), 30, 150);
  await expect(tile).toBeVisible();
  const preview = frame.getByTestId("session-app-drop-preview");
  await playUntil(page, () => preview.isVisible(), 60, 200);
  await expect(preview).toBeVisible();
  const apps = frame.locator('a[href="/apps"]:visible').first();
  await apps.click();
  await expect(page.getByRole("button", { name: "Play demo", exact: true })).toBeVisible();
  await page.clock.fastForward(1500);
  await expect(tile).toBeVisible();
  await expect(frame.locator("[data-page-viewport]")).not.toHaveClass(/pointer-events-none/);
  await expect(preview).toHaveCount(0);
});

test.describe("starting the demo on a touchscreen", () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  test("a swipe leaves playback alone and tapping the composer keeps the same page", async ({
    page,
  }) => {
    const { iframe, frame } = await openHero(page, "en");
    const stop = page.getByRole("button", { name: "Stop demo", exact: true });
    const draft = frame.locator(composer);
    await expect(draft).toBeVisible();
    await iframe.scrollIntoViewIfNeeded();
    await page.clock.pauseAt(await page.evaluate(() => new Date(Date.now() + 50).toISOString()));
    const scrollEnd = page.evaluate(
      () =>
        new Promise((resolve) =>
          document.addEventListener("scrollend", () => resolve(), { capture: true, once: true }),
        ),
    );
    const box = await iframe.boundingBox();
    const touch = await page.context().newCDPSession(page);
    const x = Math.round(box.x + box.width / 2);
    const y = Math.round(box.y + box.height / 2);
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
    await touch.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x, y: y - 70 }],
    });
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await touch.detach();
    await scrollEnd;
    await expect(stop).toBeVisible();
    // A swipe can leave the scaled input behind the site's sticky header. Tap a point that
    // actually hits the composer in the guest and its iframe in the outer page.
    const composerPoint = () =>
      iframe.evaluate((guest, selector) => {
        const doc = guest.contentDocument;
        const input = doc.querySelector(selector);
        const field = input.getBoundingClientRect();
        const insideX = field.left + field.width / 2;
        const insideY = field.top + field.height / 2;
        const frame = guest.getBoundingClientRect();
        const x = frame.left + (insideX * frame.width) / guest.clientWidth;
        const y = frame.top + (insideY * frame.height) / guest.clientHeight;
        return {
          x,
          y,
          visible:
            document.elementFromPoint(x, y) === guest &&
            doc.elementFromPoint(insideX, insideY) === input,
        };
      }, composer);
    const target = await composerPoint();
    await page.evaluate(
      (y) => scrollBy({ top: y - innerHeight / 2, behavior: "instant" }),
      target.y,
    );
    await expect.poll(async () => (await composerPoint()).visible).toBe(true);
    const { x: tapX, y: tapY } = await composerPoint();
    await page.touchscreen.tap(tapX, tapY);
    // Chromium delivers the compatibility click after the touch sequence.
    await page.clock.runFor(500);
    await expect(page.getByRole("button", { name: "Play demo", exact: true })).toBeVisible();
    await expect(draft).toBeFocused();
    await draft.fill("Touch draft");
    await page.clock.fastForward(60_000);
    await expect(draft).toHaveValue("Touch draft");
  });

  for (const reducedMotion of ["no-preference", "reduce"]) {
    test(`reveals the demo on the first tap (${reducedMotion})`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "en"));
      await page.goto("/");
      const play = page.getByRole("button", { name: "Play demo", exact: true });
      const stop = page.getByRole("button", { name: "Stop demo", exact: true });
      const iframe = page.locator('iframe[src*="fresh=1"]');
      if (reducedMotion === "no-preference") {
        await stop.tap();
        await expect(iframe.contentFrame().locator(composer)).toHaveValue("");
      }
      // A reader can reach Play at the bottom edge before any of the app has come into view.
      await play.evaluate((el) =>
        window.scrollTo({
          top: scrollY + el.getBoundingClientRect().bottom - innerHeight + 1,
          behavior: "instant",
        }),
      );
      const visibleFraction = () =>
        iframe.evaluate((el) => {
          const rect = el.getBoundingClientRect();
          const visible = Math.max(0, Math.min(innerHeight, rect.bottom) - Math.max(0, rect.top));
          return visible / rect.height;
        });
      // With the gallery immediately below the compact heading, the page can already be
      // scrolled to the top before the toolbar reaches the bottom edge.
      if ((await page.evaluate(() => scrollY)) > 0) expect(await visibleFraction()).toBe(0);
      await play.tap();
      await expect.poll(visibleFraction).toBeGreaterThan(0.5);
      await expect(stop).toBeInViewport({ ratio: 1 });
      await expect(iframe.contentFrame().locator(composer)).not.toHaveValue("");
      await stop.tap();
      await expect(iframe.contentFrame().locator(composer)).toHaveValue("");
      await expect(iframe.contentFrame().getByRole("dialog")).toHaveCount(0);
    });
  }
});

test("waits for explicit playback with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const { frame } = await openHero(page);
  await page.clock.fastForward(30_000);
  await expect(frame.locator(composer)).toHaveValue("");
  await page.getByRole("button", { name: "播放演示", exact: true }).click();
  await expect(frame.locator(composer)).not.toHaveValue("");
  await page.getByRole("button", { name: "停止演示", exact: true }).click();
  await expect(frame.locator(composer)).toHaveValue("");
});

test("pauses and resumes the AMSP stream with the shared control", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("penguin-site.lang", "zh"));
  await page.clock.install({ time: new Date("2026-10-28T00:00:00Z") });
  await page.goto("/amsp");
  const pause = page.getByRole("button", { name: "暂停", exact: true });
  await pause.scrollIntoViewIfNeeded();
  await page.clock.runFor(1200);
  await pause.click();
  const stream = page.locator('[role="tabpanel"] ol:visible');
  const before = await stream.allTextContents();
  await page.clock.fastForward(15_000);
  expect(await stream.allTextContents()).toEqual(before);
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await page.clock.runFor(1200);
  expect(await stream.allTextContents()).not.toEqual(before);
});
