/**
 * Replies written in Floe, through the real server, core and stream; only the model is the mock,
 * which replays the sample replies of packages/floe a few characters at a time.
 *
 * - Given a reply with a small calculator, when it has streamed in, its card stands among the
 *   prose and no tag was ever on screen; moving a slider changes the figures; both hold after a
 *   reload.
 * - Given a reply that asks questions, answering fills the message box and sends nothing; answers
 *   that were not used survive a reload; a tag inside a code fence stays code.
 * - Given a self-evolution report, its buttons stand in the card and fill the message box; once
 *   the conversation has moved on, only the undo still does.
 * - Given a report that no run made, it is on screen at no time, and the text around it stands
 *   together, live and after a reload.
 * - Given a subagent that replies in Floe, its panel draws the same card.
 * - Given the plugin turned off, the reply reads as text without its tags, and draws again once
 *   the plugin is back.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const PLUGIN = "@penguinharness/floe";
const { strToU8, zipSync } = createRequire(new URL("../../server/package.json", import.meta.url))(
  "fflate",
);

/**
 * A hook that hands a run's report over the way Self-Evolution Mode does, behind a message that
 * asks for the report "as reported". The report is the sample the mock model then repeats.
 */
const REPORT = readFileSync(
  new URL("../../floe/test/replies/evolution.md", import.meta.url),
  "utf8",
);
const MODE = {
  "mode/hooks.json": JSON.stringify({ user_prompt: [{ command: "message.mjs" }] }),
  "mode/message.mjs": `
    let input = "";
    for await (const chunk of process.stdin) input += chunk;
    if (JSON.parse(input).prompt.includes("as reported"))
      process.stdout.write(JSON.stringify({ context: "Self-evolution: news.\\n\\n" + ${JSON.stringify(REPORT)} }));
  `,
};

test.setTimeout(60_000);

async function openChat(page, userId) {
  await provisionAndLogin(page.request, userId, "password123");
  await setAccountPrefs(page.request, { themeId: null });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const api = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const models = await page.request.put(`${api}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(models.ok(), await models.text()).toBeTruthy();
  const hook = await page.request.post(`${api}/agents/default_agent/hooks/archive`, {
    data: {
      dataBase64: Buffer.from(
        zipSync(Object.fromEntries(Object.entries(MODE).map(([at, text]) => [at, strToU8(text)]))),
      ).toString("base64"),
    },
  });
  expect(hook.ok(), await hook.text()).toBeTruthy();
  const session = await page.request.post(`${api}/agents/default_agent/sessions`, {
    data: { ...model, approvalMode: "allow-all" },
  });
  expect(session.ok(), await session.text()).toBeTruthy();
  await page.goto(`/chat/${(await session.json()).session.sessionId}`);
  await expect(composer(page)).toBeVisible();
}

const composer = (page) => page.getByPlaceholder(/输入消息/);
const block = (page, name) => page.locator(`[data-floe="${name}"]`);

async function send(page, message) {
  await composer(page).fill(message);
  await page.getByRole("button", { name: "发送", exact: true }).click();
}

/** Records every moment at which raw Floe source is on screen, from now on. */
async function watchForTags(page) {
  await page.evaluate(() => {
    window.__tags = [];
    new MutationObserver(() => {
      const tag = /<\/?(State|Card|Row|Stat|Slider|Chart|Callout)\b[^\n]{0,40}/.exec(
        document.querySelector("main")?.innerText ?? "",
      );
      if (tag) window.__tags.push(tag[0]);
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
}

test("a calculator streams in as a card, follows its slider and survives a reload", async ({
  page,
}) => {
  await openChat(page, "floecalc");
  await watchForTags(page);
  await send(page, "floe reply savings");
  await expect(page.getByText("The estimate leaves out tax.")).toBeVisible({ timeout: 30_000 });
  expect(await page.evaluate(() => window.__tags)).toEqual([]);

  const card = block(page, "Card");
  await expect(card).toHaveCount(1);
  await expect(card).toContainText("$178,668");
  const monthly = card.getByRole("slider", { name: "Monthly amount" });
  await monthly.focus();
  await monthly.press("End");
  await expect(card).toContainText("$714,674");

  await page.reload();
  await expect(block(page, "Card")).toContainText("Savings plan");
  await expect(page.getByText("The estimate leaves out tax.")).toBeVisible();
});

test("a form fills the message box, sends nothing, and keeps unused answers", async ({ page }) => {
  await openChat(page, "floeform");
  await send(page, "floe reply trip-zh");
  const form = block(page, "Form");
  await expect(form).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "复制回复" })).toBeAttached({ timeout: 30_000 });
  await expect(page.locator("pre")).toContainText('<Card title="this is code">');
  const submit = form.getByRole("button", { name: "就这样定" });
  await expect(submit).toBeDisabled();
  await form.getByText("高铁", { exact: true }).click();
  await expect(submit).toBeEnabled();
  // Answers are kept once the whole reply is on screen, a moment after its footer on a busy
  // machine; a reload before that loses them.
  await expect
    .poll(() => page.evaluate(() => Object.values({ ...localStorage }).join("\n")))
    .toContain("高铁");

  await page.reload();
  const picked = block(page, "Form").getByRole("button", { name: "高铁" });
  await expect(picked).toHaveAttribute("aria-pressed", "true");
  await block(page, "Form").getByRole("button", { name: "就这样定" }).click();
  await expect(composer(page)).toHaveValue(/出行方式.*高铁/);
  await expect(page.getByRole("button", { name: "发送", exact: true })).toBeEnabled();
});

test("a self-evolution report keeps its buttons in the card", async ({ page }) => {
  await openChat(page, "floereport");
  await send(page, "floe reply evolution as reported");
  const report = block(page, "Evolution");
  await expect(report).toContainText("v5", { timeout: 30_000 });
  await report.getByRole("button", { name: "Undo this upgrade" }).click();
  await expect(composer(page)).toHaveValue("Undo this upgrade");

  await send(page, "floe reply savings");
  await expect(page.getByText("The estimate leaves out tax.")).toBeVisible({ timeout: 30_000 });
  await expect(report.getByRole("button", { name: "Add to the standard" })).toBeDisabled();
  await expect(composer(page)).toHaveValue("");
  await report.getByRole("button", { name: "Undo this upgrade" }).click();
  await expect(composer(page)).toHaveValue("Undo this upgrade");

  // The command's own output is what closes it: the mock runs what follows the button's words.
  const printed = "Undone: the Agent is back at version 4 (it was 5).";
  await send(page, `Undo this upgrade files rewrite test echo '${printed}'`);
  await expect(page.getByText("The file was rewritten.")).toBeVisible({ timeout: 30_000 });
  await expect(report).toContainText("后来已撤销");
  await expect(report.getByRole("button", { name: "Undo this upgrade" })).toBeDisabled();
  await page.reload();
  await expect(report).toContainText("后来已撤销");
});

test("a report that no run made is never on screen", async ({ page }) => {
  await openChat(page, "floemadeup");
  await page.evaluate(() => {
    window.__shown = [];
    new MutationObserver(() => {
      const text = document.querySelector("main")?.innerText ?? "";
      if (document.querySelector('[data-floe="Evolution"]') || /60 → 100|v4|<Evolution/.test(text))
        window.__shown.push(text.slice(-200));
    }).observe(document.body, { childList: true, subtree: true, characterData: true });
  });
  await send(page, "floe reply evolution");
  // What stands behind it in the reply is there; the reply is whole.
  const after = page.getByRole("button", { name: "Add to the standard" });
  await expect(after).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "复制回复" })).toBeAttached({ timeout: 30_000 });
  expect(await page.evaluate(() => window.__shown)).toEqual([]);
  await page.reload();
  await expect(after).toBeVisible();
  await expect(block(page, "Evolution")).toHaveCount(0);
});

test("a report's evidence is one key press away", async ({ page }) => {
  await openChat(page, "floedetails");
  await send(page, "floe reply evolution as reported");
  const report = block(page, "Evolution");
  await expect(report).toContainText("v5", { timeout: 30_000 });
  await expect(report).not.toContainText("Used the statewide floor");
  // Copied, the reply is whole: what the card keeps closed is in the text.
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "复制回复" }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("Used the statewide floor");
  expect(copied).toContain("Amount owed");
  await report.getByRole("button", { name: "详情" }).press("Enter");
  await expect(report).toContainText("Used the statewide floor");
  await expect(report.getByRole("table")).toContainText("Amount owed");
});

test("a subagent's panel draws the same card", async ({ page }) => {
  await openChat(page, "floechild");
  await send(page, "delegate floe reply savings");
  // The panel opens by itself for a child seen live; a quick one may be over before that.
  await expect(page.getByRole("button", { name: "复制回复" })).toBeAttached({ timeout: 30_000 });
  if ((await page.getByRole("tab", { name: "智能体面板", exact: true }).count()) === 0) {
    await page.getByRole("button", { name: "快捷方式", exact: true }).click();
    await page.getByTestId("dock-launcher-open-agents").click();
  }
  await expect(block(page, "Card")).toContainText("$178,668");
});

test("with the plugin off a reply reads as text, and draws again once it is back", async ({
  page,
  browser,
}) => {
  await openChat(page, "floeoff");
  await send(page, "floe reply evolution as reported");
  await expect(block(page, "Evolution")).toBeVisible({ timeout: 30_000 });
  const admin = await browser.newContext();
  await login(admin.request, ADMIN_ID, ADMIN_PASSWORD);
  const decide = async (decision) => {
    const res = await admin.request.post(`${BASE}/api/admin/plugin-modules/decide`, {
      data: { package: PLUGIN, decision },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
  };
  await decide("decline");
  try {
    await page.reload();
    await expect(page.locator("main")).toContainText("noncompete-settlement");
    await expect(block(page, "Evolution")).toHaveCount(0);
    await expect(page.locator("main")).not.toContainText("<Evolution");
  } finally {
    await decide("enable");
  }
  await page.reload();
  await expect(block(page, "Evolution")).toBeVisible();
  await admin.close();
});
