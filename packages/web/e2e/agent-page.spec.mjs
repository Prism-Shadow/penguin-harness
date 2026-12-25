/**
 * An Agent's own page and three of its parts, in a browser against a real server.
 *
 * - Given an Agent, its page leads to every part; a part's trail leads back to it, and the old
 *   addresses still open the part they named.
 * - Given its page at any width from 1440 to 390, nothing runs past the pane, and every row that
 *   leads is one link as wide as its card, with its arrow at the same edge; at the largest text
 *   no row's name lies under what the row says.
 * - Given another name in the profile dialog, Save changes the page's title and the Agents list.
 * - Given a tool's permission, choosing one writes it: it is there after a reload.
 * - Given the system Agent, its page has two rows, its plugins and its apps, and no way to edit it.
 * - Given an edited instruction, leaving by the trail asks, and Save keeps the text.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const MODEL = { provider: "custom", modelId: "claude-4-8" };
/** The signed-in person's own Project, by its address in the API. */
let project;
const AGENT = "page_tester";
const PAGE = `/agents/${AGENT}`;

test.use({
  viewport: { width: 1440, height: 900 },
  contextOptions: { reducedMotion: "reduce" },
});

test.beforeEach(async ({ page }) => {
  await provisionAndLogin(page.request, `agentpage${process.pid}`, "password123");
  await setAccountPrefs(page.request, { lang: "zh" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  project = `/api/projects/${projects[0].projectId}`;
  await expect(
    await page.request.put(`${project}/models`, {
      data: {
        defaultModel: MODEL,
        models: [
          { ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
        ],
      },
    }),
  ).toBeOK();
  await page.request.delete(`${project}/agents/${AGENT}`);
  await expect(
    await page.request.post(`${project}/agents`, { data: { agentId: AGENT, name: "页面测试" } }),
  ).toBeOK();
});

const title = (page) => page.getByRole("heading", { level: 1 });
const trail = (page) => page.getByRole("navigation", { name: "面包屑" });
const row = (page, tab) => page.locator(`main a[href$="tab=${tab}"]`);

test("the page leads to every part, and the trail leads back", async ({ page }) => {
  // An Agent has a list of conversations to open once somebody has said something in one.
  const made = await page.request.post(`${project}/agents/${AGENT}/sessions`, { data: {} });
  await expect(made).toBeOK();
  const { sessionId } = (await made.json()).session;
  await expect(
    await page.request.post(`/api/sessions/${sessionId}/tasks`, {
      data: { input: [{ type: "text", text: "你好" }] },
    }),
  ).toBeOK();
  await page.goto(PAGE);
  await expect(title(page)).toHaveText("页面测试");
  for (const [tab, name] of [
    ["prompt", "指令"],
    ["tools", "工具"],
    ["plugins", "插件"],
    ["runtime", "运行参数"],
    ["memory", "记忆"],
    ["vault", "密钥"],
    ["schedules", "定时任务"],
    ["api", "API"],
    ["conversations", "对话"],
  ]) {
    await row(page, tab).click();
    await expect(page).toHaveURL(new RegExp(`tab=${tab}$`));
    await expect(title(page)).toHaveText(name);
    await trail(page).getByRole("link", { name: "页面测试" }).click();
    await expect(title(page)).toHaveText("页面测试");
  }
  for (const old of ["skills", "hooks", "workbenches"]) {
    await page.goto(`${PAGE}?tab=${old}`);
    await expect(title(page)).toHaveText("插件");
  }
});

test("rows that lead fill their card at every width", async ({ page }) => {
  await page.goto(PAGE);
  await expect(row(page, "api")).toBeVisible();
  for (const width of [1440, 1100, 820, 600, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const rows = [...document.querySelectorAll('main a[href*="tab="][data-slot="item"]')];
            const wrong = rows.filter((el) => {
              const card = el.closest('[data-slot="inset-group-content"]').getBoundingClientRect();
              const own = el.getBoundingClientRect();
              return Math.abs(card.width - own.width) > 3;
            });
            const ends = rows.map((el) =>
              Math.round(
                el.querySelector('[data-slot="item-next"] svg').getBoundingClientRect().right,
              ),
            );
            return {
              few: rows.length < 8,
              wrong: wrong.map((el) => el.textContent),
              ends: new Set(ends).size,
              overflow: document.documentElement.scrollWidth - innerWidth,
            };
          }),
        { message: `at ${width}` },
      )
      .toEqual({ few: false, wrong: [], ends: 1, overflow: 0 });
  }
});

test("a row's name and what it says stand apart at the largest text", async ({ page }) => {
  await setAccountPrefs(page.request, { lang: "en", textSize: "xl" });
  for (const lines of [0, 120, 1234]) {
    await expect(
      await page.request.put(`${project}/agents/${AGENT}/config`, {
        data: { agentsMd: "- Read the notes.\n".repeat(lines) },
      }),
    ).toBeOK();
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(PAGE);
    await expect(row(page, "prompt")).toBeVisible();
    // 768 with the sidebar beside it is the narrowest card there is.
    for (const width of [840, 800, 768, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const words = (el) => {
                const range = document.createRange();
                range.selectNodeContents(el);
                return range.getBoundingClientRect();
              };
              return [...document.querySelectorAll('main a[href*="tab="][data-slot="item"]')]
                .filter((el) => {
                  const value = words(el.querySelector('[data-slot="item-next"]'));
                  return (
                    words(el.querySelector('[data-slot="item-title"]')).right > value.left ||
                    value.right > el.getBoundingClientRect().right
                  );
                })
                .map((el) => el.textContent);
            }),
          { message: `${lines} lines at ${width}` },
        )
        .toEqual([]);
    }
  }
});

test("the profile dialog renames the Agent here and in the list", async ({ page }) => {
  await page.goto(PAGE);
  await page.getByRole("button", { name: "编辑资料" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "名称" }).fill("新的名字");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(title(page)).toHaveText("新的名字");
  await trail(page).getByRole("link").first().click();
  await expect(page.locator("[data-agent-card]", { hasText: "新的名字" })).toBeVisible();
});

test("a permission is written as it is chosen", async ({ page }) => {
  await page.goto(`${PAGE}?tab=tools`);
  const choice = page.getByRole("combobox", { name: /^exec_command / });
  await choice.click();
  await page.getByRole("option", { name: "只读" }).click();
  await expect
    .poll(async () => {
      const res = await page.request.get(`${project}/agents/${AGENT}/config`);
      return (await res.json()).config.toolsBuiltin.find((t) => t.name === "exec_command")
        .permission;
    })
    .toBe("r");
  await page.reload();
  await expect(choice).toContainText("只读");
});

test("edited instructions are asked about, and Save keeps them", async ({ page }) => {
  await page.goto(`${PAGE}?tab=prompt`);
  const text = page.locator("main textarea").first();
  await text.fill("你负责测试这一页。");
  await trail(page).getByRole("link", { name: "页面测试" }).click();
  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(text).toHaveValue("你负责测试这一页。");
  // Reset and Save stand under the form only while something is unsaved.
  const save = page.locator("main").getByRole("button", { name: "保存" });
  await save.click();
  await expect(save).toHaveCount(0);
  await trail(page).getByRole("link", { name: "页面测试" }).click();
  await expect(title(page)).toHaveText("页面测试");
  await page.goBack();
  await expect(page.locator("main textarea").first()).toHaveValue("你负责测试这一页。");
});

test("the system Agent's page leads to its plugins and apps, and nothing on it edits", async ({
  page,
}) => {
  await page.goto("/agents/system_agent?tab=tools");
  await expect(row(page, "plugins")).toBeVisible();
  await expect(page.locator('main a[href*="tab="]')).toHaveCount(2);
  await expect(page.getByRole("button", { name: "编辑资料" })).toHaveCount(0);
  await row(page, "workbenches").click();
  await expect(title(page)).toHaveText("插件");
});
