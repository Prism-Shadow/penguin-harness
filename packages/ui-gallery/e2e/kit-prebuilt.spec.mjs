import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

test("A standalone consumer needs neither a Tailwind scan nor the host theme", async ({ page }) => {
  const kit = new URL("../../kit/", import.meta.url);
  execFileSync(process.execPath, ["scripts/build-css.mjs", "--check"], { cwd: kit });
  await page.setContent(`<body class="style-penguin">
    <div class="flex items-center gap-2">
      <button class="pk-button pk-button-variant-default pk-button-size-default inline-flex items-center">Try</button>
      <span class="text-sm">Demo</span>
    </div></body>`);
  await page.addStyleTag({ path: fileURLToPath(new URL("dist/prebuilt.css", kit)) });
  const button = page.getByRole("button");
  await expect(page.locator("div")).toHaveCSS("display", "flex");
  await expect(page.locator("div")).toHaveCSS("gap", "8px");
  await expect(button).toHaveCSS("height", "32px");
  await expect(page.locator("span")).toHaveCSS("font-size", "14px");
  const light = await button.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(light).not.toBe("rgba(0, 0, 0, 0)");
  await page.locator("html").evaluate((el) => el.classList.add("dark"));
  await expect(button).not.toHaveCSS("background-color", light);
});

test("Reading text grows and shrinks with the text size setting, its line and its code with it", async ({
  page,
}) => {
  const kit = new URL("../../kit/", import.meta.url);
  execFileSync(process.execPath, ["scripts/build-css.mjs", "--check"], { cwd: kit });
  await page.setContent(`<body class="style-penguin">
    <div class="pk-typography pk-typography-size-default">
      <p>Read <code>src/view.ts</code> first.</p><ul><li>One</li></ul><table><tr><td>1</td></tr></table>
    </div>
    <nav class="pk-toc">Contents</nav></body>`);
  await page.addStyleTag({ path: fileURLToPath(new URL("dist/prebuilt.css", kit)) });
  // The setting is the root's font size (packages/ui boot.ts, TEXT_SIZE_PX): XS, M and XL.
  for (const [root, reading, line, table, toc] of [
    [14, 13.125, 22.3125, 12.25, 11.375],
    [16, 15, 25.5, 14, 13],
    [20, 18.75, 31.875, 17.5, 16.25],
  ]) {
    await page.locator("html").evaluate((el, px) => (el.style.fontSize = `${px}px`), root);
    const sizes = await page.evaluate(() => {
      const style = (selector) => getComputedStyle(document.querySelector(selector));
      const px = (selector) => parseFloat(style(selector).fontSize);
      return {
        reading: [px("p"), px("li")],
        line: parseFloat(style("p").lineHeight),
        code: px("code"),
        table: px("td"),
        toc: px("nav"),
      };
    });
    const near = (value) => expect.closeTo(value, 2);
    expect(sizes, `at a root of ${root}px`).toEqual({
      reading: [near(reading), near(reading)],
      line: near(line),
      code: near(reading * 0.875),
      table: near(table),
      toc: near(toc),
    });
  }
});
