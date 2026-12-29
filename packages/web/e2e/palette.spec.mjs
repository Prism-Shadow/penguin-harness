/**
 * The search palette, end to end in the real app (components/palette, web-app/palette).
 *
 * - With nothing typed Enter opens the last conversation, or the one before it when that is open.
 * - Tab walks every filter tab, and each finds its own source's rows: a conversation by its title,
 *   an Agent by its description, a workspace folder and a file in it, a system app, a command, a
 *   settings row.
 * - An answer that lands late joins below the lit row, and Enter opens that row.
 * - Escape closes the panel and gives focus back to where it was.
 */
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const U = "paletteuser";
const P = "password123";
const FOLDER = mkdtempSync(join(tmpdir(), "palette-e2e-"));
const FOLDER_NAME = FOLDER.split("/").pop();

async function seed(page) {
  await provisionAndLogin(page.request, U, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: process.env.MOCK_URL ?? "http://127.0.0.1:9",
          contextWindow: 200000,
        },
      ],
    },
  });
  const agent = await page.request.post(`${BASE}/api/projects/${projectId}/agents`, {
    data: { agentId: "lighthouse", name: "Lighthouse", description: "Watches the release train" },
  });
  expect(agent.ok() || agent.status() === 409, "create agent").toBeTruthy();
  mkdirSync(join(FOLDER, "src"), { recursive: true });
  writeFileSync(join(FOLDER, "src", "harbour-map.ts"), "export {};\n");
  for (const [title, workspace] of [
    ["Chart the northern harbour", FOLDER],
    ["Plan the spring regatta", undefined],
  ]) {
    const res = await page.request.post(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
      {
        data: {
          provider: "custom",
          modelId: "claude-4-8",
          approvalMode: "allow-all",
          ...(workspace ? { workspace } : {}),
        },
      },
    );
    expect(res.ok(), "create session").toBeTruthy();
    const body = await res.json();
    const id = body.session?.sessionId ?? body.sessionId;
    await page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } });
  }
}

const panel = (page) => page.getByRole("dialog");
const field = (page) => panel(page).getByRole("combobox");
const pressedTab = (page) => panel(page).locator("[data-palette-tab][aria-pressed=true]");
// Each test seeds the same titles again, so a row may be there more than once: take the first.
const row = (page, text) =>
  panel(page)
    .getByRole("option", { name: new RegExp(text) })
    .first();

async function openPalette(page, chord = "ControlOrMeta+K") {
  await page.keyboard.press(chord);
  await expect(field(page)).toBeFocused();
}

async function retype(page, text) {
  await field(page).fill("");
  await field(page).pressSequentially(text);
}

test.describe("search palette", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page);
    await page.goto(`${BASE}/chat`);
    await expect(page.getByText("Plan the spring regatta").first()).toBeVisible();
  });

  test("⌘K, Enter goes to the last conversation that is not open already, and back", async ({
    page,
  }) => {
    const go = async () => {
      const from = page.url();
      await openPalette(page);
      await expect(panel(page).locator("[role=option][aria-selected=true]")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(panel(page)).toHaveCount(0);
      await expect(page).not.toHaveURL(from);
      await expect(page).toHaveURL(/\/chat\/session-/);
      return page.url();
    };
    const last = await go();
    expect(await go()).not.toBe(last);
    expect(await go()).toBe(last);
  });

  test("walks every filter tab with Tab, each finding its own rows", async ({ page }) => {
    await openPalette(page);
    const tabs = [
      ["对话", "northern", "Chart the northern harbour"],
      ["Agent", "release train", "Lighthouse"],
      ["工作区与文件", "harbour", "harbour-map.ts"],
      ["应用", "模型", "模型"],
      ["命令", "新建", "新建对话"],
      ["设置", "主题", "主题"],
    ];
    for (const [tab, query, expected] of tabs) {
      await field(page).fill("");
      await page.keyboard.press("Tab");
      await expect(pressedTab(page)).toHaveText(tab);
      await expect(field(page)).toBeFocused();
      await retype(page, query);
      await expect(row(page, expected)).toBeVisible();
    }
    // The folder itself is a workspace row too.
    await field(page).fill("");
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+Tab");
    await expect(pressedTab(page)).toHaveText("工作区与文件");
    await retype(page, FOLDER_NAME);
    await expect(row(page, FOLDER_NAME)).toBeVisible();
  });

  test("a late answer joins below the lit row, which Enter opens", async ({ page }) => {
    // The file's name starts with the word, so it would come first; its answer is held back.
    // It is a plain request, which the next keystroke can end.
    let land;
    const held = new Promise((done) => (land = done));
    let searches = 0;
    await page.route(/\/search\?workspace=/, async (route) => {
      searches += 1;
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await page.reload();
    await expect(page.getByText("Plan the spring regatta").first()).toBeVisible();
    await openPalette(page);
    await field(page).pressSequentially("harbour");
    const lit = row(page, "Chart the northern harbour");
    await expect(lit).toHaveAttribute("aria-selected", "true");
    const { y } = await lit.boundingBox();
    await expect.poll(() => searches).toBeGreaterThan(0);
    await expect(row(page, "harbour-map.ts")).toHaveCount(0);
    land();
    await expect(row(page, "harbour-map.ts")).toBeVisible();
    await expect(lit).toHaveAttribute("aria-selected", "true");
    expect((await lit.boundingBox()).y).toBe(y);
    await page.keyboard.press("Enter");
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/chat\//);
  });

  test("closes on Escape and gives focus back", async ({ page }) => {
    const composer = page.getByRole("textbox").last();
    await composer.click();
    await openPalette(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(composer).toBeFocused();
  });
});
