/**
 * Workspace image sizing through the real file endpoint and Files panel.
 *
 * - Given a viewBox-only or percentage-sized SVG, when opened in each theme, it is seen with its
 *   aspect ratio intact, no wider than the preview, and remains visible when enlarged.
 * - Given an image with fixed dimensions (SVG or PNG), when opened, it keeps its size
 *   unless the preview is narrower, in which case it fits without horizontal overflow.
 * - Given an image that cannot be shown, when opened, a frame says so in words.
 * - Given an image among a Skill's files, when chosen in the Skill's dialog, it is as large as in
 *   the panel; given one a tool returned, the call's details show it, 160 px high.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;

/** A conversation with this file in its Workspace. */
async function conversationWith(page, name, dataBase64, theme = null) {
  await provisionAndLogin(page.request, "imagepreview", "password123");
  // The theme is the account's, and every test signs in as the same user: each states its own,
  // null being the default (account-prefs.mjs).
  await setAccountPrefs(page.request, { themeId: theme });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  // A conversation is only started where a model is set.
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, { data: {} });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { session } = await created.json();
  const uploaded = await page.request.put(
    `${BASE}/api/sessions/${session.sessionId}/files/content?path=${name}`,
    { data: { dataBase64 } },
  );
  expect(uploaded.ok()).toBeTruthy();
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  return project;
}

/** Chooses the file in the conversation's Files panel. */
async function openFile(page, name, dataBase64, theme) {
  await conversationWith(page, name, dataBase64, theme);
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-workspace").click();
  const dock = page.getByTestId("dock");
  await dock.locator(`[data-tree-path="${name}"]`).click();
  return dock;
}

async function openImage(page, name, dataBase64, theme) {
  const dock = await openFile(page, name, dataBase64, theme);
  const image = dock.getByRole("img", { name, exact: true });
  await expect(image).toBeVisible();
  await image.evaluate((img) => img.decode());
  return image;
}

const svg = (dimensions = "") =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600" ${dimensions}><rect width="800" height="600" fill="#168080"/></svg>`,
  ).toString("base64");

const png = (page, width, height) =>
  page.evaluate(
    ([width, height]) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").fillRect(0, 0, width, height);
      return canvas.toDataURL("image/png").split(",")[1];
    },
    [width, height],
  );

for (const [theme, dimensions] of ["modern", "github", "geek"].flatMap((theme) =>
  ["", 'width="100%" height="100%"'].map((dimensions) => [theme, dimensions]),
)) {
  test(`SVG without fixed dimensions is visible in preview and lightbox (${theme}, ${dimensions || "viewBox"})`, async ({
    page,
  }, testInfo) => {
    const image = await openImage(page, "viewbox.svg", svg(dimensions), theme);
    const size = await image.evaluate((img) => ({
      width: img.clientWidth,
      height: img.clientHeight,
      available: img.closest("button").parentElement.clientWidth,
    }));
    expect(size.width).toBeGreaterThan(100);
    expect(size.width).toBeLessThanOrEqual(size.available);
    expect(Math.abs(size.width / size.height - 4 / 3)).toBeLessThan(0.02);
    await page.screenshot({ path: testInfo.outputPath(`${theme}-preview.png`) });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Animation.enable");
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 0.1 });
    await image.click();
    const enlarged = page
      .getByRole("dialog", { name: "viewbox.svg" })
      .getByRole("button", { name: "viewbox.svg, 实际大小" })
      .locator("img");
    await expect(enlarged).toBeVisible();
    await expect.poll(() => enlarged.evaluate((img) => img.clientWidth)).toBeGreaterThan(100);
    const large = await enlarged.evaluate((img) => ({
      width: img.clientWidth,
      height: img.clientHeight,
    }));
    expect(large.height).toBeGreaterThan(75);
    expect(Math.abs(large.width / large.height - 4 / 3)).toBeLessThan(0.02);
    await page.screenshot({ path: testInfo.outputPath(`${theme}-lightbox-opening.png`) });
    await cdp.send("Animation.setPlaybackRate", { playbackRate: 1 });
    await cdp.detach();
    await page.keyboard.press("Escape");
    await expect(enlarged).toHaveCount(0);
    await expect(image).toBeVisible();
  });
}

for (const format of ["svg", "png"]) {
  test(`fixed-size ${format} keeps its dimensions and fits a narrow preview`, async ({ page }) => {
    const data = format === "svg" ? svg('width="80" height="60"') : await png(page, 80, 60);
    const image = await openImage(page, `fixed.${format}`, data);
    const box = await image.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(80);
    expect(box.width).toBeLessThanOrEqual(82);
    expect(box.height).toBeGreaterThanOrEqual(60);
    expect(box.height).toBeLessThanOrEqual(62);
    // Constrain the preview's container itself, independent of dock and sidebar breakpoints.
    await image.evaluate((img) => (img.parentElement.parentElement.style.width = "50px"));
    const narrow = await image.boundingBox();
    expect(narrow.width).toBeGreaterThan(0);
    expect(narrow.width).toBeLessThanOrEqual(50);
    expect(narrow.height).toBeLessThan(box.height);
  });
}

test("a picture that cannot be shown says so", async ({ page }) => {
  const dock = await openFile(page, "broken.png", Buffer.from("no picture").toString("base64"));
  await expect(dock.getByText("图片加载失败", { exact: true })).toBeVisible();
});

test("a picture among a Skill's files is seen in the Skill's dialog", async ({ page }) => {
  const data = await png(page, 320, 200);
  const project = await conversationWith(page, "unused.png", data);
  const agent = `${project}/agents/default_agent`;
  const { stateDir } = await (await page.request.get(`${agent}/config`)).json();
  const files = `${project}/workspace-files/content?workspace=${encodeURIComponent(stateDir)}`;
  const skill =
    "---\nname: with-picture\ndescription: Carries a picture\n---\n\nSee the picture.\n";
  for (const [path, dataBase64] of [
    ["skills/with-picture/SKILL.md", Buffer.from(skill).toString("base64")],
    ["skills/with-picture/shape.png", data],
  ]) {
    const put = await page.request.put(`${files}&path=${encodeURIComponent(path)}`, {
      data: { dataBase64 },
    });
    expect(put.ok(), await put.text()).toBeTruthy();
  }
  await page.goto(`${BASE}/agents/default_agent?tab=skills`);
  await page.getByRole("button", { name: "with-picture", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "with-picture" });
  await dialog.locator('[data-tree-path="shape.png"]').click();
  const image = dialog.getByRole("img", { name: "shape.png", exact: true });
  await expect(image).toBeVisible();
  const box = await image.boundingBox();
  expect(box.width).toBeGreaterThan(300);
  expect(Math.abs(box.width / box.height - 320 / 200)).toBeLessThan(0.02);
});

test("a picture a tool returned is seen in the call's details", async ({ page }) => {
  await conversationWith(page, "photo.png", await png(page, 320, 200));
  await page.getByPlaceholder(/输入消息/).fill("tool picture test");
  await page.getByRole("button", { name: "发送", exact: true }).click();
  // The steps fold when the Agent is done: they are opened after that.
  await page.locator("[data-group-header]").filter({ hasText: "运行完毕" }).click();
  await page.locator("button[aria-expanded]").filter({ hasText: "photo.png" }).last().click();
  const image = page.getByRole("img", { name: "工具输出的图片" });
  await expect(image).toBeVisible();
  const box = await image.boundingBox();
  // The frame is 160 px high, its border in it.
  expect(box.height).toBeGreaterThan(150);
  expect(box.width).toBeGreaterThan(240);
});
