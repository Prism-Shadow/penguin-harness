/**
 * End-to-end test for the plugin library (locale zh-CN):
 * - the App Center shows the "插件市场" ("Plugins") system app, and the page renders the library's
 *   plugins as store cards under tabs — All first, then one per category (the category name
 *   follows the UI language — when the server ships a Chinese group name it's "Agent 自进化 /
 *   办公效率 / 软件开发 / AI 应用开发", falling back to English by default); a category tab narrows the grid and
 *   names itself in the address; a card's button starts a plugin an Agent has, and its facts count
 *   the Agents using it; a plugin's page opens at its own address, its icon the plugin's custom
 *   icon (its icon.svg, served by URL and drawn as a mask in the text colour, never inlined; not
 *   the book fallback), and Back returns to the market;
 * - the plugin's agents list, from its page's count: an Agent row + Install / Installed
 *   and explicit owner-only Uninstall action, with optimistic updates on install/uninstall; its first row,
 *   「新建空白 Agent」, opens Create Agent over it prefilled with the plugin, and the Agent it
 *   creates joins the list installed while the list stays open;
 * - Quick start, at the head of a plugin's page, is gated on the currently selected agent having
 *   the skill installed (here the current agent is default_agent; the fixture removes
 *   agent-company, so its quick start is disabled);
 * - "Quick invoke" navigates to /chat/new (default_agent), **prefilling** the invoke text in the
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
  "agent-evaluation",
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

// The path prefix of the default book icon (used as a fallback): the group header has no icon,
// and the card renders a custom icon.svg — neither spot should show this fallback path.
const BOOK_PATH_PREFIX = "M2 3h6a4";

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

  // —— Plugin library page: the App Center's system app, the category tabs, a grid of cover cards ——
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
  const card = (name) => page.locator(`article[data-plugin="${name}"]`);
  // All shelves the categories; a search lists every match in one grid.
  const search = page.getByPlaceholder("搜索插件");
  for (const s of PLUGINS) {
    await search.fill(s);
    await expect(card(s)).toBeVisible();
  }
  await search.fill("");
  // The card's button starts the plugin on the Agent that has it; its facts count the Agents.
  await page.getByRole("tab", { name: OFFICE_TAB }).click();
  const facts = card("data-analysis");
  await expect(facts.getByRole("button", { name: "快速开始 · 数据分析" })).toBeEnabled();
  await expect(facts.locator('[data-store="used-by"]')).toContainText(/个 Agent 在用/);
  await allTab.click();
  const plugins = (await (await page.request.get(BASE + "/api/plugins")).json()).groups.flatMap(
    (group) => group.plugins,
  );
  const brief = plugins.find((item) => item.name === "data-analysis").quickStart.promptZh;
  expect(brief).toBeTruthy();

  // The current Agent has Data Analysis. Agent Company is in the market but absent from the Agent:
  // its page's quick start waits.
  await page.goto(`${BASE}/plugins/agent-company`);
  await expect(page.getByRole("button", { name: "快速开始", exact: true }).first()).toBeDisabled();
  await page.goto(`${BASE}/plugins`);

  // The plugin's icon, on the tile beside its name in the detail: the DTO names the icon by URL,
  // and a monochrome one is drawn as a mask in the text colour (an aria-hidden span over a hidden
  // <img> of the same URL, which reports a failed load); builtin plugins each carry a custom
  // icon, not the book fallback, and none is inlined as an <svg> of its own.
  await card("default-rsi-toolkit").locator("a").first().click();
  const detail = page.locator("header:has(h1)");
  const tile = detail.locator("[data-app-icon-shape]").first();
  await expect(
    tile.locator(
      'span[aria-hidden] > img[hidden][src*="/api/plugins/default-rsi-toolkit/icon?rev="]',
    ),
  ).toHaveCount(1);
  await expect(tile.locator("span[aria-hidden] > svg")).toHaveCount(0);
  await expect(tile.locator(`svg path[d^="${BOOK_PATH_PREFIX}"]`)).toHaveCount(0);
  // The plugin's page is at its own address, and Back returns to the market.
  await expect(page).toHaveURL(/\/plugins\/default-rsi-toolkit$/);
  await page.getByRole("button", { name: "插件市场", exact: true }).click();
  await expect(page).toHaveURL(/\/plugins$/);

  // A category tab narrows the grid to its plugins, and the address names it; All brings every
  // card back.
  await page.getByRole("tab", { name: OFFICE_TAB }).click();
  await expect(page).toHaveURL(/\/plugins\?tab=office-productivity$/);
  await expect(card("data-analysis")).toBeVisible();
  await expect(card("default-rsi-toolkit")).toHaveCount(0);
  await allTab.click();
  await expect(card("default-rsi-toolkit")).toBeVisible();

  // The plugin's agents list, from its page's count, shows each Agent and its available action.
  await page.goto(`${BASE}/plugins/data-analysis`);
  await page.getByRole("button", { name: /个 Agent 已装$/ }).click();
  const dialog = page.getByRole("dialog", { name: "数据分析 的智能体" });
  // The default Agent already carries the plugin. The helper can install it.
  const uninstallDefault = page.getByRole("button", { name: "卸载 default_agent" });
  const installHelper = page.getByRole("button", { name: "添加给 Helper Agent" });
  await expect(uninstallDefault).toBeVisible();
  await expect(uninstallDefault).toContainText("卸载");
  await dialog.locator('input[value="agent_helper"]').check();
  await expect(installHelper).toBeVisible();
  // Install on the helper, then read the result from the server.
  await installHelper.click();
  const uninstallHelper = page.getByRole("button", { name: "卸载 agent_helper" });
  await expect(uninstallHelper).toBeVisible();
  await expect(uninstallHelper).toContainText("卸载");
  // Server-side truth converges: the plugin's skill really does appear in helper's installed skills.
  await expect
    .poll(async () => {
      const res = await (
        await page.request.get(`${BASE}/api/projects/${projectId}/agents/agent_helper/skills`)
      ).json();
      return res.skills.map((s) => s.name);
    })
    .toContain("data-analysis");
  // An explicit confirmation removes only the chosen Agent’s installation.
  await uninstallHelper.click();
  await page
    .getByRole("dialog", { name: "卸载 数据分析" })
    .getByRole("button", { name: "卸载", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "添加给 Helper Agent" })).toBeVisible();
  // The first row, 「新建空白 Agent」: Create Agent opens over the list with the plugin ticked;
  // once created, it closes and the new Agent is in the still-open list, installed.
  await page.getByRole("button", { name: "新建并安装" }).click();
  const createDialog = page.getByRole("dialog").filter({ hasText: "创建 Agent" });
  await expect(createDialog).toBeVisible();
  await createDialog.getByRole("textbox", { name: "Agent id", exact: true }).fill("blank_analyst");
  await createDialog.getByRole("button", { name: "创建", exact: true }).click();
  await expect(createDialog).toHaveCount(0);
  await dialog.locator('input[value="blank_analyst"]').check();
  await expect(page.getByRole("button", { name: "卸载 blank_analyst" })).toContainText("卸载");
  await expect
    .poll(async () => {
      const res = await (
        await page.request.get(`${BASE}/api/projects/${projectId}/agents/blank_analyst/skills`)
      ).json();
      return res.skills.map((s) => s.name);
    })
    .toContain("data-analysis");
  // Deleted again, so the rest of the run sees only the Agents it set up.
  expect(
    (await page.request.delete(`${BASE}/api/projects/${projectId}/agents/blank_analyst`)).ok(),
  ).toBe(true);
  // Escape closes the Modal (built into the Modal).
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  // —— Quick start: navigates to /chat/new (default_agent), prefilling the invoke text + preselecting that skill ——
  await page.goto(`${BASE}/plugins/data-analysis`);
  await page.getByRole("button", { name: "快速开始", exact: true }).first().click();
  await page.waitForURL(/\/chat\/new$/);
  const ta = page.getByRole("textbox", { name: /输入消息/ });
  // Quick invoke inserts the Chinese example exactly as the library supplied it.
  await expect(ta).toHaveValue(brief);
  // The draft belongs to default_agent (display name General Agent).
  await expect(page.getByLabel("选择 Agent")).toContainText("General Agent");

  // The toolbar's skill dropdown button: the selected-count badge is 1 (chips no longer exist; the badge is the only visible rendering).
  const skillsBtn = page.getByRole("button", { name: "技能", exact: true });
  await expect(skillsBtn).toBeVisible();
  await expect(skillsBtn).toContainText("1");

  // The default Agent receives the bundled skills. Other RSI methods require a separate install.
  const row = (name) => page.getByRole("button", { name: new RegExp(`^${name}`) });
  await skillsBtn.click();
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
  await expect(row("data-analysis")).toHaveAttribute("aria-pressed", "true");

  // Search filter: typing "sdk" leaves only penguin-sdk.
  await page.getByPlaceholder("搜索技能").fill("sdk");
  await expect(row("penguin-sdk")).toBeVisible();
  await expect(row("data-analysis")).toHaveCount(0);
  await page.getByPlaceholder("搜索技能").fill("");

  // Clicking a row toggles its selection **without closing the menu**: select penguin-sdk, then deselect it.
  await row("penguin-sdk").click();
  await expect(row("penguin-sdk")).toHaveAttribute("aria-pressed", "true");
  await expect(skillsBtn).toContainText("2");

  // —— Survives a reload (#74 comment): checking the dropdown writes into the draft immediately, so both the body and the selection persist after a reload ——
  await page.reload();
  await expect(ta).toHaveValue(brief);
  await expect(skillsBtn).toContainText("2");
  await skillsBtn.click();
  await expect(row("penguin-sdk")).toHaveAttribute("aria-pressed", "true");

  await row("penguin-sdk").click();
  await expect(row("penguin-sdk")).toHaveAttribute("aria-pressed", "false");
  await expect(skillsBtn).toContainText("1");
  // Escape closes the menu (built into the Dropdown).
  await page.keyboard.press("Escape");
  await expect(row("data-analysis")).toHaveCount(0);

  // —— Sending the prefilled body directly -> "使用技能" ("Use skills") banner + invoke text lands in the message ——
  await page.getByRole("button", { name: "发送" }).click();
  await page.waitForURL(/\/chat\/session-/);
  const sessionId = page.url().split("/chat/")[1];

  // Message stream: the block collapses into a "使用技能" ("Use skills") banner, and the
  // full brief still renders normally; the selection clears once
  // sending succeeds (the dropdown button's badge disappears).
  await expect(page.getByText(/使用技能.*data-analysis/)).toBeVisible();
  await expect(page.getByText(brief, { exact: true })).toBeVisible();
  await expect(skillsBtn).not.toContainText("1");

  // The mock LLM's fallback reply completes a full round (allow-all auto-approves exec_command).
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();

  // —— Slash invocation: typing /agent-opt shows a skill command item; pressing Enter selects it and clears the input box (without sending) ——
  await ta.fill("/agent-opt");
  await expect(page.getByRole("button", { name: /\/agent-optimization/ })).toBeVisible();
  await ta.press("Enter");
  await expect(ta).toHaveValue("");
  await expect(skillsBtn).toContainText("1");
  await skillsBtn.click();
  await expect(row("agent-optimization")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");

  // The session-state selection is likewise written into the draft (keyed by user x Session): the selection persists after a reload.
  await page.reload();
  await expect(skillsBtn).toContainText("1");
  await skillsBtn.click();
  await expect(row("agent-optimization")).toHaveAttribute("aria-pressed", "true");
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
