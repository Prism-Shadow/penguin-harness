/**
 * The floating dock launcher (the "Shortcuts" ball on the conversation's right edge)
 * stays clear of the conversation controls:
 * - on a phone, Edit on an interrupted turn stays clear of the launcher, including after it
 *   puts the message back in the composer;
 * - on a phone the ball has no caption, slides half out at the edge while the reader scrolls
 *   and comes back once the scrolling stops;
 * - at 1024, 1280 and 1440 wide, in Chinese and in English, neither the ball nor the caption
 *   under it intersects the transcript's column, a pending approval card, a wide table's
 *   scroller, the user's bubble or the composer — the column keeps a right gutter for the ball
 *   where the window is too narrow for the centred column's own margin to hold it (it used to
 *   sit on approval cards and bubbles at 1024);
 * - where the centred column's margin already holds the ball (1440), the column stays centred
 *   over the composer;
 * - once the right dock opens, the ball goes and the column gives the gutter back.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const PASSWORD = "password123";
const WIDTHS = [1024, 1280, 1440];
const PROMPT = "launcher clearance check";
const REPLY = "Command finished; the result looks as expected.";

const COPY = {
  zh: { placeholder: /输入消息/, allow: "允许" },
  en: { placeholder: /Type a message/, allow: "Allow" },
};

async function openSession(page, userId, lang) {
  await provisionAndLogin(page.request, userId, PASSWORD);
  await setAccountPrefs(page.request, { lang });
  const projects = await page.request.get(`${BASE}/api/projects`);
  expect(projects.ok(), await projects.text()).toBeTruthy();
  const projectId = (await projects.json()).projects[0].projectId;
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
  expect(models.ok(), await models.text()).toBeTruthy();
  const session = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" } },
  );
  expect(session.ok(), await session.text()).toBeTruthy();
  await page.goto(`/chat/${(await session.json()).session.sessionId}`);
  await expect(page.getByPlaceholder(COPY[lang].placeholder)).toBeVisible();
}

/**
 * Which of the conversation's boxes the ball or its caption intersects, by name; an empty list
 * is the pass. Boxes that are not on the page are skipped, so one helper serves the pending
 * approval and the finished reply.
 */
function overlaps(page) {
  return page.evaluate((text) => {
    const ball = document.querySelector('[data-testid="dock-launcher-ball"]');
    if (!ball) return ["no ball"];
    const caption = ball.querySelector("span.ui-glass");
    const column = document.querySelector('[data-find-region="conversation"] > .max-w-3xl');
    const composer = document.querySelector("textarea")?.closest(".max-w-3xl");
    // The pending approval's attention panel, the full-width part of its card.
    const card = document.querySelector('[data-wallpaper-surface="tone"][data-tone="warning"]');
    const table = document.querySelector('[data-find-region="conversation"] table');
    let scroller = table?.parentElement ?? null;
    while (scroller && scroller !== column && getComputedStyle(scroller).overflowX === "visible") {
      scroller = scroller.parentElement;
    }
    if (scroller === column) scroller = null;
    const prompt = [...document.querySelectorAll('[data-find-region="conversation"] p')].find(
      (p) => p.textContent === text,
    );
    const bubble = prompt?.closest(".ui-edge") ?? null;
    const content = { column, composer, card, scroller, bubble };
    const across = (a, b) => a.left < b.right && b.left < a.right;
    // The column is checked across only: wherever the ball is dragged along the edge, the
    // column's band of the body is where the transcript scrolls by.
    const hit = (a, b, name) =>
      across(a, b) && (name === "column" || (a.top < b.bottom && b.top < a.bottom));
    const out = [];
    for (const [floatName, floating] of Object.entries({ ball, caption })) {
      if (!floating) continue;
      const f = floating.getBoundingClientRect();
      for (const [name, el] of Object.entries(content)) {
        if (el && hit(f, el.getBoundingClientRect(), name)) out.push(`${floatName} × ${name}`);
      }
    }
    return out;
  }, PROMPT);
}

/** The transcript column's and the composer's horizontal centres (px). */
function centres(page) {
  return page.evaluate(() => {
    const mid = (el) => {
      const r = el.getBoundingClientRect();
      return (r.left + r.right) / 2;
    };
    const column = document.querySelector('[data-find-region="conversation"] > .max-w-3xl');
    const composer = document.querySelector("textarea")?.closest(".max-w-3xl");
    return { column: mid(column), composer: mid(composer) };
  });
}

function streamPadding(page) {
  return page.evaluate(() => {
    const s = getComputedStyle(document.querySelector('[data-find-region="conversation"]'));
    return { left: s.paddingLeft, right: s.paddingRight };
  });
}

for (const lang of ["zh", "en"]) {
  test(`the launcher keeps clear of the conversation at desktop widths (${lang})`, async ({
    page,
  }) => {
    const copy = COPY[lang];
    await page.setViewportSize({ width: 1024, height: 900 });
    await openSession(page, `launcherclear${lang}`, lang);
    await expect(page.getByTestId("dock-launcher-ball")).toBeVisible();

    const input = page.getByPlaceholder(copy.placeholder);
    await input.fill(PROMPT);
    await input.press("Enter");
    const allow = page.getByRole("button", { name: copy.allow, exact: true });
    await expect(allow).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => overlaps(page), { message: `pending ${width}` }).toEqual([]);
    }

    await allow.click();
    await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
    await expect(page.locator('[data-find-region="conversation"] table')).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => overlaps(page), { message: `reply ${width}` }).toEqual([]);
    }

    // 1440: the centred column's margin already holds the ball, so nothing moves.
    await expect
      .poll(async () => {
        const c = await centres(page);
        return Math.abs(c.column - c.composer) <= 1;
      })
      .toBe(true);

    // The right dock takes the ball's place: the gutter goes with it.
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByTestId("dock-toggle-right").click();
    await expect(page.getByTestId("dock-launcher-ball")).toHaveCount(0);
    await expect
      .poll(async () => {
        const p = await streamPadding(page);
        return p.left === p.right;
      })
      .toBe(true);
  });
}

test("Edit stays clear of the phone launcher after restoring an interrupted message", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSession(page, "launcheredit", "en");
  const input = page.getByPlaceholder(COPY.en.placeholder);
  await input.fill(PROMPT);
  await input.press("Enter");
  await expect(page.getByRole("button", { name: COPY.en.allow, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Stop", exact: true }).click();

  const edit = page.getByRole("button", { name: "Edit", exact: true });
  const ball = page.getByTestId("dock-launcher-ball");
  await expect(ball).toBeVisible();
  await expect(edit).toBeEnabled();
  await edit.click();
  await expect(input).toHaveValue(PROMPT);
  await expect(edit).toBeEnabled();

  // The launcher can be dragged to any height along the right edge.
  const button = await edit.boundingBox();
  const launcher = await ball.boundingBox();
  expect(button.x + button.width).toBeLessThanOrEqual(launcher.x);
});

test("the phone launcher slides half out while the reader scrolls and comes back", async ({
  browser,
}) => {
  const context = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await openSession(page, "launchertuck", "en");
  const ball = page.getByTestId("dock-launcher-ball");
  await expect(ball).toHaveAccessibleName("Shortcuts");
  await expect(ball).toHaveText("");
  // How much of the ball is on the screen, across.
  const shown = async () => Math.round(390 - (await ball.boundingBox()).x);
  const whole = await shown();
  expect(whole).toBeGreaterThan(56);

  // A reply longer than the screen streams in, and the view follows it: the ball stays.
  const input = page.getByPlaceholder(COPY.en.placeholder);
  await input.fill("scroll bounce test");
  await input.press("Enter");
  const stream = page.locator('[data-find-region="conversation"]');
  const top = () => stream.evaluate((el) => el.scrollTop);
  await expect.poll(top).toBeGreaterThan(200);
  expect(await shown()).toBe(whole);
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);

  // A finger pulls the text down for about two seconds.
  const cdp = await context.newCDPSession(page);
  const touch = (type, y) =>
    cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === null ? [] : [{ x: 120, y }] });
  const box = await stream.boundingBox();
  const finger = (async () => {
    await touch("touchStart", box.y + 40);
    for (let i = 1; i <= 100; i += 1) {
      await touch("touchMove", box.y + 40 + i * 2);
      await page.waitForTimeout(16);
    }
    await touch("touchEnd", null);
  })();
  await expect.poll(shown).toBe(28);
  await finger;
  await expect.poll(shown).toBe(whole);
  await context.close();
});
