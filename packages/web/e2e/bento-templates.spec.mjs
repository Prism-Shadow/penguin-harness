// Previewing a starter writes nothing. Creating it saves an independent, editable presentation
// that can be reopened from Recent and exported with the text and speaker notes intact.
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
const BASE = process.env.BASE_URL;

test("preview a template, create a named copy and reopen it from Recent", async ({ page }) => {
  await provisionAndLogin(page.request, "bentotemplatesuser", "password123");
  const { projects } = await (await page.request.get(BASE + "/api/projects")).json();
  const project = projects[0].projectId;
  const agent = BASE + "/api/projects/" + project + "/agents/default_agent";
  const installed = await page.request.post(agent + "/plugins", {
    data: { names: ["use-bento-slides"] },
  });
  expect(installed.ok(), await installed.text()).toBeTruthy();
  const decks = agent + "/workbenches/slides/api/decks";
  const list = async () => (await (await page.request.get(decks)).json()).decks;
  await page.goto(BASE + "/app/" + project + "/default_agent/slides/main");
  const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
  const editor = app.frameLocator("#editor");
  const name = "Autumn pilot <A & B>";
  await app.locator('[data-template="retro"]').click();
  await app.locator("#preview-next").click();
  await expect(app.locator("#preview-sheet")).toContainText(/pilot tested|试用了什么/);
  await app
    .locator("#create-form")
    .getByRole("button", { name: /取消|Cancel/ })
    .click();
  expect(await list()).toHaveLength(0);
  await app.locator('[data-template="brief"]').click();
  await app.locator("#create-name").fill(name);
  await expect(app.locator("#preview-sheet")).toContainText(name);
  await app.locator("#create-form [type=submit]").click();
  await expect(editor.locator(".ed-thumb")).toHaveCount(4);
  const opened = (await list()).find((deck) => deck.title === name);
  const read = async () =>
    JSON.parse((await (await page.request.get(decks + "/" + opened.id)).json()).text);
  const original = await read();
  expect(original.slides[0].elements.find((el) => el.role === "title").html).toBe(
    "Autumn pilot &lt;A &amp; B&gt;",
  );
  const changed = "Revised pilot";
  await app.locator('[data-press="show-decks"]').click();
  await app.locator("[data-open-deck]").filter({ hasText: name }).click({ button: "right" });
  await app.getByRole("menuitem", { name: /重命名|Rename/ }).click();
  await app.locator("#rename-title").fill(changed);
  await app.locator("#rename-form [type=submit]").click();
  await expect.poll(async () => (await read()).title).toBe(changed);
  // A UTF-8 deck written by Windows PowerShell carries a leading byte order mark.
  const url = decks + "/" + opened.id;
  const saved = await (await page.request.get(url)).json();
  const marked = "\uFEFF" + saved.text;
  await expect(await page.request.put(url, { data: { text: marked, base: saved.rev } })).toBeOK();
  await page.reload();
  await app.locator("[data-open-deck]").filter({ hasText: changed }).click();
  await expect(editor.locator(".ed-thumb")).toHaveCount(4);
  await expect(app.locator("h1")).toHaveText(changed);
  expect((await (await page.request.get(url)).json()).text).toBe(marked);
  await app.locator('[data-press="file-button"]').click();
  const exporting = page.waitForEvent("download");
  await app.locator('[data-press="pptx"]').click();
  expect((await exporting).suggestedFilename()).toMatch(/\.pptx$/);
});

// The player is a frame of its own, and the press that starts it is made outside it.
test("the arrow keys turn the slides while presenting, and Escape ends it", async ({ page }) => {
  await provisionAndLogin(page.request, "bentopresentuser", "password123");
  const { projects } = await (await page.request.get(BASE + "/api/projects")).json();
  const project = projects[0].projectId;
  const installed = await page.request.post(
    BASE + "/api/projects/" + project + "/agents/default_agent/plugins",
    { data: { names: ["use-bento-slides"] } },
  );
  expect(installed.ok(), await installed.text()).toBeTruthy();
  await page.goto(BASE + "/app/" + project + "/default_agent/slides/main");
  const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
  await app.locator('[data-template="retro"]').click();
  await app.locator("#create-form [type=submit]").click();
  await app.locator('[data-press="present"]').click();
  const player = app.frameLocator("#player-frame");
  await expect(player.getByText("1 / 4", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press("ArrowRight");
  await expect(player.getByText("2 / 4", { exact: true })).toBeVisible();
  await page.keyboard.press("ArrowLeft");
  await expect(player.getByText("1 / 4", { exact: true })).toBeVisible();
  // No bar over the slides, but for a pointer at the top.
  const back = app.locator('[data-press="end-show"]');
  await expect(back).toHaveCount(0);
  const box = await app.locator("#player-frame").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + 10);
  await expect(back).toBeVisible();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(back).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(app.locator("#player-frame")).toHaveCount(0);
  await expect(app.locator('[data-press="present"]')).toBeVisible();
  await expect(app.locator("#editor")).toBeFocused();
});

test("words not sent and edits to a removed deck are not lost on the way out", async ({ page }) => {
  await provisionAndLogin(page.request, "bentokeepuser", "password123");
  const { projects } = await (await page.request.get(BASE + "/api/projects")).json();
  const project = projects[0].projectId;
  const agent = BASE + "/api/projects/" + project + "/agents/default_agent";
  const installed = await page.request.post(agent + "/plugins", {
    data: { names: ["use-bento-slides"] },
  });
  expect(installed.ok(), await installed.text()).toBeTruthy();
  const decks = agent + "/workbenches/slides/api/decks";
  const list = async () => (await (await page.request.get(decks)).json()).decks;
  await page.goto(BASE + "/app/" + project + "/default_agent/slides/main");
  const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
  const thumbs = app.frameLocator("#editor").locator(".ed-thumb");
  const box = app.getByRole("textbox").filter({ visible: true });
  const back = app.locator('[data-press="show-decks"]');
  await box.fill("Tide tables");
  await app.locator('[data-template="brief"]').click();
  await app.locator("#create-form [type=submit]").click();
  await expect(thumbs).toHaveCount(4);
  const chat = app.locator('[data-press="rail-toggle"]');
  if ((await chat.getAttribute("aria-pressed")) !== "true") await chat.click();
  await expect(box).toHaveValue("");
  await box.fill("Shorter titles");
  await back.click();
  await expect(box).toHaveValue("Tide tables");
  await app.locator("[data-open-deck]").click();
  await expect(thumbs).toHaveCount(4);
  await expect(box).toHaveValue("Shorter titles");

  const [{ id }] = await list();
  await expect(await page.request.delete(decks + "/" + id)).toBeOK();
  await expect(app.getByText(/文件已被删除|file was removed/)).toBeVisible();
  const editor = app.frameLocator("#editor");
  await editor.getByText(/^(新建幻灯片|New slide)$/).click();
  await editor.getByText("Blank", { exact: true }).click();
  await expect(thumbs).toHaveCount(5);
  const leave = app.locator("#leave-confirm");
  await back.click();
  await leave.getByRole("button", { name: /^(取消|Cancel)$/ }).click();
  await expect(thumbs).toHaveCount(5);
  expect(await list()).toHaveLength(0);
  await back.click();
  await leave.getByRole("button", { name: /^(另存为新文稿|Keep as a new deck)$/ }).click();
  await expect(app.locator("[data-open-deck]")).toHaveCount(1);
  expect((await list())[0].slides).toBe(5);
});
