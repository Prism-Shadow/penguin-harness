// "Export as images…" in the File menu opens the editor's own dialog and gives a file for each slide,
// also where there is only room for the conversation, and in the dark.
import { readFile } from "node:fs/promises";
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
const BASE = process.env.BASE_URL;

const slide = (id, html) => ({
  id,
  elements: [{ id: id + "-t", type: "text", x: 96, y: 160, w: 900, h: 90, fontSize: 40, html }],
});
const deck = {
  format: "bento/slides",
  version: 1,
  title: "Tides",
  size: { width: 1280, height: 720 },
  slides: [slide("a", "Low water"), slide("b", "High water")],
};

for (const [name, width, height, colorScheme] of [
  ["a wide window", 1440, 860, "light"],
  ["a phone's width, in the dark", 390, 700, "dark"],
])
  test(`slides become pictures: ${name}`, async ({ page }) => {
    test.setTimeout(150_000);
    await page.setViewportSize({ width, height });
    await page.emulateMedia({ colorScheme });
    await provisionAndLogin(page.request, "bentoimages" + width, "password123");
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
    await page.goto(BASE + "/app/" + project + "/default_agent/slides/main");
    const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
    const editor = app.frameLocator("#editor");
    await app.locator("[data-open-deck]").click();
    await expect(editor.locator(".ed-thumb")).toHaveCount(2, { timeout: 40_000 });

    const files = [];
    page.on("download", (file) => files.push(file));
    const dialog = editor.getByRole("dialog");
    const ask = async () => {
      await app.locator('[data-press="file-button"]').click();
      await app.locator('[data-press="images"]').click();
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      // The keyboard is in it once the menu is gone.
      await page.keyboard.press("Tab");
      await expect(dialog.locator(":focus")).toHaveCount(1);
    };
    await ask();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);

    await ask();
    await dialog.getByRole("button", { name: /^(导出|Export)$/ }).click();
    await expect.poll(() => files.length).toBe(1);
    expect(files[0].suggestedFilename()).toBe("Tides-page-01.png");
    const png = await readFile(await files[0].path());
    // Twice the size of the slide, as the dialog begins with.
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([2560, 1440]);

    await ask();
    const [which, format, size] = await dialog.getByRole("combobox").all();
    await which.selectOption("all");
    await format.selectOption({ label: "JPEG" });
    await size.selectOption("1");
    await dialog.getByRole("button", { name: /^(导出|Export)$/ }).click();
    await expect.poll(() => files.length).toBe(3);
    expect(files.slice(1).map((file) => file.suggestedFilename())).toEqual([
      expect.stringMatching(/^Tides-page-01\.jpe?g$/),
      expect.stringMatching(/^Tides-page-02\.jpe?g$/),
    ]);
  });
