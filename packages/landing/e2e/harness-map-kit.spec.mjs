/**
 * The kit that makes a Harness Map of a reader's project, as an Agent uses it: the script comes from
 * the site, runs in a small project, and the page it writes is opened from the disk.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@playwright/test";

const metric = (zh, en, unit, better) => ({ name: { zh, en }, unit, better });
const both = (zh, en) => ({ zh, en });

const MAP = {
  languages: ["en", "zh"],
  project: {
    name: "linkcheck",
    lead: both("查找网站中的失效链接", "Finds broken links in a website"),
    url: "https://example.com/linkcheck",
  },
  core: {
    title: both("爬取引擎", "Crawler"),
    loop: [both("取出", "Take"), both("读取", "Read"), both("排队", "Queue")],
    code: ["src/crawler/"],
  },
  layers: [
    {
      place: "left",
      title: both("入口", "Entrances"),
      link: both("提交", "sites"),
      modules: [
        {
          id: "cli",
          title: "CLI",
          line: both("在终端中检查", "Checks a site from the terminal"),
          code: ["cli.mjs"],
          commands: ["check"],
          documents: { person: "README.md#usage", developer: null, agent: null },
        },
        {
          id: "settings",
          title: both("项目与用户的配置", "Configuration permissions"),
          line: both("读取配置文件", "Reads the settings"),
          code: ["src/settings.ts"],
          documents: { person: null, developer: null, agent: null },
        },
      ],
    },
    {
      place: "bottom",
      title: both("结果", "Results"),
      link: both("写入", "writes"),
      modules: [
        {
          id: "report",
          title: both("报告", "Report"),
          line: both("列出失效链接", "Lists the broken links"),
          code: ["src/report.ts"],
          documents: { person: null, developer: null, agent: null },
        },
      ],
    },
  ],
  cli: [{ name: "linkcheck", run: ["node", "cli.mjs"], commands: ["check"] }],
  always: ["AGENTS.md"],
  scenarios: [
    {
      id: "large-site",
      title: both("检查大型网站", "Check a large site"),
      line: both("找出全部失效链接", "Every broken link is found"),
      steps: [{ do: both("运行 check", "Run check"), see: both("列表", "A list") }],
      metrics: {
        quality: metric("检出率", "links found", "%", "higher"),
        cost: metric("内存", "memory", "MB", "lower"),
        speed: metric("耗时", "duration", "s", "lower"),
      },
      measured: [
        { version: "v1.0.0", date: "2026-04-01", runs: [{ quality: 80, cost: 200, speed: 40 }] },
        { version: "v1.1.0", date: "2026-05-01", runs: [{ quality: 90, cost: 200, speed: 20 }] },
      ],
    },
    {
      id: "small-site",
      title: both("检查小型网站", "Check a small site"),
      line: both("立即得到结果", "The result is there at once"),
      steps: [{ do: both("运行 check", "Run check"), see: both("列表", "A list") }],
      metrics: {
        quality: metric("检出率", "links found", "%", "higher"),
        cost: metric("内存", "memory", "MB", "lower"),
        speed: metric("耗时", "duration", "s", "lower"),
      },
    },
  ],
};

const FILES = {
  "README.md": "# linkcheck\n\n## Usage\n\nRun check.\n",
  "AGENTS.md": "# Rules\n\nKeep it small.\n",
  "cli.mjs":
    'console.log(process.argv[2] === "check" ? "Checks a site" : "check  Checks a site");\n',
  "src/crawler/queue.ts": "one\ntwo\nthree\n",
  "src/report.ts": "one\n",
  "src/settings.ts": "one\n",
  "harness-map/map.json": JSON.stringify(MAP),
};

let folder;
let address;
test.beforeAll(async ({ playwright, baseURL }) => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "map-kit-"));
  const root = path.join(folder, "project");
  for (const [name, text] of Object.entries(FILES)) {
    fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
    fs.writeFileSync(path.join(root, name), text);
  }
  execFileSync("git", ["init", "-q", root]);
  const site = await playwright.request.newContext({ baseURL });
  const answer = await site.get("/map-kit/map-kit.mjs");
  expect(answer.ok()).toBe(true);
  const script = path.join(folder, "map-kit.mjs");
  fs.writeFileSync(script, await answer.body());
  await site.dispose();
  execFileSync(process.execPath, [script, "build", "--root", root]);
  address = pathToFileURL(path.join(root, "harness-map/index.html")).href;
});
test.afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));

/** The page, and what it asks for beside itself. */
async function open(page, { width = 1440, height = 900 } = {}) {
  const asked = [];
  page.on("request", (request) => {
    if (!request.url().startsWith("data:") && request.url() !== address) asked.push(request.url());
  });
  await page.setViewportSize({ width, height });
  await page.goto(address);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("linkcheck Harness Map");
  return asked;
}
const board = (page) => page.locator("#board");
const module = (page, name) =>
  board(page).locator(".cv-group:not(.sp)").getByRole("button", { name, exact: true });

test("the page shows the project, and asks for nothing beside itself", async ({ page }) => {
  const asked = await open(page);

  await expect(module(page, "CLI")).toBeVisible();
  await expect(board(page).locator("[data-tree]")).toHaveCount(3);
  await expect(page.locator(".mk-foot")).toContainText("4 source files");
  expect(asked).toEqual([]);
});

test("a module that is pointed at lights what is its own, and a click holds it", async ({
  page,
}) => {
  await open(page);

  await module(page, "Report").hover();
  await expect(board(page).locator('[data-tree="files"] h3')).toContainText("1 / 6 lines");
  await expect(board(page).locator('[data-tree="cli"] h3')).toContainText("none");

  await module(page, "CLI").click();
  await page.mouse.move(2, 2);
  await expect(module(page, "CLI")).toHaveAttribute("aria-pressed", "true");
  await expect(board(page).locator('[data-tree="files"] h3')).toContainText("1 / 6 lines");
});

test("a long name beside the core stays in its layer, with its words whole", async ({ page }) => {
  await open(page);

  const places = await board(page)
    .locator('[data-layer="talk"]')
    .evaluate((layer) => {
      const name = [...layer.querySelectorAll("strong")].find((one) =>
        one.textContent.startsWith("Configuration"),
      );
      const words = [...name.textContent.matchAll(/\w+/g)].map(({ index, 0: word }) => {
        const range = document.createRange();
        range.setStart(name.firstChild, index);
        range.setEnd(name.firstChild, index + word.length);
        return [...range.getClientRects()];
      });
      const card = name.closest(".cv-card").getBoundingClientRect();
      return {
        lines: words.map(({ length }) => length),
        isIn:
          card.right < layer.getBoundingClientRect().right &&
          words.every(([word]) => word.right < card.right),
      };
    });
  expect(places).toEqual({ lines: [1, 1], isIn: true });
});

test("a measured scenario opens its history, and one that was not measured says so", async ({
  page,
}) => {
  await open(page);
  const scenarios = page.locator("#scenarios");

  await expect(scenarios).toContainText("90%");
  await scenarios.locator(".sc-metric[data-metric=speed]").first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.locator("tbody tr")).toHaveCount(2);
  await page.keyboard.press("Escape");

  await scenarios.getByText("Check a small site").first().click();
  await expect(scenarios.getByText("Not measured")).toHaveCount(3);
});

test("every text is there in both languages", async ({ page }) => {
  await open(page);

  await page.getByRole("radio", { name: "中文" }).click();

  await expect(module(page, "报告")).toBeVisible();
  await expect(page.locator("#scenarios")).toContainText("检查大型网站");
  await expect(page.locator("html")).toHaveAttribute("lang", /^zh/);
});

test("nothing is wider than a phone", async ({ page }) => {
  await open(page, { width: 390, height: 844 });

  const wider = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  expect(wider).toBe(false);
});

test("the page hands an Agent the guide, and the guide's script is beside it", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  for (const locale of ["zh", "en"]) {
    await page.addInitScript((lang) => localStorage.setItem("penguin-site.lang", lang), locale);
    await page.goto("/map/");
    await page.locator(".map-prompt .map-copy").nth(1).click();
    await expect(page.locator(".map-top .site-copy-done")).toBeVisible();
    const prompt = await page.evaluate(() => navigator.clipboard.readText());
    const [guide] = /http\S+\.md/.exec(prompt);
    const answer = await page.request.get(guide);
    expect(answer.ok(), guide).toBe(true);
    const [script] = /[\w-]+\.mjs/.exec(await answer.text());
    expect((await page.request.head(new URL(script, guide).href)).ok(), script).toBe(true);
  }
});
