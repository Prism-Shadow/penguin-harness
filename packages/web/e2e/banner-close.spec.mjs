/**
 * The × of a notice across the page, the initial-password one, which every new user has.
 *
 * - Given any width from a phone's to a desktop's, in Chinese and English, at the usual and at the
 *   largest text, then the × stands at the notice's right edge, level with its first line, and no
 *   word lies under it. (Narrower than 28rem it took a row of its own at the left.)
 * - Given another button before the ×, then that button may move under the text, and the × stays.
 */
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;

/** Where the × stands wrongly at this width, in words, or null. */
const misplaced = () => {
  const banner = document.querySelector('[data-slot="alert-banner"]');
  const close = banner.querySelector('[data-slot="alert-action"] > :last-child');
  const text = banner.querySelector('[data-slot="alert-description"]');
  const box = banner.getBoundingClientRect();
  const x = close.getBoundingClientRect();
  const range = document.createRange();
  range.selectNodeContents(text);
  const lines = [...range.getClientRects()].filter((r) => r.width > 1);
  const end = box.right - parseFloat(getComputedStyle(banner).paddingRight);
  const off = (x.top + x.bottom - lines[0].top - lines[0].bottom) / 2;
  const said = [];
  if (Math.abs(x.right - end) > 1) said.push(`${Math.round(end - x.right)}px from the right edge`);
  if (Math.abs(off) > 4) said.push(`${Math.round(off)}px off the first line`);
  if (x.top < box.top || x.bottom > box.bottom) said.push("past the notice");
  if (lines.some((r) => r.right > x.left && r.bottom > x.top && r.top < x.bottom))
    said.push("over a word");
  return said.length === 0 ? null : `${innerWidth}px: ${said.join(", ")}`;
};

for (const lang of ["zh", "en"]) {
  for (const textSize of ["m", "xl"]) {
    test(`a notice's × stays in its corner at every width (${lang}, ${textSize})`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      await provisionAndLogin(page.request, `close_${randomUUID().slice(0, 8)}`, "password123");
      await setAccountPrefs(page.request, { lang, textSize });
      await page.goto(`${BASE}/chat/new`);
      const banner = page.locator('[data-slot="alert-banner"]');
      await expect(banner).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const sweep = async () => {
        const wrong = [];
        for (let width = 320; width <= 1280; width += 32) {
          await page.setViewportSize({ width, height: 800 });
          // Two frames: the notice measures its buttons in the first.
          await page.evaluate(
            () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
          );
          const said = await page.evaluate(misplaced);
          if (said !== null) wrong.push(said);
        }
        return wrong;
      };
      expect(await sweep()).toEqual([]);

      // The other form: the button stands before the × instead of in the text, as the kit marks it.
      await banner.evaluate((el) => {
        const actions = el.querySelector('[data-slot="alert-action"]');
        el.querySelector('[data-slot="alert-description"] button').hidden = true;
        const button = actions.lastElementChild.cloneNode();
        button.className = "h-7 px-2.5 border";
        button.textContent = "Change it now";
        actions.prepend(button);
        el.dataset.close = "last";
      });
      expect(await sweep()).toEqual([]);
    });
  }
}
