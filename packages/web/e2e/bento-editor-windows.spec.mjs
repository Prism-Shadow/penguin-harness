// What the slide editor has in windows of its own, opened from the File menu: a deck's properties,
// its JSON, its pictures made smaller, the keys. And an answer to a comment, which has the person's name.
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
const BASE = process.env.BASE_URL;

const text = (id, html, y) => ({ id, type: "text", x: 96, y, w: 900, h: 90, fontSize: 40, html });
const deck = {
  format: "bento/slides",
  version: 1,
  title: "Tides",
  size: { width: 1280, height: 720 },
  slides: [{ id: "a", elements: [text("t", "Low water", 160), text("by", "By {{author}}", 400)] }],
};

for (const width of [1440, 390])
  test(`the File menu opens the editor's own windows at ${width} px`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height: 800 });
    const user = "bentowindows" + width;
    await provisionAndLogin(page.request, user, "password123");
    const { projects } = await (await page.request.get(BASE + "/api/projects")).json();
    const project = projects[0].projectId;
    const agent = BASE + "/api/projects/" + project + "/agents/default_agent";
    const installed = await page.request.post(agent + "/plugins", {
      data: { names: ["use-bento-slides"] },
    });
    expect(installed.ok(), await installed.text()).toBeTruthy();
    const decks = agent + "/workbenches/slides/api/decks";
    const made = await page.request.post(decks, {
      data: { id: "tides", text: JSON.stringify(deck) },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    const inFile = async () =>
      JSON.parse((await (await page.request.get(decks + "/tides")).json()).text);
    await page.goto(BASE + "/app/" + project + "/default_agent/slides/main");
    const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
    const editor = app.frameLocator("#editor");
    await app.locator("[data-open-deck]").click();
    const slide = editor.locator(".ed-canvas-wrap");
    await expect(slide.getByText("Low water", { exact: true })).toBeVisible({ timeout: 40_000 });
    const choose = async (...ids) => {
      await app.locator('[data-press="file-button"]').click();
      for (const id of ids) await app.locator(`[data-press="${id}"]`).click();
    };

    // The properties, alone in their window, and on the slide that names them.
    await choose("properties");
    const window = editor.locator(".ed-about");
    await expect(window.getByText("文档属性")).toBeVisible();
    await expect(window.getByRole("checkbox").filter({ visible: true })).toHaveCount(0);
    await window.getByRole("textbox").nth(1).fill("Ada");
    await window.getByRole("button", { name: "完成" }).click();
    await expect(window).toHaveCount(0);
    await expect(slide.getByText("By Ada")).toBeVisible();
    await expect.poll(async () => (await inFile()).meta?.author).toBe("Ada");

    await choose("more", "keys");
    await expect(window.getByRole("heading", { name: "快捷键与提示" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(window).toHaveCount(0);

    // There is none to make smaller: the editor says so, and leaves no window behind.
    await choose("more", "pictures");
    await expect(editor.locator(".ed-toast")).toBeVisible();
    await expect(window).toHaveCount(0);

    await choose("more", "json");
    const comments = [{ id: "c", author: "Agent", text: "Which day?", at: "2026-12-24T09:00:00Z" }];
    const slides = [{ id: "n", elements: [text("t", "Spring tide", 160)], comments }];
    await window.getByRole("textbox").fill(JSON.stringify({ ...deck, slides }));
    await window.getByRole("button").first().click();
    await expect(slide.getByText("Spring tide", { exact: true })).toBeVisible();
    await expect.poll(async () => (await inFile()).slides.map(({ id }) => id)).toEqual(["n"]);

    // An answer to a comment carries the name of who is signed in.
    await editor.locator(".ed-comment-marker").click();
    const thread = editor.locator(".ed-comment-pop");
    await thread.getByRole("textbox").fill("On Friday.");
    await thread.getByRole("button").nth(1).click();
    await expect
      .poll(async () => (await inFile()).slides[0].comments?.[0].replies?.[0])
      .toMatchObject({ author: user, text: "On Friday." });
  });
