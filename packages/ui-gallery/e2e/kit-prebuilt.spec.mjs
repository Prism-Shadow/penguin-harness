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
