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
 * - Two questions of one size come one after the other, the second with its button where the first
 *   one's was, under the hand. Neither the second click of a double click nor any other in the time a
 *   card has to stand answers it; a press after that does.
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
  // An answered card closes up while the next one is there already: the newest one asks.
  const card = page.locator('[data-pane] [data-slot="confirmation"][data-requested]').last();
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
  const [chord] = (await allow.getAttribute("aria-keyshortcuts")).split(" ");
  await page.keyboard.press(chord);
  await expect(title).toHaveText("允许运行这条命令？");
});

test("a marked character is never folded away, and one press answers one of two equal questions", async ({
  page,
}) => {
  await ask(page, "approvalcards", "approval card test");
  const all = page.locator('[data-pane] [data-slot="confirmation"][data-requested]');
  const card = all.last();
  const allow = card.getByRole("button", { name: "仅本次允许", exact: true });

  await expect(card).toContainText("这里有 1 个看不见的字符");
  const mark = card.locator("[data-exact-mark]");
  const box = card.locator('[data-slot="diff-content"]');
  const inBox = () =>
    mark.evaluate((el) => {
      const at = el.closest('[data-slot="diff-content"]').getBoundingClientRect();
      return el.getBoundingClientRect().bottom <= at.bottom;
    });
  await expect.poll(inBox, "the mark stands in what is shown").toBe(true);
  const whole = (await box.boundingBox()).height;
  await card.getByRole("button", { name: "折叠", exact: true }).click();
  await expect.poll(async () => (await box.boundingBox()).height).toBeLessThan(whole / 2);
  await expect(card).toContainText(/下面还有 \d+ 行/);
  await answer(allow);

  // Clicks go on from the first question into the second, whose button comes to the same place. Only
  // those within the time a card has to stand may reach it here: a late one, on a slow computer, is
  // an answer and is held back.
  await expect(card).toContainText("printf card-1");
  await page.waitForTimeout(1200);
  await page.evaluate(() => {
    const seen = (window.__presses = { early: 0, late: 0 });
    let since = 0;
    const second = () =>
      [...document.querySelectorAll('[data-slot="confirmation"][data-requested]')].find((card) =>
        card.textContent.includes("printf card-2"),
      );
    new MutationObserver(() => {
      if (since !== 0 || !second()) return;
      since = performance.now();
      // Whatever the hand meets while the card comes up, one press surely reaches its button.
      second().querySelector("[data-decision=allow]").click();
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener(
      "click",
      (event) => {
        if (since === 0) return;
        const late = performance.now() - since > 600;
        if (late) event.stopImmediatePropagation();
        if (late) seen.late++;
        else if (event.target.closest("[data-decision=allow]") && second().contains(event.target))
          seen.early++;
      },
      true,
    );
  });
  const at = await allow.boundingBox();
  const [x, y] = [at.x + at.width / 2, at.y + at.height / 2];
  await page.mouse.dblclick(x, y);
  const presses = () => page.evaluate(() => window.__presses);
  while ((await presses()).late === 0) await page.mouse.click(x, y);
  expect((await presses()).early, "a press met the second question's button").toBeGreaterThan(0);
  await expect(all).toHaveCount(1);
  await expect(card).toContainText("printf card-2");
  const next = await allow.boundingBox();
  expect(next.y, "it stands where the first one stood").toBeCloseTo(at.y, 0);

  await page.reload();
  await answer(allow);
  await expect(page.getByText("Cards done.", { exact: true })).toBeVisible();
});
