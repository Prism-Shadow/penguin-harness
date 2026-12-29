/**
 * The parts of an Agent that hold things: memories, keys, schedules, the API and plugins, in a browser
 * against a real server.
 *
 * - Given a key added by hand, its row shows the name and never the value, after a reload too; Delete in
 *   the row's menu asks first.
 * - Given memories imported from a file, each is a row; the exported file brings back one that was
 *   deleted.
 * - Given the API switched off, nothing stands under its switch; switched on, the address, the keys, the
 *   settings and one example at a time do.
 * - Given the plugins an Agent has, only they are listed, and a search also finds the others.
 * - Given any width from 1440 to 390, no part runs past the pane, and what ends a row ends at the
 *   card's own line, beside the text.
 * - Given a phone, the two ways to import a workbench stand inside the box they are chosen in.
 */
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const AGENT = "parts_tester";
const part = (tab) => `/agents/${AGENT}?tab=${tab}`;

test.use({
  viewport: { width: 1440, height: 900 },
  contextOptions: { reducedMotion: "reduce" },
});

test.beforeEach(async ({ page }) => {
  await provisionAndLogin(page.request, `agentparts${process.pid}`, "password123");
  await setAccountPrefs(page.request, { lang: "zh" });
  const { projects } = await (await page.request.get("/api/projects")).json();
  const project = `/api/projects/${projects[0].projectId}`;
  await page.request.delete(`${project}/agents/${AGENT}`);
  await expect(
    await page.request.post(`${project}/agents`, { data: { agentId: AGENT, name: "部件测试" } }),
  ).toBeOK();
});

const card = (page, title) =>
  page.locator('[data-slot="inset-group"]').filter({
    has: page.getByRole("heading", { name: title, exact: true }),
  });

/** The dialog on screen; a toast has the role too. */
const dialogOf = (page) => page.locator('[data-slot="dialog-content"]');

const keyList = (page) => page.getByRole("list", { name: "密钥", exact: true });

async function addKey(page, name, value) {
  await page.locator("main").getByRole("button", { name: "添加", exact: true }).click();
  await page.getByRole("menuitem", { name: "自己填写" }).click();
  const dialog = dialogOf(page);
  await dialog.getByLabel("键名").fill(name);
  await dialog.locator("input[type=password]").fill(value);
  await dialog.getByRole("button", { name: "添加" }).click();
  await expect(dialog).toBeHidden();
}

test("a key added by hand is a row without its value, and Delete asks", async ({ page }) => {
  await page.goto(part("vault"));
  const keys = keyList(page);
  await expect(keys).toContainText("还没有密钥");
  await addKey(page, "DOCS_TOKEN", "made-up-value-for-a-test");
  await expect(keys.getByText("DOCS_TOKEN", { exact: true })).toBeVisible();
  await page.reload();
  await expect(keys.getByText("DOCS_TOKEN", { exact: true })).toBeVisible();
  await expect(page.locator("main")).not.toContainText("made-up-value-for-a-test");
  await keys.getByRole("button", { name: "DOCS_TOKEN 的更多操作" }).click();
  await page.getByRole("menuitem", { name: "删除" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("DOCS_TOKEN");
  await ask.getByRole("button", { name: "删除" }).click();
  await expect(keys).toContainText("还没有密钥");
});

/** A group of memories as an export wrote it up to 0.2, which an import still takes. */
const memories = {
  format: "penguin-memory-scope",
  version: 1,
  scopeKey: "user",
  kind: "user",
  exportedAt: "2026-12-25T00:00:00.000Z",
  index: "- [Package manager](pnpm.md)\n- [Time zone](zone.md)\n",
  files: [
    {
      name: "pnpm.md",
      content: "---\nname: pnpm\ndescription: Always pnpm\n---\n\nAlways pnpm.\n",
    },
    { name: "zone.md", content: "---\nname: zone\ndescription: UTC+8\n---\n\nUTC+8.\n" },
  ],
};

async function importMemories(page, file) {
  const chosen = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "导入到用户记忆" }).click();
  await (await chosen).setFiles(file);
  const dialog = dialogOf(page);
  await dialog.getByRole("button", { name: "导入" }).click();
  await expect(dialog).toBeHidden();
}

test("memories come in from a file, and an export brings back a deleted one", async ({ page }) => {
  // Without the picker of Chromium the file comes as a download, which a test can take.
  await page.addInitScript(() => delete window.showSaveFilePicker);
  await page.goto(part("memory"));
  const group = card(page, "用户记忆");
  await expect(group).toContainText("还没有用户记忆");
  await importMemories(page, {
    name: "memories.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(memories)),
  });
  const pnpm = group.getByText("Always pnpm", { exact: false });
  const zone = group.getByText("UTC+8", { exact: false });
  await expect(pnpm).toBeVisible();
  await expect(zone).toBeVisible();

  const started = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出用户记忆" }).click();
  const download = await started;
  const zip = await readFile(await download.path());

  await zone.click();
  await dialogOf(page).getByRole("button", { name: "删除" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除" }).click();
  await expect(zone).toBeHidden();
  await expect(pnpm).toBeVisible();

  await importMemories(page, {
    name: download.suggestedFilename(),
    mimeType: "application/zip",
    buffer: zip,
  });
  await expect(zone).toBeVisible();
});

test("the API's page is its switch alone until it is on", async ({ page }) => {
  await page.goto(part("api"));
  const access = page.getByRole("switch", { name: "开启 API 访问" });
  await expect(access).not.toBeChecked();
  await expect(page.locator('main [data-slot="inset-group-content"]')).toHaveCount(1);
  await access.click();
  await expect(access).toBeChecked();
  await expect(card(page, "连接")).toContainText("/api/amsp/v1");
  const code = page.locator('main [data-slot="code-block"]:visible');
  await expect(code).toHaveCount(1);
  await expect(code).toContainText("curl");
  await page.getByRole("tab", { name: "TypeScript" }).click();
  await expect(code).toHaveCount(1);
  await expect(code).toContainText("baseUrl");
});

test("plugins: what the Agent has, and the others to a search", async ({ page }) => {
  await page.goto(part("plugins"));
  await expect(page.getByRole("button", { name: "从插件市场添加" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^安装 / })).toHaveCount(0);
  await page.getByPlaceholder("搜索插件").fill("目标");
  await expect(page.getByRole("button", { name: /^安装 / }).first()).toBeVisible();
  await page.getByPlaceholder("搜索插件").fill("");
  await page.getByRole("button", { name: "从插件市场添加" }).click();
  await expect(page).toHaveURL(/\/plugins/);
});

test("every part keeps to the pane, and its rows to the card's line", async ({ page }) => {
  await page.goto(part("vault"));
  await addKey(page, "A_KEY_WITH_A_NAME_THAT_IS_AS_LONG_AS_SOME_REAL_ONES_ARE_TODAY", "made-up");
  await page.goto(part("api"));
  await page.getByRole("switch", { name: "开启 API 访问" }).click();
  await expect(card(page, "连接")).toBeVisible();
  for (const tab of ["memory", "vault", "schedules", "api", "plugins"]) {
    await page.goto(part(tab));
    await expect(page.locator('main [data-slot="inset-group-content"]').first()).toBeVisible();
    for (const width of [1440, 1000, 600, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect
        .poll(
          () =>
            page.evaluate(() => {
              const main = document.querySelector("main");
              const wrong = [];
              const icons = main.querySelectorAll(
                '[data-slot="item-actions"] > button[class*="size-icon"]:nth-last-child(1 of button)',
              );
              for (const button of icons) {
                const item = button.closest('[data-slot="item"]');
                const box = button.querySelector("svg").getBoundingClientRect();
                const text = item.querySelector('[data-slot="item-content"]');
                const style = getComputedStyle(item);
                const end = item.getBoundingClientRect().right - parseFloat(style.paddingRight);
                if (Math.abs(end - box.right) > 2.5) wrong.push(`${item.textContent}: end`);
                if (box.top > text.getBoundingClientRect().bottom)
                  wrong.push(`${item.textContent}: under`);
              }
              return { wrong, past: document.documentElement.scrollWidth - innerWidth };
            }),
          { message: `${tab} at ${width}` },
        )
        .toEqual({ wrong: [], past: 0 });
    }
  }
});

test("on a phone both ways to import stand inside their box", async ({ page }) => {
  await setAccountPrefs(page.request, { lang: "en" });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(part("workbenches"));
  await page.getByRole("button", { name: "Import workbench" }).click();
  const box = page.getByRole("dialog").locator('[data-slot="segmented"]').first();
  await expect(box.getByRole("radio")).toHaveCount(2);
  await expect
    .poll(() =>
      box.evaluate((el) => {
        const end = el.getBoundingClientRect().bottom;
        const options = [...el.querySelectorAll('[data-slot="segmented-item"]')];
        return Math.max(...options.map((option) => option.getBoundingClientRect().bottom)) <= end;
      }),
    )
    .toBe(true);
});
