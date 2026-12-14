/**
 * The Cost Center fits its cards at a laptop's width (the framed Web App on the demo API, whose
 * usage carries several Agents and models, tool requests and a page of errors).
 *
 * At 1024 px the sidebar leaves each half-width chart card about 330 px. The Token chart's
 * legend sat in its card header in a box that would not shrink, so it ran on one line past the
 * card and "Cache hit rate" was cut off at the card's edge. The errors table asked for 720 px,
 * more than the full-width card holds there, so its message column sat past the card's edge
 * behind a sideways scroll.
 *
 * - Given 1024 and 1440 px, in both languages, nothing in a card reaches past the card's edge,
 *   no part of the page scrolls sideways, and every legend label shows in full.
 */
import { expect, test } from "@playwright/test";

const ERRORS = { en: "Errors", zh: "异常" };

/** What lies out of place on the page, in client pixels. */
const misplaced = (page) =>
  page.evaluate(() => {
    const out = [];
    const name = (el) => (el.textContent ?? "").trim().slice(0, 40) || el.tagName.toLowerCase();
    const cards = [...document.querySelectorAll("main .ui-frame")];
    for (const card of cards) {
      const box = card.getBoundingClientRect();
      const style = getComputedStyle(card);
      const left = box.left + parseFloat(style.borderLeftWidth) - 0.5;
      const right = box.right - parseFloat(style.borderRightWidth) + 0.5;
      const title = name(card.querySelector("h3") ?? card);
      for (const el of card.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.left < left || r.right > right) {
          out.push(`${title}: "${name(el)}" reaches past the card`);
          break;
        }
      }
    }
    for (const el of document.querySelectorAll("main *")) {
      const overflow = getComputedStyle(el).overflowX;
      if (!["auto", "scroll"].includes(overflow)) continue;
      if (el.scrollWidth > el.clientWidth + 1) out.push(`"${name(el)}" scrolls sideways`);
    }
    for (const label of document.querySelectorAll("main ul li span")) {
      if (label.scrollWidth > label.clientWidth + 1) out.push(`legend "${name(label)}" is cut off`);
    }
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth) out.push("the page scrolls sideways");
    return out;
  });

for (const width of [1024, 1440]) {
  for (const lang of ["en", "zh"]) {
    test(`the Cost Center fits its cards (${lang}, ${width}px)`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`/app.html?route=%2Fusage&theme=github&mode=light&lang=${lang}`);
      await expect(page.getByText(ERRORS[lang], { exact: true }).first()).toBeVisible({
        timeout: 30_000,
      });
      await expect(page.locator("main table").first()).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      expect(await misplaced(page)).toEqual([]);
    });
  }
}
