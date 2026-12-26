/**
 * A press lands on the control that is drawn under it.
 *
 * Marks smaller than 24px take the click over more than they draw (the kit's DESIGN.md §Focus and
 * state), and that reach has to end before a neighbour. In Project settings > Security each rule
 * has its pencil and then its switch: the switch once reached over the pencil's edge, so a press
 * meant to open the rule turned the rule off instead.
 *
 * - Given the security rules, at normal and at the largest text, in a wide and in a phone's
 *   window, pressing the pencil on each of its last pixels, those beside the switch, and on its
 *   first ones opens the rule and leaves the switch as it was.
 * - A press in the gap beside the switch, on its own side, still flips the switch.
 */
import { expect, test } from "@playwright/test";

const ROUTE = encodeURIComponent("/agents?projectSettings=security");

for (const { width, size } of [
  { width: 1200, size: "m" },
  { width: 1200, size: "xl" },
  { width: 390, size: "m" },
]) {
  test(`a rule's pencil keeps its own edge at ${width}px, text ${size}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`/app.html?route=${ROUTE}&theme=modern&lang=en&size=${size}`);
    await page.locator("html[data-gallery-ready]").waitFor();
    const row = page.locator('[data-settings-anchor="command-policy-rule-0"]');
    const toggle = row.getByRole("switch");
    const pencil = row.getByRole("button", { name: /^Edit/ });
    await pencil.scrollIntoViewIfNeeded();
    const state = await toggle.getAttribute("aria-checked");
    const pattern = page.getByRole("textbox", { name: "Regular expression" });
    // The editor opens in the row's place, with a Cancel of its own.
    const cancel = pattern
      .locator('xpath=ancestor::*[.//button[normalize-space()="Cancel"]][1]')
      .getByRole("button", { name: "Cancel", exact: true });
    const { width: wide } = await pencil.boundingBox();
    for (const inside of [0.5, 1, 2, 3, 4, wide - 4, wide - 2, wide - 0.5]) {
      const box = await pencil.boundingBox();
      await page.mouse.click(box.x + inside, box.y + box.height / 2);
      await expect(pattern, `${inside}px inside the pencil opens the rule`).toBeVisible();
      await cancel.click();
      await expect(pattern).toHaveCount(0);
      expect(await toggle.getAttribute("aria-checked"), `${inside}px inside the pencil`).toBe(
        state,
      );
    }
    const box = await toggle.boundingBox();
    await page.mouse.click(box.x - 2, box.y + box.height / 2);
    await expect(toggle).not.toHaveAttribute("aria-checked", state);
  });
}
