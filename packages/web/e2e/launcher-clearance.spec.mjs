/**
 * The floating dock launcher (the "Shortcuts" ball on the conversation's right edge)
 * stays clear of the conversation controls:
 * - on a phone, Edit on an interrupted turn stays clear of the launcher and its caption,
 *   including after it puts the message back in the composer;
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
import { answer } from "./approvals.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const PASSWORD = "password123";
const WIDTHS = [1024, 1280, 1440];
const PROMPT = "launcher clearance check";
const REPLY = "Command finished; the result looks as expected.";

const COPY = {
  zh: { placeholder: /输入消息/, allow: "仅本次允许" },
  en: { placeholder: /Type a message/, allow: "Allow once" },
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

/** The boxes of the conversation, by name: the transcript's column is what its messages span. */
const BOXES = `(() => {
  const region = document.querySelector('[data-find-region="conversation"]');
  const box = (el) => {
    if (!el) return null;
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom };
  };
  const rows = [...region.querySelectorAll('[data-slot="message"]')].map(box);
  return {
    ball: box(document.querySelector('[data-testid="dock-launcher-ball"]')),
    column: rows.length && {
      left: Math.min(...rows.map((row) => row.left)),
      right: Math.max(...rows.map((row) => row.right)),
    },
    composer: box(document.querySelector('[data-slot="composer"]')),
    bubble: box(region.querySelector('[data-slot="bubble"]')),
    card: box(region.querySelector('[data-slot="confirmation"]')),
    table: box(region.querySelector('[data-slot="table-container"]')),
  };
})()`;

/**
 * Which of the named boxes the ball covers, and which are not on the page: an empty list is the
 * pass. The column is checked across only: wherever the ball is dragged along the edge, the
 * column's band of the body is where the transcript scrolls by.
 */
async function overlaps(page, names) {
  const boxes = await page.evaluate(BOXES);
  if (!boxes.ball) return ["no ball"];
  const { ball } = boxes;
  return names.flatMap((name) => {
    const box = boxes[name];
    if (!box) return [`no ${name}`];
    const across = ball.left < box.right && box.left < ball.right;
    const down = name === "column" || (ball.top < box.bottom && box.top < ball.bottom);
    return across && down ? [`ball × ${name}`] : [];
  });
}

/** The transcript column's and the composer's horizontal centres (px). */
async function centres(page) {
  const { column, composer } = await page.evaluate(BOXES);
  const mid = (box) => (box.left + box.right) / 2;
  return { column: mid(column), composer: mid(composer) };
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
      await expect
        .poll(() => overlaps(page, ["column", "composer", "bubble", "card"]), {
          message: `pending ${width}`,
        })
        .toEqual([]);
    }

    await answer(allow);
    await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
    await expect(page.locator('[data-find-region="conversation"] table')).toBeVisible();
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(() => overlaps(page, ["column", "composer", "bubble", "table"]), {
          message: `reply ${width}`,
        })
        .toEqual([]);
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
  const caption = await ball.locator("span.ui-glass").boundingBox();
  expect(button.x + button.width).toBeLessThanOrEqual(Math.min(launcher.x, caption.x));
});
