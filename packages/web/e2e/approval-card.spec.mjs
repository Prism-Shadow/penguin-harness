/**
 * The question of a waiting tool call (library/session/src/web/chat/tool-approval.tsx).
 *
 * - It stands under the steps, at the transcript's width, and never inside their list.
 * - It asks in words and names the file; an edit is one change, what goes and what comes, and the
 *   arguments' own names are nowhere.
 * - Its two buttons say a word each and stand beside each other from a desktop to a phone, whatever the
 *   text size; the keys are in the tooltip, and answer.
 * - What a warning speaks of is never folded away: a box with a marked character below its fold is
 *   open from the start, and can be folded.
 * - Two questions of one size wait one under the other. When the first is answered, the second
 *   comes up under the hand, and neither the second click of a double click nor the next one answers
 *   it; a press once it has stood does.
 */
import { test, expect } from "@playwright/test";
import { answer } from "./approvals.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const model = { provider: "custom", modelId: "claude-4-8" };

/** A conversation that asks about every call, with `text` sent. */
async function ask(page, userId, text) {
  await provisionAndLogin(page.request, userId, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const api = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${api}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const created = await page.request.post(`${api}/agents/default_agent/sessions`, {
    data: { ...model, approvalMode: "always-ask" },
  });
  const { sessionId } = (await created.json()).session;
  await page.goto(`/chat/${sessionId}`);
  await page.locator('[data-pane] [data-slot="composer"] textarea').fill(text);
  await page.getByRole("button", { name: "发送", exact: true }).click();
}

test("an edit is asked about as one change, under the steps, at every width", async ({ page }) => {
  await ask(page, "approvalcard", "ten-step work history");
  const card = page.locator('[data-pane] [data-slot="confirmation"][data-requested]');
  const title = card.locator('[data-slot="confirmation-title"]');
  const allow = card.getByRole("button", { name: "仅本次允许", exact: true });
  const deny = card.getByRole("button", { name: "拒绝", exact: true });
  await expect(title).toHaveText("允许写入 评审 记录.md？");
  await answer(allow);
  await expect(title).toHaveText("允许读取 评审 记录.md？");
  await answer(allow);

  await expect(title).toHaveText("允许修改 评审 记录.md？");
  await expect(card).toContainText("资料/每周 总结/评审 记录.md");
  await expect(card.locator('[data-kind="del"]')).toContainText("Draft");
  await expect(card.locator('[data-kind="add"]')).toContainText("Reviewed");
  await expect(card).not.toContainText(/file_path|old_string|new_string/);
  await expect(page.locator("[data-step-view]").locator(card)).toHaveCount(0);

  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const [box, no, yes, line] = await Promise.all(
      [card, deny, allow, page.locator("[data-group-header]").last()].map((at) => at.boundingBox()),
    );
    expect(box.x, `${width}: as wide as the line over it`).toBeCloseTo(line.x, 0);
    expect(box.width).toBeCloseTo(line.width, 0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(no.y, `${width}: beside each other`).toBeCloseTo(yes.y, 0);
    expect(no.x + no.width).toBeLessThanOrEqual(yes.x);
    expect(yes.x + yes.width).toBeLessThanOrEqual(box.x + box.width);
  }
  await page.setViewportSize({ width: 1280, height: 800 });

  await allow.hover();
  const keys = page.locator('[data-slot="tooltip-content"] [data-slot="confirmation-action-key"]');
  await expect(keys).toBeVisible();
  await expect(keys).not.toHaveAttribute("data-idle");
  const chord = await allow.getAttribute("aria-keyshortcuts");
  expect(chord).toBeTruthy();
  await page.keyboard.press(chord);
  await expect(title).toHaveText("允许运行这条命令？");
});

test("a marked character is never folded away, and one press answers one of two equal questions", async ({
  page,
}) => {
  await ask(page, "approvalcards", "approval card test");
  const cards = page.locator('[data-pane] [data-slot="confirmation"][data-requested]');
  const allow = cards.getByRole("button", { name: "仅本次允许", exact: true });

  await expect(cards).toContainText("这里有 1 个看不见的字符");
  const mark = cards.locator("[data-exact-mark]");
  const box = cards.locator('[data-slot="diff-content"]');
  const inBox = () =>
    mark.evaluate((el) => {
      const at = el.closest('[data-slot="diff-content"]').getBoundingClientRect();
      return el.getBoundingClientRect().bottom <= at.bottom;
    });
  await expect.poll(inBox, "the mark stands in what is shown").toBe(true);
  const whole = (await box.boundingBox()).height;
  await cards.getByRole("button", { name: "折叠", exact: true }).click();
  await expect.poll(async () => (await box.boundingBox()).height).toBeLessThan(whole / 2);
  await expect(cards).toContainText(/下面还有 \d+ 行/);
  await answer(allow);

  // Each of the two calls has its own card; both have stood long enough to be answered.
  await expect(cards).toHaveCount(2);
  const [first, second] = await Promise.all([
    cards.nth(0).boundingBox(),
    cards.nth(1).boundingBox(),
  ]);
  expect(second.height, "the two are of one size").toBeCloseTo(first.height, 0);
  await page.waitForTimeout(1200);
  const at = await allow.first().boundingBox();
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await page.mouse.dblclick(x, y);
  // The next presses come as the second card moves up and right after it has come to rest.
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(80);
    await page.mouse.click(x, y);
  }
  await expect(cards).toHaveCount(1);
  await expect(cards).toContainText("printf card-2");
  await answer(allow);
  await expect(page.getByText("Cards done.", { exact: true })).toBeVisible();
});
