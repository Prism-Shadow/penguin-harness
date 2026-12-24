/**
 * The sidebar folds while a reply is being written out.
 *
 * - Given a reply that grows by a paragraph every 50 ms, read at its end at 1440 and at 820 px, when
 *   the sidebar folds, unfolds, or folds and is turned back halfway, then in every frame its
 *   paragraphs stand at one edge, also those that came on the way, none lies over the next, no hole
 *   opens between two, and the text ends where it ended.
 * - And none of the text is cut off at the edge of the column it is on its way to.
 * - And scrolled up, the text on screen goes to its place the same way: at 1440 px, where its lines
 *   stay the same, no paragraph moves up or down at all.
 * - And in every frame the page is cut at the card's edge, also when it is so busy that its text gets
 *   its place long after the card: nothing of it lies over the sidebar.
 * - And with the reply finished, a reader further up has the same text at the same height again once
 *   the sidebar is back, however soon it turned.
 *
 * Every painted frame is read between its layout and its paint: an observer made in the frame's own
 * callback runs behind the app's.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { foldSidebar } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const SCROLLER = '[data-pane] [data-slot="message-scroller-viewport"]';
/** Sub-pixel layout. */
const STILL = 1.5;

/** Presses the sidebar's button, once more after `backAfter` ms if given, and reads every frame. */
function film({ scroller, backAfter }) {
  const view = document.querySelector(scroller);
  const shell = document.querySelector(".ui-shell");
  const press = () => document.querySelector('[data-slot="window-nav"] button').click();
  const read = () => {
    const window = view.getBoundingClientRect();
    const found = [];
    for (const el of view.querySelectorAll('[data-slot="markdown"] > p')) {
      const { top, bottom } = el.getBoundingClientRect();
      if (bottom < window.top || top > window.bottom) continue;
      const lines = document.createRange();
      lines.selectNodeContents(el);
      const { clipPath, lineHeight } = getComputedStyle(el);
      // Lines that the ones under it have made no room for yet are cut away.
      const cut = Number(/^inset\(\S+ \S+ ([\d.]+)px/.exec(clipPath)?.[1] ?? 0);
      found.push({
        name: /^Paragraph \d+/.exec(el.textContent)?.[0] ?? "",
        left: lines.getBoundingClientRect().left,
        top,
        end: bottom - cut,
        line: parseFloat(lineHeight),
      });
    }
    return found;
  };
  return new Promise((done) => {
    const frames = [];
    let folded = 0;
    let since = 0;
    const frame = () => {
      const behind = new ResizeObserver(() => {
        behind.disconnect();
        frames.push(read());
        folded = shell.hasAttribute("data-folding") ? 0 : folded + 1;
        if (folded === 0) since = performance.now();
        // A second is enough where a frame takes one: the reply goes on, and each takes longer.
        if (folded > 20 || (folded > 3 && since > 0 && performance.now() - since > 1000))
          done(frames);
        else requestAnimationFrame(frame);
      });
      behind.observe(shell);
    };
    requestAnimationFrame(() => {
      frame();
      setTimeout(press, 50);
      if (backAfter) setTimeout(press, 50 + backAfter);
    });
  });
}

/** Signs in and points the Project at the mock model; answers the Project's address. */
async function setUp(page, width) {
  await page.setViewportSize({ width, height: 860 });
  await provisionAndLogin(page.request, "foldwriter", "password123");
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 1e6 };
  const put = await page.request.put(`${project}/models`, {
    data: { defaultModel: MODEL, models: [model] },
  });
  expect(put.ok(), "put models").toBeTruthy();
  return project;
}

/**
 * Opens a new conversation beside the sidebar and has a reply written into it, which goes on until
 * the returned function is called: a slow machine takes longer to the fold than any fixed reply.
 */
async function startWriting(page, project, folded, prompt = "scroll bounce test without an end") {
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all" },
  });
  const { session } = await made.json();
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  const box = page.locator('[data-pane] [data-slot="composer"] textarea');
  await expect(box).toBeVisible();
  await foldSidebar(page, folded);
  await box.fill(prompt);
  await page.keyboard.press("Enter");
  await expect(page.getByText(/^Paragraph 20\./)).toBeAttached({ timeout: 60_000 });
  return async () => {
    const at = `${BASE}/api/sessions/${session.sessionId}`;
    const { session: now } = await (await page.request.get(at)).json();
    expect(now.status, "the reply goes on until it is stopped").toBe("running");
    await expect(await page.request.post(`${at}/abort`, { data: {} })).toBeOK();
  };
}

const WAYS = [
  { name: "folds", folded: false },
  { name: "unfolds", folded: true },
  { name: "folds and is turned back", folded: false, backAfter: 150 },
  // The browser scrolls after the text when the lines over it wrap anew, but not in every frame.
  { name: "folds and is turned back, not held by the browser,", backAfter: 150, unheld: true },
];

for (const width of [1440, 820])
  for (const { name, folded = false, backAfter, unheld } of WAYS)
    test(`the text stays together as the sidebar ${name} at ${width} px`, async ({ page }) => {
      test.setTimeout(420_000);
      const project = await setUp(page, width);
      for (const up of [false, true]) {
        const stop = await startWriting(page, project, folded);
        if (up) {
          await page.locator(SCROLLER).hover();
          await page.mouse.wheel(0, -500);
          await page.waitForTimeout(400);
        }
        if (unheld)
          await page.addStyleTag({ content: `${SCROLLER} { overflow-anchor: none !important; }` });
        const frames = await page.evaluate(film, { scroller: SCROLLER, backAfter });
        await stop();

        const seen = new Set(frames.flat().map((part) => part.name));
        if (!up)
          expect(seen.size, "the reply grew on the way").toBeGreaterThan(frames[0].length + 1);
        const [{ line }] = frames[0];
        const margin = frames[0][1].top - frames[0][0].end;
        const faults = [];
        frames.forEach((parts, i) => {
          const say = (what) => faults.push(`${up ? "up" : "end"}, frame ${i}: ${what}`);
          if (parts.length === 0) return say("no text on screen");
          const lefts = parts.map((part) => part.left);
          const apart = Math.max(...lefts) - Math.min(...lefts);
          if (apart > STILL) say(`${apart.toFixed()} px between the edges`);
          parts.slice(1).forEach((part, k) => {
            const gap = part.top - parts[k].end;
            // Five lines become three without the sidebar: what is under them closes up on the way.
            if (gap < margin - STILL || gap > margin + 2 * line + STILL)
              say(`${gap.toFixed()} px between ${parts[k].name} and the next`);
          });
          const moved = parts.at(-1).end - frames[0].at(-1).end;
          if (!up && (moved > STILL || moved < -2 * line - STILL))
            say(`the text ends ${moved.toFixed()} px from where it did`);
          for (const part of up && width === 1440 && i > 0 ? parts : []) {
            const was = frames[i - 1].find((other) => other.name === part.name);
            if (was && Math.abs(was.top - part.top) > STILL)
              say(`${part.name} moves by ${(part.top - was.top).toFixed()} px`);
          }
        });
        expect(faults).toEqual([]);
      }
    });

for (const [name, folded] of [
  ["folds", false],
  ["unfolds", true],
])
  test(`no text is cut off beside its column as the sidebar ${name}`, async ({ page }) => {
    test.setTimeout(120_000);
    const project = await setUp(page, 1440);
    const stop = await startWriting(page, project, folded);
    // So slow that the text is still far from its column when the picture is taken, also on a
    // machine that takes half a minute for that.
    await page.addStyleTag({
      content: ":root { --duration-spring-spatial-default: 600s !important; }",
    });
    const { x, y } = await page.evaluate(async (folded) => {
      const column = document.querySelector('[data-pane] [data-slot="markdown"][data-reveal]');
      const carried = () => column.getAnimations({ subtree: true }).some(({ id }) => id === "fold");
      document.querySelector('[data-slot="window-nav"] button').click();
      while (!carried()) await new Promise((done) => requestAnimationFrame(done));
      const { left, right } = column.getBoundingClientRect();
      const view = column.closest('[data-slot="message-scroller-viewport"]');
      return { x: folded ? left - 60 : right + 4, y: view.getBoundingClientRect().top + 60 };
    }, folded);
    const strip = await page.screenshot({ clip: { x, y, width: 56, height: 400 } });
    await stop();
    // The slow fold is over: its card has arrived.
    await page.evaluate(() => {
      for (const run of document.querySelector(".shell-card").getAnimations()) run.finish();
    });
    const ink = await page.evaluate(
      async (png) => {
        const image = await createImageBitmap(await (await fetch(png)).blob());
        const canvas = new OffscreenCanvas(image.width, image.height);
        const pen = canvas.getContext("2d");
        pen.drawImage(image, 0, 0);
        const { data } = pen.getImageData(0, 0, image.width, image.height);
        const [r] = data;
        return data.filter((value, i) => i % 4 === 0 && Math.abs(value - r) > 60).length;
      },
      `data:image/png;base64,${strip.toString("base64")}`,
    );
    expect(ink, "dark pixels in the strip beside the column").toBeGreaterThan(200);
  });

test("a reader keeps the place as the sidebar folds and is turned back", async ({ page }) => {
  test.setTimeout(180_000);
  const project = await setUp(page, 820);
  await startWriting(page, project, false, "scroll bounce test");
  await expect(page.getByText(/^Paragraph 80\./)).toBeAttached({ timeout: 60_000 });
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  await page.locator(SCROLLER).hover();
  await page.mouse.wheel(0, -4000);
  await page.waitForTimeout(700);
  const reading = () =>
    page.evaluate((scroller) => {
      const view = document.querySelector(scroller).getBoundingClientRect();
      const [name, top] = [...document.querySelectorAll(`${scroller} [data-slot="markdown"] > p`)]
        .map((el) => [/^Paragraph \d+/.exec(el.textContent)?.[0], el.getBoundingClientRect()])
        .filter(([, { bottom }]) => bottom > view.top)
        .map(([text, at]) => [text, at.top - view.top])[0];
      return { name, top };
    }, SCROLLER);
  const was = await reading();
  for (const back of [60, 130, 250]) {
    await page.evaluate(async (back) => {
      const press = () => document.querySelector('[data-slot="window-nav"] button').click();
      press();
      await new Promise((done) => setTimeout(done, back));
      press();
    }, back);
    await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
    const now = await reading();
    expect(now.name, `turned back after ${back} ms`).toBe(was.name);
    expect(Math.abs(now.top - was.top), `px, turned back after ${back} ms`).toBeLessThan(STILL);
  }
});

/**
 * Presses the sidebar's button and reads, in every frame until everything stands, how far from the
 * card's edge each page is cut, by itself or by a box around it: less than 0 is over the sidebar,
 * more than 0 is cut out of what stands in the card.
 */
function cuts({ busy, backAfter }) {
  const shell = document.querySelector(".ui-shell");
  const card = shell.querySelector(".shell-card");
  const press = () => shell.querySelector('[data-slot="window-nav"] button').click();
  const cutOf = (page) => {
    let at = -Infinity;
    for (let el = page; el !== shell; el = el.parentElement) {
      const left = /^inset\(\S+ \S+ \S+ (-?[\d.]+)px\)/.exec(getComputedStyle(el).clipPath)?.[1];
      if (left !== undefined) at = Math.max(at, el.getBoundingClientRect().left + Number(left));
    }
    return at;
  };
  press();
  if (backAfter) setTimeout(press, backAfter);
  return new Promise((done) => {
    const frames = [];
    const frame = () => {
      if (!shell.hasAttribute("data-folding")) return done(frames);
      const behind = new ResizeObserver(() => {
        behind.disconnect();
        const { left } = card.getBoundingClientRect();
        const pages = [...shell.querySelectorAll('[data-slot="page-bar-content"]')];
        frames.push(pages.filter((page) => page.checkVisibility()).map((el) => cutOf(el) - left));
        // After the first frame: the page cannot follow until the card has arrived.
        const until = performance.now() + (frames.length === 1 ? busy : 0);
        while (performance.now() < until);
        requestAnimationFrame(frame);
      });
      behind.observe(shell);
    };
    requestAnimationFrame(frame);
  });
}

for (const [name, width, app] of [
  ["a conversation", 1440],
  ["a narrow conversation", 820],
  ["a conversation with an app beside it", 1440, "docked"],
  ["a conversation with an app over it", 1440, "full"],
])
  test(`${name} is cut at the card's edge as the sidebar folds, and nowhere else`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const project = await setUp(page, width);
    const stop = await startWriting(page, project, false);
    if (app) {
      await page.getByRole("button", { name: "快捷方式", exact: true }).first().click();
      await page.getByRole("menuitem", { name: "打开应用中心", exact: true }).click();
      await expect(page.locator('[data-pane="right"] [data-slot="page-bar-content"]')).toBeVisible({
        timeout: 30_000,
      });
    }
    if (app === "full")
      await page.getByTestId("dock-fullscreen").filter({ visible: true }).first().click();
    if (app) await page.waitForTimeout(1000);
    for (const [way, busy, backAfter] of [
      ["folds", 0],
      ["unfolds", 0],
      ["folds, busy", 400],
      ["unfolds, busy", 400],
      ["folds and is turned back", 0, 150],
    ]) {
      const frames = await page.evaluate(cuts, { busy, backAfter });
      expect(frames.length, `${way}: frames`).toBeGreaterThan(1);
      if (app === "docked")
        expect(Math.max(...frames.map((pages) => pages.length)), "pages").toBeGreaterThan(1);
      expect(Math.min(...frames.flat()), `${way}: px over the sidebar`).toBeGreaterThan(-STILL);
      expect(Math.max(...frames.flat()), `${way}: px cut out of the card`).toBeLessThan(STILL);
    }
    await stop();
  });

/** What a fold leaves behind on the page once none runs: nothing. */
const held = (page) =>
  page.evaluate(() => {
    const shell = document.querySelector(".ui-shell");
    if (shell === null) return [];
    const inset = shell.querySelector('[data-slot="sidebar-inset"]');
    return [
      ...["data-folding", "data-page-folding"].filter((mark) => shell.hasAttribute(mark)),
      ...[...shell.querySelectorAll("[data-fold-reach]")].map(() => "a frame that reaches"),
      ...document
        .getAnimations()
        .filter(({ id }) => id === "fold")
        .map(({ effect }) => `a part on its way: ${effect.target?.dataset.slot}`),
      ...(getComputedStyle(inset).clipPath === "none" ? [] : ["the cut"]),
    ];
  });
const nothingHeld = (page, message) =>
  expect.poll(() => held(page), { message, timeout: 5_000 }).toEqual([]);

test.afterEach(({ page }) => nothingHeld(page, "held after the last fold"));

for (const [way, folded] of [
  ["folds", false],
  ["unfolds", true],
])
  test(`nothing of a fold is held when it is broken off as the sidebar ${way}`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    await setUp(page, 1440);
    await page.goto(`${BASE}/apps`);
    const inset = page.locator('[data-slot="sidebar-inset"]');
    await expect(inset).toBeVisible();
    const press = () =>
      page.evaluate(() => document.querySelector('[data-slot="window-nav"] button').click());
    /** A fold in a wide window, `after` ms on its way. */
    const begin = async (after) => {
      await page.setViewportSize({ width: 1440, height: 860 });
      await foldSidebar(page, folded);
      await page.waitForTimeout(400);
      await press();
      await page.waitForTimeout(after);
    };
    for (const after of [0, 30, 120]) {
      for (const width of [700, 390]) {
        await begin(after);
        await page.setViewportSize({ width, height: 860 });
        await nothingHeld(page, `${width} px after ${after} ms`);
        expect((await inset.boundingBox()).x, "the page has the window").toBeCloseTo(0, 0);
      }
      await begin(after);
      await page.setViewportSize({ width: 700, height: 860 });
      await page.setViewportSize({ width: 1440, height: 860 });
      await nothingHeld(page, `narrowed and widened again after ${after} ms`);

      await begin(after);
      await page.evaluate(() => {
        history.pushState(null, "", "/agents");
        dispatchEvent(new PopStateEvent("popstate"));
      });
      await nothingHeld(page, `another page after ${after} ms`);

      // In the background a page gets no frames; those it asked for come when it is back.
      await begin(after);
      await page.evaluate(async () => {
        const own = window.requestAnimationFrame;
        const asked = [];
        window.requestAnimationFrame = (then) => -asked.push(then);
        await new Promise((done) => setTimeout(done, 800));
        window.requestAnimationFrame = own;
        for (const then of asked) own(then);
      });
      await nothingHeld(page, `in the background from ${after} ms on`);

      await begin(after);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await nothingHeld(page, `no motion from ${after} ms on`);
      await begin(after);
      await nothingHeld(page, "without motion");
      await page.emulateMedia({ reducedMotion: null });
    }
  });
