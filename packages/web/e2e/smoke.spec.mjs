/**
 * The PR smoke suite crosses the browser, HTTP server, core and mock provider boundaries.
 *
 * - Given a signed-out browser, when a provisioned user signs in, the chat opens and reload
 *   keeps the user signed in; protected data is unavailable before login.
 * - Given an always-ask tool call, when the browser reloads before approval, the command has
 *   not written its file; approving it executes the command and completes the reply.
 * - Given a completed conversation, when it reloads and receives a follow-up, history appears
 *   once and the new turn completes instead of becoming stranded (the #89 regression).
 * - Work starts in Compact. A saved display choice survives reopening the turn in another theme.
 * - Work displays share the count and elapsed time, including after a completed turn is reopened.
 * - A skewed browser clock measures live thinking and resumes it across a mid-thought reload.
 * - Given a Compact run waiting on an approval, Allow and Deny stand under its line, which stays folded.
 */
import { test, expect } from "@playwright/test";
import { answer } from "./approvals.mjs";
import { provisionAndLogin, provisionUser } from "./auth.mjs";

import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const PASSWORD = "password123";
const REPLY = "Command finished; the result looks as expected.";

test.setTimeout(45_000);
test.use({ actionTimeout: 10_000 });

async function createSession(page, userId, approvalMode = "always-ask", themeId = null) {
  await provisionAndLogin(page.request, userId, PASSWORD);
  await setAccountPrefs(page.request, { themeId, activityDisplayMode: null });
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
    { data: { provider: "custom", modelId: "claude-4-8", approvalMode } },
  );
  expect(session.ok(), await session.text()).toBeTruthy();
  const sessionId = (await session.json()).session.sessionId;
  await page.goto(`/chat/${sessionId}`);
  await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
  return sessionId;
}

async function send(page, message) {
  await page.getByPlaceholder(/输入消息/).fill(message);
  await page.getByRole("button", { name: "发送", exact: true }).click();
}

test("signing in opens the chat and remains signed in after reload", async ({ page }) => {
  await provisionUser("smokelogin", PASSWORD);
  expect((await page.request.get(`${BASE}/api/projects`)).status()).toBe(401);
  await page.goto("/chat");
  await page.getByLabel("用户名").fill("smokelogin");
  await page.getByLabel(/^密码/).fill(PASSWORD);
  await page.getByRole("button", { name: "登录", exact: true }).click();
  await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
  await page.reload();
  await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
  const projects = await page.request.get(`${BASE}/api/projects`);
  expect(projects.ok()).toBeTruthy();
  expect((await projects.json()).projects.length).toBeGreaterThan(0);
});

test("a pending tool survives reload and writes only after approval", async ({ page }) => {
  const sessionId = await createSession(page, "smokeapproval");
  const fileUrl = `${BASE}/api/sessions/${sessionId}/files/content?path=smoke-approved.txt`;
  await send(page, "files rewrite test printf smoke-approved > smoke-approved.txt");
  const allow = page.getByRole("button", { name: "仅本次允许", exact: true });
  await expect(allow).toBeVisible();
  // The question stands under the steps, which stay folded.
  const group = activityRoot(page);
  const header = group.locator("[data-group-header]");
  await expect(group).toHaveAttribute("data-step-view", "compact");
  await expect(group.getByRole("button", { name: "仅本次允许", exact: true })).toHaveCount(0);
  await expect(header).toHaveAttribute("aria-expanded", "false");
  await expect(header).toContainText("等你审批");
  expect((await page.request.get(fileUrl)).status()).toBe(404);

  await page.reload();
  await expect(allow).toBeVisible();
  await expect(header).toHaveAttribute("aria-expanded", "false");
  expect((await page.request.get(fileUrl)).status()).toBe(404);
  await answer(allow);
  await expect(page.getByText("The file was rewritten.", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  const file = await page.request.get(fileUrl);
  expect(file.ok(), await file.text()).toBeTruthy();
  expect(await file.text()).toBe("smoke-approved");
});

test("completed history reloads once and a follow-up completes", async ({ page }) => {
  await createSession(page, "smokehistory", "allow-all");
  const firstMessage = "smoke first turn before reload";
  await send(page, firstMessage);
  await expect(page.getByText(REPLY, { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);

  await page.reload();
  await expect(page.getByText(firstMessage, { exact: true })).toHaveCount(1);
  await expect(page.getByText(REPLY, { exact: true })).toHaveCount(1);
  const followUp = "smoke follow-up after reload";
  await send(page, followUp);
  await expect(page.getByText(REPLY, { exact: true })).toHaveCount(2);
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(firstMessage, { exact: true })).toHaveCount(1);
  await expect(page.getByText(followUp, { exact: true })).toHaveCount(1);
  await expect(page.getByText(REPLY, { exact: true })).toHaveCount(2);
});

/** Picks the account's display of the work line in Settings, and comes back to the conversation. */
async function changeActivityDisplay(page, label) {
  const conversation = page.url();
  await page.getByRole("complementary").getByRole("button", { name: "设置", exact: true }).click();
  await page
    .getByRole("navigation", { name: "设置分类" })
    .getByRole("link", { name: "对话与通知", exact: true })
    .click();
  // A picture for each display; its name is followed by the line under it.
  const display = page.getByRole("main").getByRole("radio", { name: new RegExp(`^${label}`) });
  await display.click();
  await expect(display).toBeChecked();
  await page.getByRole("button", { name: "返回应用", exact: true }).click();
  await expect(page).toHaveURL(conversation);
}

const activityRoot = (page) => page.locator("[data-slot=activity-card][data-step-view]").first();
const activityRows = (group) => group.locator('[data-slot="rows"] > [data-depth]');
async function openSteps(group) {
  const toggle = group.locator("[data-group-header]");
  if ((await toggle.getAttribute("aria-expanded")) === "false") await toggle.click();
}
/** The steps are rows with what they ran beside their names; none shows its thinking or output. */
const expectFoldedBodies = async (group) => {
  await expect(group).not.toContainText(/I will check|I will compare/, { useInnerText: true });
  await expect(group.getByText(/^entry [12]$/)).toHaveCount(0);
};

test("the account's display setting changes saved history and survives a different theme and a reload", async ({
  page,
}) => {
  const userId = "smokeactivityhistory";
  await createSession(page, userId, "allow-all", "doodle");
  await send(page, "activity pages test");
  await expect(page.getByText("Both tools finished.", { exact: true })).toBeVisible();
  await page.reload();

  const group = activityRoot(page),
    rows = activityRows(group);
  await expect(group).toHaveAttribute("data-step-view", "compact");
  await expect(rows).toHaveCount(0);
  await openSteps(group);
  await expect(rows).toHaveCount(4);
  await expectFoldedBodies(group);
  await expect(group.locator("[data-step-count]")).toHaveText("2 步");
  // What a reader opened in Compact is open again when Compact comes back: folded, it stays folded.
  await group.locator("[data-group-header]").click();
  await expect(rows).toHaveCount(0);
  await changeActivityDisplay(page, "展开");
  await openSteps(group);
  await expect(rows).toHaveCount(4);
  await expect(group.getByText("I will check the first entry.", { exact: true })).toBeVisible();
  await expect(group.getByText("entry 2", { exact: true })).toBeVisible();
  await changeActivityDisplay(page, "紧凑");

  const count = group.locator("[data-step-count]");
  await expect(count).toHaveText("2 步");
  await expect(group.locator("[data-step-terminal]")).toBeVisible();
  await expect(rows).toHaveCount(0);
  await expectFoldedBodies(group);
  await openSteps(group);
  await expect(rows).toHaveCount(4);
  await expectFoldedBodies(group);
  await rows.last().locator("button[aria-expanded]").first().click();
  await expect(rows.getByText("entry 2", { exact: true })).toBeVisible();

  await changeActivityDisplay(page, "标准");
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`${BASE}/api/me/prefs`)).json()).prefs.activityDisplayMode,
    )
    .toBe("standard");
  await setAccountPrefs(page.request, { themeId: "github" });
  await page.reload();
  await expect(group).toHaveAttribute("data-step-view", "standard");
  await expect(count).toHaveText("2 步");
  await expect(rows).toHaveCount(0);
  await expect(page.getByText("Both tools finished.", { exact: true })).toHaveCount(1);
});

test("compact activity follows two approvals while preserving the first reader's open details", async ({
  page,
  context,
}) => {
  const userId = "smokeactivity";
  const sessionId = await createSession(page, userId, "always-ask", "modern");
  await changeActivityDisplay(page, "紧凑");
  await send(page, "activity pages test");
  const group = activityRoot(page),
    count = group.locator("[data-step-count]"),
    rows = activityRows(group);
  await expect(count).toHaveText("1 步");
  // The run waits on an approval: Allow and Deny show at once, under the steps, which stay folded.
  await expect(rows).toHaveCount(0);
  await expect(page.getByRole("button", { name: "仅本次允许", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "拒绝", exact: true })).toBeVisible();
  // What the question says is not a row as well.
  await openSteps(group);
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).not.toContainText("I will check");

  const total = group.locator("[data-step-elapsed] [data-slot=elapsed-time]");
  // While it waits, work of a few milliseconds has no figure. One that stood before the question fades
  // out as the question comes: read once it is gone.
  await group
    .locator("[data-step-elapsed]")
    .evaluateAll((figures) =>
      Promise.allSettled(figures.flatMap((el) => el.getAnimations()).map((fade) => fade.finished)),
    );
  const waitingTime = await total.allInnerTexts();
  const reviewer = await context.newPage();
  await reviewer.goto(`/chat/${sessionId}`);
  const reviewing = activityRoot(reviewer);
  await rows.locator("button[aria-expanded]").first().click();
  await expect(group.getByText("I will check the first entry.", { exact: true })).toBeVisible();

  expect(await total.allInnerTexts()).toEqual(waitingTime);

  // The second reader approves the same Session while the first keeps the original thinking open.
  const allow = reviewer.getByRole("button", { name: "仅本次允许", exact: true });
  await answer(allow);
  await expect(count).toHaveText("2 步");
  await expect(group.getByText("I will check the first entry.", { exact: true })).toBeVisible();
  await group.locator("[data-group-header]").click();
  await expect(rows).toHaveCount(0);
  await answer(allow);
  await expect(page.getByText("Both tools finished.", { exact: true })).toBeVisible();
  await expect(count).toHaveText("2 步");
  await expect(rows).toHaveCount(0);
  await expect(reviewing.locator("[data-step-terminal] [data-step-summary]")).toHaveText(
    "运行完毕",
  );
  await reviewer.close();
});

for (const mode of ["standard", "expanded", "compact"]) {
  for (const scenario of ["text", "thinking", "tool"]) {
    test(`${mode}: ${scenario} work time during a long final answer and after reload`, async ({
      page,
    }) => {
      const skew =
        scenario === "thinking" ? { standard: 300_000, expanded: -300_000, compact: 0 }[mode] : 0;
      const reloadThinking = skew < 0;
      await createSession(page, `clock${mode}${scenario}`, "allow-all");
      await setAccountPrefs(page.request, { activityDisplayMode: mode });
      await page.reload();
      if (skew) await page.clock.setSystemTime(Date.now() + skew);
      await send(page, `activity clock fixture ${scenario}${reloadThinking ? " reload" : ""}`);
      const group = activityRoot(page);
      const header = group.locator("[data-group-header]");
      const clock = header.locator("[data-step-elapsed] [data-slot=elapsed-time]");
      const count = header.locator("[data-step-count]");
      if (scenario !== "text") {
        await expect(header).toBeVisible();
        // The line names what goes on: thinking while there is nothing else, then the run.
        await expect(header.locator("[data-step-summary]")).toHaveText(
          mode === "compact" ? /^思考/ : /^(思考中?|运行中)$/,
        );
        if (scenario === "thinking") await expect(count).toHaveCount(0);
      }
      if (skew > 0) await expect(clock).toHaveText("0s", { timeout: 650 });
      if (reloadThinking) {
        await expect(clock).toHaveText("2s", { timeout: 3500 });
        await page.reload();
        await expect(clock).toHaveText(/^[2-4]s$/, { timeout: 1500 });
      }
      const reply = page
        .locator("[data-slot=markdown]")
        .filter({ hasText: /answer-part-1 / })
        .first();
      await expect(reply).toContainText("answer-part-2 ");
      await expect(reply).not.toContainText("answer-part-16");
      if (scenario === "text") {
        await expect(group).toHaveCount(0);
      } else if (scenario === "tool") {
        await expect(count).toHaveText("1 步");
      } else {
        await expect(count).toHaveCount(0);
      }
      const frozen = scenario === "text" ? null : await clock.innerText();
      const settled = scenario === "thinking" ? "思考" : "运行完毕";
      await expect(reply).toContainText("answer-part-10 ");
      if (frozen !== null) await expect(clock).toHaveText(frozen);
      await expect(reply).toContainText("answer-part-16");
      if (frozen !== null) await expect(header.locator("[data-step-summary]")).toHaveText(settled);
      await page.reload();
      await expect(reply).toContainText("answer-part-16");
      if (frozen === null) await expect(group).toHaveCount(0);
      else {
        await expect(clock).toHaveText(frozen);
        await expect(header.locator("[data-step-summary]")).toHaveText(settled);
        await expect(count).toHaveCount(scenario === "tool" ? 1 : 0);
      }
    });
  }
}

test("the live tool count and clock end the caption's line in each display mode", async ({
  page,
}) => {
  const sessionId = await createSession(page, "smokeliveworkalignment", "always-ask", "modern");
  await send(page, "ten-step work history");
  const group = activityRoot(page),
    header = group.locator("[data-group-header]");
  for (const lang of ["en", "zh"]) {
    for (const activityDisplayMode of ["standard", "expanded", "compact"]) {
      await setAccountPrefs(page.request, { lang, activityDisplayMode, toolAliases: false });
      await page.reload();
      await expect(group).toHaveAttribute("data-step-view", activityDisplayMode);
      await expect(header.locator("[data-step-count]")).toHaveText(
        lang === "zh" ? "1 步" : "1 step",
      );
      await expect(header).not.toHaveAttribute("data-step-terminal");
      await expect(header).toContainText(lang === "zh" ? "等你审批" : "Waiting for you");
      for (const width of [1280, 320]) {
        await page.setViewportSize({ width, height: 800 });
        const geometry = await header.evaluate((el) => {
          const summary = el.querySelector("[data-step-summary]").getBoundingClientRect();
          const tally = el.querySelector("[data-step-count]");
          // While it waits, work of a few milliseconds has no clock: the count ends the line then.
          const timer = el.querySelector("[data-step-elapsed] [data-slot=elapsed-time]") ?? tally;
          const styles = (node) => {
            const css = getComputedStyle(node);
            return [
              css.fontFamily,
              css.fontSize,
              css.fontWeight,
              css.fontVariantNumeric,
              css.lineHeight,
            ];
          };
          const count = tally.getBoundingClientRect(),
            clock = timer.getBoundingClientRect();
          return {
            afterSummary: count.left - summary.right,
            afterCount: timer === tally ? null : clock.left - count.right,
            baseline: Math.abs(count.bottom - clock.bottom),
            right: clock.right,
            // The figures end the line, against its chevron.
            toEnd:
              el.querySelector('[data-slot="trace-chevron"]').getBoundingClientRect().left -
              clock.right,
            countStyle: styles(tally),
            clockStyle: styles(timer),
          };
        });
        // A phone's line has room for the clock alone.
        if (width < 640) await expect(header.locator("[data-step-count]")).toBeHidden();
        if (width < 640 && geometry.afterCount === null) continue;
        expect(geometry.toEnd).toBeGreaterThanOrEqual(0);
        expect(geometry.toEnd).toBeLessThan(18);
        expect(geometry.right).toBeLessThanOrEqual(width);
        if (width < 640) continue;
        expect(geometry.afterSummary).toBeGreaterThanOrEqual(0);
        if (geometry.afterCount !== null) {
          expect(geometry.afterCount).toBeGreaterThan(0);
          expect(geometry.afterCount).toBeLessThan(18);
        }
        expect(geometry.baseline).toBeLessThanOrEqual(1);
        expect(geometry.countStyle).toEqual(geometry.clockStyle);
        expect(geometry.countStyle).toContain("tabular-nums");
      }
    }
  }
  await expect(await page.request.post(`/api/sessions/${sessionId}/abort`, { data: {} })).toBeOK();
  await expect(header.locator("[data-step-summary]")).toHaveText("已停止");
  await page.reload();
  await expect(header.locator("[data-step-summary]")).toHaveText("已停止");
});

test("reopened ten-step history keeps its compact header together on desktop and narrow screens", async ({
  page,
}) => {
  await createSession(page, "smokeworkhistory", "allow-all", "doodle");
  await setAccountPrefs(page.request, { activityDisplayMode: "compact", toolAliases: false });
  await page.reload();
  await send(page, "ten-step work history");
  await expect(page.getByText("The review notes are ready.", { exact: true })).toBeVisible();
  const group = activityRoot(page),
    head = group.locator("[data-group-header]"),
    count = head.locator("[data-step-count]"),
    elapsed = head.locator("[data-step-elapsed]"),
    arrow = head.locator('[data-slot="trace-chevron"]'),
    // What is drawn: the box around it is higher than wide, and lies on its side once it has turned.
    drawn = arrow.locator("svg"),
    rows = activityRows(group);
  for (const [lang, n] of [
    ["zh", "10 步"],
    ["en", "10 steps"],
  ]) {
    const positions = new Map();
    let time;
    for (const activityDisplayMode of ["standard", "expanded", "compact"]) {
      await setAccountPrefs(page.request, { lang, activityDisplayMode });
      await page.reload();
      await expect(group).toHaveAttribute("data-step-view", activityDisplayMode);
      await expect(head).toHaveAttribute("data-step-terminal");
      await expect(head.locator("[data-step-summary]")).toHaveText(
        lang === "zh" ? "运行完毕" : "Done",
      );
      await expect(head).not.toContainText("read_file");
      await expect(count).toHaveText(n);
      await expect(rows).toHaveCount(activityDisplayMode === "expanded" ? 20 : 0);
      time ??= await elapsed.locator("[data-slot=elapsed-time]").innerText();
      await expect(elapsed.locator("[data-slot=elapsed-time]")).toHaveText(time);
      for (const width of [1280, 390, 320]) {
        await page.setViewportSize({ width, height: 800 });
        // Measured at rest: a turning arrow's box is wider than the arrow.
        await expect.poll(() => arrow.evaluate((el) => el.getAnimations().length)).toBe(0);
        const [box, title, tally, clock, toggle] = await Promise.all(
          [head, head.locator("[data-step-summary]"), count, elapsed, drawn].map((el) =>
            el.boundingBox(),
          ),
        );
        // A phone's line has room for the clock alone.
        if (width < 640) expect(tally).toBeNull();
        const figures = tally === null ? [clock] : [tally, clock];
        // An open head is padded for when it sticks, and pulled back by as much: its words stay put.
        const pad = await head.evaluate((el) => parseFloat(getComputedStyle(el).paddingTop));
        const offsets = figures.flatMap((part) => [part.x - box.x, part.y - box.y - pad]);
        const reference = positions.get(width) ?? offsets;
        positions.set(width, reference);
        for (const [i, value] of offsets.entries()) {
          expect(Math.abs(value - reference[i])).toBeLessThanOrEqual(1);
        }
        for (const part of [...figures, toggle]) {
          expect(part.x).toBeGreaterThanOrEqual(box.x);
          expect(part.x + part.width).toBeLessThanOrEqual(Math.min(width, box.x + box.width) + 1);
          expect(Math.abs(part.y + part.height / 2 - (title.y + title.height / 2))).toBeLessThan(5);
        }
        if (tally !== null) expect(clock.x - tally.x - tally.width).toBeLessThan(18);
        expect(toggle.x - clock.x - clock.width).toBeLessThan(18);
        await expect(head.locator("button,input")).toHaveCount(0);
      }
    }
    await head.focus();
    await page.keyboard.press("Enter");
    await expect(rows).toHaveCount(20);
    const firstThinking = rows.first().locator("button[aria-expanded]").first();
    for (const height of [800, 740]) {
      await page.setViewportSize({ width: 320, height });
      await firstThinking.click();
      await expect(rows.first()).toContainText("Reviewing item 1.");
      await firstThinking.click();
    }
    await expect(elapsed.locator("[data-slot=elapsed-time]")).toHaveText(time);
  }
});

test("the reply form stays inside the conversation and fills the composer from the keyboard", async ({
  page,
}) => {
  await createSession(page, "smokea2uireview", "allow-all");
  await send(page, "prepare the A2UI review card");
  const card = page.locator('[data-a2ui="form"]');
  for (const [width, themeId, themeMode] of [
    [1280, "modern", "dark"],
    [320, "doodle", "light"],
  ]) {
    await setAccountPrefs(page.request, { themeId, themeMode });
    await page.setViewportSize({ width, height: 800 });
    await page.reload();
    await expect(
      page.getByText("Review the changes before scheduling the release.", { exact: true }),
    ).toBeVisible();
    await expect(card.getByText("Review request", { exact: true })).toBeVisible();
    const surface = await card.evaluate((el) => {
      const { boxShadow, backgroundColor } = getComputedStyle(el);
      const { left, right } = el.getBoundingClientRect();
      return {
        // The card's edge is a ring, a shadow of one pixel all round: [colour, its width].
        ring: boxShadow.match(/((?:rgb|oklch|oklab|color)[^)]*\)) 0px 0px 0px ([1-9][\d.]*)px/),
        inset: el.querySelector("input").getBoundingClientRect().left - left,
        fill: backgroundColor,
        width: el.clientWidth,
        content: el.scrollWidth,
        right,
      };
    });
    expect(surface.ring, "the card has an edge").not.toBeNull();
    expect(surface.ring[1], "and it can be seen").not.toMatch(/, 0\)$|\/ 0\)$/);
    expect(surface.inset).toBeGreaterThanOrEqual(8);
    expect(surface.fill).not.toEqual("rgba(0, 0, 0, 0)");
    expect(surface.content).toBeLessThanOrEqual(surface.width + 1);
    expect(surface.right).toBeLessThanOrEqual(width);
  }
  const composer = page.locator('[data-slot="composer"] textarea:visible');
  const reviewer = card.getByRole("textbox", { name: /Reviewer/ });
  // Its button always answers: with the needed field empty, the field says so and has the keyboard,
  // and nothing goes into the message box.
  await card.getByRole("button", { name: "Use answers" }).click();
  await expect(card.getByText("请填写这一项", { exact: true })).toBeVisible();
  await expect(reviewer).toHaveAttribute("aria-invalid", "true");
  await expect(reviewer).toBeFocused();
  await expect(composer).toHaveValue("");
  await reviewer.fill("Morgan");
  await reviewer.press("Enter");
  await expect(composer).toHaveValue(/Reviewer.*Morgan/);
  await expect(
    page.getByText("Send the review when you are ready.", { exact: true }),
  ).toBeVisible();
});
