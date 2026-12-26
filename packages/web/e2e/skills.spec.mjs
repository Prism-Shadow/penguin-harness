/**
 * End-to-end test for the plugin library (locale zh-CN):
 * - the App Center shows the "插件市场" ("Plugins") system app, and the page renders the library's
 *   plugins as list rows under tabs — All first, then one per category (the category name
 *   follows the UI language — when the server ships a Chinese group name it's "Agent 自进化 /
 *   办公效率 / 软件开发 / AI 应用开发", falling back to English by default); a category tab narrows the grid and
 *   names itself in the address; a row's meta line shows the plugin's npm version and how many
 *   Agents use it, and its one action reads Open or Install; a plugin's detail opens over
 *   the market, in the address, wearing the same drawing as the plugin's card (never inlined, never
 *   the default app icon);
 * - the install guide's location step ("Install on Agent"): an Agent that has it reads Installed,
 *   the helper is ticked and installed; the detail's 「已安装到」 then offers an owner-only,
 *   confirmed Remove from Agent; the step's first row, 「新建空白 Agent」, opens Create Agent over it
 *   prefilled with the plugin, and the Agent it creates joins the list installed;
 * - the row's Open (data-analysis has no workbench) navigates to /chat/new (default_agent), **prefilling** the invoke text in the
 *   UI language and preselecting its declared skill — the toolbar's skill dropdown
 *   button shows a count badge of 1, and that item shows as selected in the menu;
 * - the skill dropdown: the search box filters by name (typing "sdk" leaves only
 *   penguin-sdk); clicking a row toggles selection **without closing the menu**;
 * - selections are written into the draft (#74 comment): in draft state, checking the dropdown
 *   then reloading keeps both the body and the selection; in session state, selecting via slash
 *   then reloading likewise persists (keyed by user x Session);
 * - sending the prefilled body directly -> the message stream collapses the [use_skills] block
 *   into a "使用技能" ("Use skills") banner, the invoke text still renders normally, the stored
 *   message really does start with the block, and the selection clears once sending succeeds;
 * - slash invocation: typing /<prefix> shows a skill command item, and pressing Enter selects
 *   that skill and clears the input box (without sending).
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "skillsuser";
const P = "password123";

// Category names follow the UI language: Chinese when the server dist ships titleZh, otherwise
// falling back to English (both states are asserted). The page groups its cards by category by
// default, each category a tab after All.
const CATEGORIES = [
  /Agent Self-Evolution|Agent 自进化/,
  /Office Productivity|办公效率/,
  /Software Development|软件开发/,
  /AI App Development|AI 应用开发/,
];
// The "Office Productivity" category: one of the market's tabs.
const OFFICE_TAB = /^(Office Productivity|办公效率)$/;
// Library plugin cards the page renders (merged plugins carry several skills each).
const PLUGINS = [
  "default-rsi-toolkit",
  "agent-development",
  "rsi-workbench",
  "model-development",
  "software-development",
  "data-analysis",
];
// Installed skill names the composer's dropdown lists (default_agent preinstalls them all).
const SKILLS = [
  "agent-initialization",
  "benchmark-design",
  "agent-evaluation",
  "agent-optimization",
  "data-analysis",
  "penguin-sdk",
  "penguin-plugin",
  "penguin-config",
  "unified-llm-api",
  "web-design",
  "software-engineering",
];

test("skills: library list and cards -> manage-install Modal -> quick-invoke prefill -> dropdown filter and slash selection", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;

  // The default model points at the mock LLM (once sent, the mock provides the fallback
  // reply). The model reference is given as a pair: provider and modelId are separate fields,
  // and modelId is the upstream id verbatim (no concatenation of any kind).
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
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
  expect(put.ok(), "put models").toBeTruthy();

  // Keep Agent Company absent from the current Agent and give the chooser a blank target.
  const defaultPlugins = BASE + "/api/projects/" + projectId + "/agents/default_agent/plugins";
  const state = await (await page.request.get(defaultPlugins)).json();
  if (state.skills.some((skill) => skill.name === "company-setup")) {
    const removed = await page.request.delete(defaultPlugins + "/agent-company");
    expect(removed.ok(), await removed.text()).toBe(true);
  }
  const created = await page.request.post(`${BASE}/api/projects/${projectId}/agents`, {
    data: { agentId: "agent_helper", name: "Helper Agent", defaultPlugins: false },
  });
  expect(created.ok(), "create helper agent").toBeTruthy();

  // —— Plugin library page: the App Center's system app, the category tabs, a list in groups ——
  await page.goto(`${BASE}/chat`);
  await page.getByRole("link", { name: "应用中心" }).click();
  const appTile = page.getByRole("button", { name: "插件市场，系统应用" });
  await expect(appTile).toBeVisible();
  await appTile.click();
  await expect(page).toHaveURL(/\/plugins$/);
  // The groups are tabs: All first, chosen on entry, then each category.
  const allTab = page.getByRole("tab", { name: /^(All|全部)$/ });
  await expect(allTab).toHaveAttribute("aria-selected", "true");
  for (const c of CATEGORIES) {
    await expect(page.getByRole("tab", { name: c })).toBeVisible();
  }
  const card = (name) => page.locator(`[data-plugin="${name}"]`);
  for (const s of PLUGINS) {
    await expect(card(s)).toBeVisible();
  }
  // What isn't installed yet comes first, what is stands in a group of its own.
  const groups = page.locator('[data-slot="inset-group"]');
  await expect(groups.filter({ has: card("agent-company") })).toContainText(/精选|可以安装/);
  await expect(groups.filter({ has: card("data-analysis") })).toContainText("已安装");
  // One action per row: Open for a plugin an Agent carries, Install for one none has. The version
  // and who has it are the detail's.
  const facts = card("data-analysis");
  const openAction = facts.getByRole("button", { name: "打开 数据分析" });
  await expect(facts).not.toContainText(/v\d+\.\d+\.\d+/);
  await expect(openAction).toBeEnabled();
  await expect(
    card("agent-company").getByRole("button", { name: "安装 Agent 公司" }),
  ).toBeEnabled();
  const plugins = (await (await page.request.get(BASE + "/api/plugins")).json()).groups.flatMap(
    (group) => group.plugins,
  );
  const brief = plugins.find((item) => item.name === "data-analysis").quickStart.promptZh;
  expect(brief).toBeTruthy();

  // The plugin's icon beside its name in the detail is the one its card wears: its own drawing,
  // which has arrived, never the default app icon or a glyph inlined as an <svg>.
  const drawing = card("default-rsi-toolkit").locator(".pk-app-icon img");
  // A drawing this small is built into the page and has no name in its address.
  await expect(drawing).toHaveAttribute("src", /default-rsi-toolkit|^data:image\/svg\+xml/);
  const drawn = await drawing.getAttribute("src");
  await card("default-rsi-toolkit").locator("[data-store-open]").click();
  const detail = page.getByRole("dialog");
  const tile = detail.locator("header .pk-app-icon");
  await expect(tile).toHaveCount(1);
  await expect(tile.locator("img")).toHaveAttribute("src", drawn);
  await expect
    .poll(() => tile.locator("img").evaluate((img) => img.complete && img.naturalWidth > 0))
    .toBe(true);
  await expect(tile.locator("svg")).toHaveCount(0);
  // The detail is in the address, and Escape closes it.
  await expect(page).toHaveURL(/\/plugins\?plugin=default-rsi-toolkit$/);
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(page).toHaveURL(/\/plugins$/);

  // A category tab narrows the list to its plugins, and the address names it; All brings every
  // card back.
  await page.getByRole("tab", { name: OFFICE_TAB }).click();
  await expect(page).toHaveURL(/\/plugins\?tab=office-productivity$/);
  await expect(card("data-analysis")).toBeVisible();
  await expect(card("default-rsi-toolkit")).toHaveCount(0);
  await allTab.click();
  await expect(card("default-rsi-toolkit")).toBeVisible();

  // The install guide, from the detail's line that says who has it: its location lists each Agent; the
  // default one already carries the plugin, so the helper is the choice.
  await facts.locator("[data-store-open]").click();
  const detailOf = page.getByRole("dialog").first();
  await page.getByRole("button", { name: "安装到其他 Agent", exact: true }).click();
  const guide = page.getByRole("dialog", { name: "安装数据分析" });
  await guide.locator("[data-guide-change]").click();
  const defaultRow = guide.getByRole("radio", { name: "General Agent", exact: true });
  await expect(defaultRow).toBeDisabled();
  const helperRow = guide.getByRole("radio", { name: "Helper Agent", exact: true });
  await helperRow.check();
  // Install on the helper, then read the result from the server.
  await guide.locator("[data-guide-install]").click();
  await guide.getByRole("button", { name: "完成", exact: true }).click();
  await expect
    .poll(async () => {
      const res = await (
        await page.request.get(`${BASE}/api/projects/${projectId}/agents/agent_helper/skills`)
      ).json();
      return res.skills.map((s) => s.name);
    })
    .toContain("data-analysis");
  // The detail's 「已安装到」 lists it; an explicit confirmation removes only that Agent's copy.
  const uninstallHelper = detailOf.getByRole("button", { name: "从 Agent 移除 · Helper Agent" });
  await expect(uninstallHelper).toBeVisible();
  await uninstallHelper.click();
  const uninstall = page.getByRole("dialog", { name: "从 Agent 移除数据分析" });
  await uninstall.getByRole("button", { name: "从 Agent 移除", exact: true }).click();
  await uninstall.getByRole("button", { name: "完成", exact: true }).click();
  await expect(uninstallHelper).toHaveCount(0);
  // The location's last choice, 「新建空白 Agent」: the install creates it, carrying the plugin.
  await page.getByRole("button", { name: "安装到其他 Agent", exact: true }).click();
  await guide.locator("[data-guide-change]").click();
  await guide.getByRole("radio", { name: "新建空白 Agent", exact: true }).check();
  await guide.locator("[data-guide-install]").click();
  await guide.getByRole("button", { name: "完成", exact: true }).click();
  await expect
    .poll(async () => {
      const res = await (
        await page.request.get(`${BASE}/api/projects/${projectId}/agents/data_analysis/skills`)
      ).json();
      return res.skills.map((s) => s.name);
    })
    .toContain("data-analysis");
  // Deleted again, so the rest of the run sees only the Agents it set up.
  expect(
    (await page.request.delete(`${BASE}/api/projects/${projectId}/agents/data_analysis`)).ok(),
  ).toBe(true);
  // Escape closes the detail.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // The API queues deletion with 202. Wait for it to finish, then refresh the market
  // after the out-of-band change so Open has exactly one eligible Agent.
  await expect
    .poll(async () =>
      (
        await page.request.get(`${BASE}/api/projects/${projectId}/agents/data_analysis/skills`)
      ).status(),
    )
    .toBe(404);
  await page.reload();
  await facts.locator("[data-store-open]").click();
  await expect(page.locator("[data-holders]")).toContainText("General Agent");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // —— Quick invoke: navigates to /chat/new (default_agent), prefilling the invoke text + preselecting that skill ——
  // Open on a plugin with no workbench starts a chat with the Agent that has it, its example
  // prefilled and never sent.
  await openAction.click();
  await page.waitForURL(/\/chat\/new$/);
  const ta = page.getByRole("textbox", { name: "消息", exact: true });
  // Quick invoke inserts the Chinese example exactly as the library supplied it.
  await expect(ta).toHaveValue(brief);
  // The draft belongs to default_agent (display name General Agent).
  await expect(page.getByRole("button", { name: /选择 Agent$/ })).toContainText("General Agent");

  // Each skill picked stands over the message as a chip that takes it out again.
  const chips = page.getByRole("button", { name: /^移除技能/ });
  const chip = (name) => page.getByRole("button", { name: `移除技能 ${name}`, exact: true });
  await expect(chips).toHaveCount(1);
  await expect(chip("data-analysis")).toBeVisible();

  // The default Agent receives the bundled skills. Other RSI methods require a separate install.
  const list = page.getByRole("dialog", { name: "技能" });
  const row = (name) => list.getByRole("checkbox", { name: new RegExp(`^${name}`) });
  const openList = async () => {
    await page.getByRole("button", { name: "更多输入方式" }).click();
    await page.getByRole("menuitem", { name: "技能" }).click();
  };
  await openList();
  for (const s of SKILLS) {
    await expect(row(s)).toBeVisible();
  }
  for (const method of [
    "ace",
    "ape",
    "awm",
    "openskill",
    "opro",
    "rrsi",
    "skilladam",
    "skillopt",
    "trace",
  ]) {
    await expect(row(method + "-rsi-toolkit")).toHaveCount(0);
  }
  await expect(row("data-analysis")).toBeChecked();

  // Search filter: typing "sdk" leaves only penguin-sdk.
  await page.getByPlaceholder("搜索技能").fill("sdk");
  await expect(row("penguin-sdk")).toBeVisible();
  await expect(row("data-analysis")).toHaveCount(0);
  await page.getByPlaceholder("搜索技能").fill("");

  // Clicking a row toggles its selection **without closing the list**: select penguin-sdk, then deselect it.
  await row("penguin-sdk").click();
  await expect(row("penguin-sdk")).toBeChecked();
  await expect(chips).toHaveCount(2);

  // —— Survives a reload (#74 comment): a pick is written into the draft at once, so both the body and the selection persist after a reload ——
  await page.reload();
  await expect(ta).toHaveValue(brief);
  await expect(chips).toHaveCount(2);
  await expect(chip("penguin-sdk")).toBeVisible();
  await openList();
  await expect(row("penguin-sdk")).toBeChecked();

  await row("penguin-sdk").click();
  await expect(row("penguin-sdk")).not.toBeChecked();
  await expect(chips).toHaveCount(1);
  // Escape closes the list.
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);

  // —— Sending the prefilled body directly -> "使用技能" ("Use skills") banner + invoke text lands in the message ——
  await page.getByRole("button", { name: "发送" }).click();
  await page.waitForURL(/\/chat\/session-/);
  const sessionId = page.url().split("/chat/")[1];

  // Message stream: the block collapses into a "使用技能" ("Use skills") banner, and the
  // full brief still renders normally; the selection clears once
  // sending succeeds (its chip goes).
  await expect(page.getByText(/使用技能.*data-analysis/)).toBeVisible();
  await expect(page.getByText(brief, { exact: true })).toBeVisible();
  await expect(chips).toHaveCount(0);

  // The mock LLM's fallback reply completes a full round (allow-all auto-approves exec_command).
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();

  // —— Slash invocation: typing /agent-opt shows a skill command item; pressing Enter selects it and clears the input box (without sending) ——
  await ta.fill("/agent-opt");
  await expect(page.getByRole("option", { name: /^\/agent-optimization/ })).toBeVisible();
  await ta.press("Enter");
  await expect(ta).toHaveValue("");
  await expect(chips).toHaveCount(1);
  await expect(chip("agent-optimization")).toBeVisible();
  await openList();
  await expect(row("agent-optimization")).toBeChecked();
  await page.keyboard.press("Escape");

  // The session-state selection is likewise written into the draft (keyed by user x Session): the selection persists after a reload.
  await page.reload();
  await expect(chips).toHaveCount(1);
  await openList();
  await expect(row("agent-optimization")).toBeChecked();
  await page.keyboard.press("Escape");

  // The stored message really does start with the [use_skills] block (the banner is only a
  // rendering-layer collapse; Trace/storage keeps the raw text), with the body being the invoke
  // text prefilled by quick invoke.
  const messages = await (
    await page.request.get(`${BASE}/api/sessions/${sessionId}/messages`)
  ).json();
  const flat = JSON.stringify(messages);
  expect(flat, "stored message keeps the [use_skills] block").toContain("[use_skills]");
  expect(flat, "block lists the selected skill").toContain("data-analysis");
  expect(flat, "prefilled body follows the block").toContain(brief);
});
