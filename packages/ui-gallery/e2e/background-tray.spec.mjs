/**
 * The background tray's open list says when there is more of it.
 *
 * - Given the column has the room, every row shows and nothing scrolls.
 * - Given it has not, the list ends in the middle of a row, before scrolling and wherever a
 *   scroll comes to rest until its end; at the end the last row shows whole.
 */
import { test, expect } from "@playwright/test";

/** The open list of the attachments board: a summary with five rows, in a window this tall. */
async function openList(page, height, theme) {
  await page.setViewportSize({ width: 1280, height });
  await page.goto(`/lib.html?topic=attachments&theme=${theme}&mode=light&lang=en`);
  const list = page.locator('[data-board="background"] section ul').nth(2);
  await expect(list.locator("li")).toHaveCount(5);
  await list.scrollIntoViewIfNeeded();
  return list;
}

/** How much of the lowest row in view shows, and whether there is anything below the list's foot. */
const foot = (list) =>
  list.evaluate((ul) => {
    const { bottom } = ul.getBoundingClientRect();
    const rows = [...ul.children].map((row) => row.getBoundingClientRect());
    const lowest = rows.filter((row) => row.top < bottom - 1).at(-1);
    return {
      shown: Math.round((10 * (Math.min(bottom, lowest.bottom) - lowest.top)) / lowest.height) / 10,
      more: ul.scrollTop + ul.clientHeight < ul.scrollHeight - 1,
    };
  });

test("the background tray shows all its rows where there is room", async ({ page }) => {
  const list = await openList(page, 900, "github");
  expect(await foot(list)).toEqual({ shown: 1, more: false });
});

// A row's height is the theme's.
for (const theme of ["modern", "geek", "github", "doodle"])
  test(`a background tray that scrolls always cuts a row in half (${theme})`, async ({ page }) => {
    const list = await openList(page, 300, theme);
    expect(await foot(list)).toEqual({ shown: 0.5, more: true });
    await list.hover();
    await page.mouse.wheel(0, 20);
    await expect.poll(() => list.evaluate((ul) => ul.scrollTop)).toBeGreaterThan(0);
    await expect.poll(() => foot(list)).toEqual({ shown: 0.5, more: true });
    await page.mouse.wheel(0, 600);
    await expect.poll(() => foot(list)).toEqual({ shown: 1, more: false });
  });
