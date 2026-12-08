/**
 * End-to-end test for the plugin library (locale zh-CN):
 * - the App Center shows the "插件市场" ("Plugins") system app, and the page renders the library's
 *   plugins as list rows under tabs — All first, then one per category (the category name
 *   follows the UI language — when the server ships a Chinese group name it's "Agent 自进化 /
 *   办公效率 / 软件开发 / AI 应用开发", falling back to English by default); a category tab narrows the grid and
 *   names itself in the address; a row's meta line shows the plugin's npm version and how many
 *   Agents use it, and its one action reads Open or Install; a plugin's detail opens over
 *   the market, in the address, its tile carrying the plugin's custom icon (its icon.svg, served
 *   by URL and drawn as a mask in the text colour, never inlined; not the book fallback);
 * - the install guide's location step ("Install on Agent"): an Agent that has it reads Installed,
 *   the helper is ticked and installed; the detail's 「已安装到」 then offers an owner-only,
 *   confirmed Uninstall; the step's first row, 「新建空白 Agent」, opens Create Agent over it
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
  const card = (name) => page.locator(`[data-plugin="${name}"]`);
  for (const s of PLUGINS) {
    await expect(card(s)).toBeVisible();
  }
  // One action per row: Open for a plugin an Agent carries, Install for one none has; the meta
  // line shows the version and how many Agents use it.
  const facts = card("data-analysis");
  const openAction = facts.getByRole("button", { name: "打开 数据分析" });
  await expect(facts.locator("[data-store-meta]")).toContainText(
    /v\d+\.\d+\.\d+ · \d+ 个 Agent 在用/,
  );
  await expect(openAction).toBeEnabled();
  await expect(
    card("agent-company").getByRole("button", { name: "安装 智能体公司" }),
  ).toBeEnabled();
  const plugins = (await (await page.request.get(BASE + "/api/plugins")).json()).groups.flatMap(
    (group) => group.plugins,
  );
  const brief = plugins.find((item) => item.name === "data-analysis").quickStart.promptZh;
  expect(brief).toBeTruthy();

  // The plugin's icon, on the tile beside its name in the detail: the DTO names the icon by URL,
  // and a monochrome one is drawn as a mask in the text colour (an aria-hidden span over a hidden
  // <img> of the same URL, which reports a failed load); builtin plugins each carry a custom
  // icon, not the book fallback, and none is inlined as an <svg> of its own.
  await card("default-rsi-toolkit").locator("[data-store-open]").click();
  const detail = page.getByRole("dialog");
  const tile = detail.locator(".showcase-product-heading > span").first();
  await expect(
    tile.locator(
      'span[aria-hidden] > img[hidden][src*="/api/plugins/default-rsi-toolkit/icon?rev="]',
    ),
  ).toHaveCount(1);
  await expect(tile.locator("span[aria-hidden] > svg")).toHaveCount(0);
  await expect(tile.locator(`svg path[d^="${BOOK_PATH_PREFIX}"]`)).toHaveCount(0);
  // The detail is in the address, and Escape closes it.
  await expect(page).toHaveURL(/\/plugins\?plugin=default-rsi-toolkit$/);
  await page.keyboard.press("Escape");
  await expect(detail).toHaveCount(0);
  await expect(page).toHaveURL(/\/plugins$/);

  // A category tab narrows the grid to its plugins, and the address names it; All brings every
  // card back.
  await page.getByRole("tab", { name: OFFICE_TAB }).click();
  await expect(page).toHaveURL(/\/plugins\?tab=office-productivity$/);
  await expect(card("data-analysis")).toBeVisible();
  await expect(card("default-rsi-toolkit")).toHaveCount(0);
  await allTab.click();
  await expect(card("default-rsi-toolkit")).toBeVisible();

  // The install guide, from the detail's Install on Agent: About, then the location step lists
  // each Agent; the default one already carries the plugin, the helper can take it.
  await facts.locator("[data-store-open]").click();
  const detailOf = page.getByRole("dialog").first();
  await page.getByRole("button", { name: "安装到 Agent data-analysis" }).click();
  const guide = page.getByRole("dialog", { name: "安装 数据分析" });
  await guide.locator("[data-guide-next]").click();
  const defaultRow = guide.getByRole("checkbox", { name: "General Agent", exact: true });
  await expect(defaultRow).toBeDisabled();
  await expect(defaultRow).toBeChecked();
  const helperRow = guide.getByRole("checkbox", { name: "Helper Agent", exact: true });
  if (!(await helperRow.isChecked())) await helperRow.check();
  // Install on the helper, then read the result from the server.
  await guide.getByRole("button", { name: "安装", exact: true }).click();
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
  const uninstallHelper = detailOf.getByRole("button", { name: "卸载 Helper Agent" });
  await expect(uninstallHelper).toBeVisible();
  await uninstallHelper.click();
  await page
    .getByRole("dialog", { name: "卸载 数据分析" })
    .getByRole("button", { name: "卸载", exact: true })
    .click();
  await expect(uninstallHelper).toHaveCount(0);
  // The location step's first row, 「新建空白 Agent」: Create Agent opens over the guide with the
  // plugin ticked; once created, it closes and the new Agent is in the still-open list, installed.
  await page.getByRole("button", { name: "安装到 Agent data-analysis" }).click();
  await guide.locator("[data-guide-next]").click();
  await page.getByRole("button", { name: "新建并安装" }).click();
  const createDialog = page.getByRole("dialog").filter({ hasText: "创建 Agent" });
  await expect(createDialog).toBeVisible();
  await createDialog.getByRole("textbox", { name: "Agent id", exact: true }).fill("blank_analyst");
  await createDialog.getByRole("button", { name: "创建", exact: true }).click();
  await expect(createDialog).toHaveCount(0);
  await expect(guide.locator("label").filter({ hasText: "已安装" })).toHaveCount(2);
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
  // Escape closes the guide, then the detail.
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  // —— Quick invoke: navigates to /chat/new (default_agent), prefilling the invoke text + preselecting that skill ——
  // Open on a plugin with no workbench starts a chat with the Agent that has it, its example
  // prefilled and never sent.
  await openAction.click();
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
