/**
 * The confirm popover where only a real engine places it: the dialogs board
 * (`lib.html?topic=dialogs`) opens one from a button, as an install asks which agents.
 *
 * - On a wide screen it hangs from the button, inside the viewport; focus goes to its marked
 *   action, and Escape closes it and hands focus back to the button.
 * - On a phone it is a sheet on the bottom edge, its action in view, over a scrim whose press
 *   closes it.
 */
import { test, expect } from "@playwright/test";

const open = async (page, width, height) => {
  await page.setViewportSize({ width, height });
  await page.goto(`/lib.html?topic=dialogs&theme=modern&mode=light&lang=en`);
  const trigger = page.getByRole("button", { name: "Install", exact: true }).first();
  await trigger.click();
  const panel = page.getByRole("dialog", { name: "Install Meeting notes", exact: true });
  await expect(panel).toBeVisible();
  // Measured where it rests: its entrance slides and scales it in.
  await panel.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  return { trigger, panel };
};

test("hangs from its button on a wide screen, takes focus on its action, and gives it back", async ({
  page,
}) => {
  const { trigger, panel } = await open(page, 1440, 900);
  const [t, p] = [await trigger.boundingBox(), await panel.boundingBox()];
  // Under the button or over it, its edge lined up with the button's, never across it.
  expect(p.y >= t.y + t.height || p.y + p.height <= t.y).toBe(true);
  expect(Math.abs(p.x - t.x)).toBeLessThan(1);
  expect(p.x + p.width).toBeLessThanOrEqual(1440);
  await expect(panel.getByRole("button", { name: "Install", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
});

test("is a sheet on a phone's bottom edge, its action in view, closed by its scrim", async ({
  page,
}) => {
  const { panel } = await open(page, 390, 844);
  const box = await panel.boundingBox();
  expect(Math.round(box.y + box.height)).toBe(844);
  expect(Math.round(box.width)).toBe(390);
  await expect(panel.getByRole("button", { name: "Install", exact: true })).toBeInViewport({
    ratio: 1,
  });
  await page.mouse.click(195, 40);
  await expect(panel).toBeHidden();
});
