/**
 * A fold (`Fold`, packages/ui) whose movement does not run to its end: turned back before the
 * browser has drawn a frame of it, the browser drops the transition and tells nobody.
 *
 * - Given a closed group, when it is opened and closed again at once, then its rows leave the page.
 * - Given an open group, when it is closed and opened again at once, then it comes to rest open.
 * - Given a group that is closing, when the page around it is hidden, then its rows leave the page.
 */
import { test, expect } from "@playwright/test";

/** Clicks a header twice with no frame in between, each click rendered before the next. */
async function clickTwiceInOneFrame(header) {
  await header.evaluate(async (button) => {
    for (const expanded of [button.ariaExpanded !== "true", button.ariaExpanded === "true"]) {
      button.click();
      for (let i = 0; i < 100 && button.ariaExpanded !== String(expanded); i++) {
        await Promise.resolve();
      }
      if (button.ariaExpanded !== String(expanded)) throw new Error("The click was not rendered.");
    }
  });
}

/** The gallery's work group in the compact form, whose header folds all its rows. */
async function compactGroup(page) {
  await page.goto("/c/streaming?theme=modern&mode=light&lang=en");
  const frame = page.frameLocator("iframe.g-lib-frame");
  await frame.getByRole("button", { name: "Compact", exact: true }).click();
  const group = frame.locator(".ui-frame[data-step-view]");
  const rows = group.locator(".ui-tree > [data-depth]");
  await expect(rows).toHaveCount(0);
  return {
    header: group.locator("button[data-group-header]"),
    body: group.locator("[data-fold]"),
    rows,
  };
}

test("a group opened and closed at once leaves no rows behind", async ({ page }) => {
  const { header, rows } = await compactGroup(page);
  await clickTwiceInOneFrame(header);
  await expect(rows).toHaveCount(0);
});

test("a group closed and opened at once comes to rest open", async ({ page }) => {
  const { header, body, rows } = await compactGroup(page);
  await header.click();
  await expect(body.first()).toHaveAttribute("data-fold", "settled");
  await clickTwiceInOneFrame(header);
  await expect(body.first()).toHaveAttribute("data-fold", "settled");
  await expect(rows).toHaveCount(2);
});

test("a group hidden while it closes leaves no rows behind", async ({ page }) => {
  const { header, body, rows } = await compactGroup(page);
  await header.click();
  await expect(body.first()).toHaveAttribute("data-fold", "settled");
  await header.evaluate(async (button) => {
    const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    button.click();
    for (let i = 0; i < 3; i++) await nextFrame();
    document.body.style.display = "none";
  });
  await expect(rows).toHaveCount(0);
});
