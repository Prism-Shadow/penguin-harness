/** Read the rendered quadrants, clockwise from twelve, rather than an SVG or CSS formula. */
import { expect, test } from "@playwright/test";

async function quadrants(icon) {
  const png = await icon.screenshot({ animations: "disabled" });
  return icon.evaluate(
    async (_, src) => {
      const image = new Image();
      image.src = src;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d");
      context.drawImage(image, 0, 0);
      // Sample well inside the sector, clear of its edge and the white rim.
      return [
        [0.61, 0.39],
        [0.61, 0.61],
        [0.39, 0.61],
        [0.39, 0.39],
      ].map(([x, y]) => {
        const { data } = context.getImageData(image.width * x, image.height * y, 1, 1);
        return Math.min(data[0], data[1], data[2]) > 240;
      });
    },
    `data:image/png;base64,${png.toString("base64")}`,
  );
}

test("the download disc fills once clockwise and waits without spinning", async ({ page }) => {
  await page.goto("/lib.html?topic=loading&theme=github&mode=light&lang=en");
  const icons = page.locator("[data-icon-progress]");
  const icon = icons.nth(3);
  const waiting = page.locator('[data-icon-progress="indeterminate"]');
  await expect(waiting).toBeVisible();
  await expect(waiting).not.toHaveAttribute("aria-valuenow", /.+/);
  expect(await waiting.evaluate((el) => el.getAnimations({ subtree: true }).length)).toBe(0);
  const slider = page.locator(".lib-stack").filter({ has: waiting }).getByRole("slider");
  for (const percent of [0, 25, 50, 75, 100]) {
    await slider.evaluate((el, value) => {
      el.valueAsNumber = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }, percent);
    await expect(icon).toHaveAttribute("aria-valuenow", String(percent));
    expect(await quadrants(icon)).toEqual([25, 50, 75, 100].map((end) => end <= percent));
  }
});
