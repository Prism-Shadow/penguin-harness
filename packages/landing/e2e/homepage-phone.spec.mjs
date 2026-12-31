/**
 * The home page on an iPhone, in Safari's engine.
 *
 * - Given the way down the page and back, nothing throws, nothing scrolls sideways and no picture
 *   pushes the words around.
 * - Given a title that takes more than one line, no line starts with a closing mark.
 * - Given a phone that lets no film play by itself, every film's place holds a picture, never an
 *   empty box or the browser's play button.
 * - Given a page moving under the bar, the bar covers it.
 */
import { devices, expect, test } from "@playwright/test";

test.use({ ...devices["iPhone 14"] });
test.beforeEach(({ page }) =>
  page.addInitScript(() => localStorage.setItem("penguin-site.lang", "zh")),
);

const open = async (page) => {
  await page.goto("/");
  await expect(page.locator("#community")).toBeAttached();
};
/** Scrolls as a finger does, a third of a screen at a time. */
const travel = (page, direction) =>
  page.evaluate(async (sign) => {
    const away = () =>
      sign > 0 ? scrollY + innerHeight < document.documentElement.scrollHeight - 2 : scrollY > 0;
    while (away()) {
      scrollBy({ top: (sign * innerHeight) / 3, behavior: "instant" });
      await new Promise((done) => setTimeout(done, 60));
    }
  }, direction);

test("goes down the page and back without a fault", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await open(page);
  const height = () => page.evaluate(() => document.documentElement.scrollHeight);
  const before = await height();
  await travel(page, 1);
  await travel(page, -1);
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  expect(Math.abs((await height()) - before)).toBeLessThan(4);
});

test("no line of a title starts with a closing mark", async ({ page }) => {
  await open(page);
  const starts = await page.locator("main h2:visible, main h3:visible").evaluateAll((titles) =>
    titles.flatMap((title) => {
      const found = [];
      const walker = document.createTreeWalker(title, NodeFilter.SHOW_TEXT);
      let line = null;
      while (walker.nextNode()) {
        const { data } = walker.currentNode;
        for (let i = 0; i < data.length; i += 1) {
          const range = document.createRange();
          range.setStart(walker.currentNode, i);
          range.setEnd(walker.currentNode, i + 1);
          const { top, width, height } = range.getBoundingClientRect();
          if (!width) continue;
          if (line !== null && top > line + height / 2 && /[：，、。；？！）」]/.test(data[i])) {
            found.push(title.textContent);
          }
          line = top;
        }
      }
      return found;
    }),
  );
  expect(starts).toEqual([]);
});

test("a phone that saves power gets pictures in place of the films", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLMediaElement.prototype.play = () =>
      Promise.reject(new DOMException("Not allowed", "NotAllowedError"));
  });
  await open(page);
  for (const place of [".app-film", ".os", ".film", ".case-film"]) {
    const film = page.locator(place).first();
    await film.scrollIntoViewIfNeeded();
    await film.evaluate((element) => element.scrollIntoView({ block: "center" }));
    const picture = film.locator("img").first();
    await expect(picture).toBeVisible();
    await expect.poll(() => picture.evaluate((img) => img.naturalWidth)).toBeGreaterThan(0);
    // The browser's own play button lies on a film that wants to start by itself and may not.
    await expect(film.locator("video[autoplay]")).toHaveCount(0);
  }
});

test("the bar covers what goes by under it", async ({ page }) => {
  await open(page);
  const alpha = await page
    .locator("header")
    .first()
    .evaluate((bar) => {
      const [, , , a] = getComputedStyle(bar).backgroundColor.match(/[\d.]+/g);
      return Number(a ?? 1);
    });
  expect(alpha).toBe(1);
});
