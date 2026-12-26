/**
 * The Cost Center fits its cards at a laptop's width (the framed Web App on the demo API, whose
 * usage carries several Agents and models, tool requests and a page of errors).
 *
 * At 1024 px the sidebar leaves each half-width chart card about 330 px. The Token chart's
 * legend sat in its card header in a box that would not shrink, so it ran on one line past the
 * card and "Cache hit rate" was cut off at the card's edge. The errors table asked for 720 px,
 * more than the full-width card holds there, so its message column sat past the card's edge
 * behind a sideways scroll. And at every width the type column was narrower than its
 * "Unexpected" badge, which ran into the message beside it. Later its columns came back as soon as
 * the page was wider than 42rem, which left the message 11 px at 1048 px.
 *
 * - Given widths from 1024 to 1440 px, in both languages, nothing in a card reaches past the
 *   card's edge, no words in a table cell run out of its cell, no part of the page scrolls
 *   sideways, and every legend label shows in full.
 */
import { expect, test } from "@playwright/test";

const ERRORS = { en: "Errors", zh: "异常" };

/** What lies out of place on the page, in client pixels. */
const misplaced = (page) =>
  page.evaluate(() => {
    const out = [];
    const name = (el) => (el.textContent ?? "").trim().slice(0, 40) || el.tagName.toLowerCase();
    const cards = [...document.querySelectorAll('main [data-slot="card"]')];
    if (cards.length === 0) out.push("there is no card");
    for (const card of cards) {
      const box = card.getBoundingClientRect();
      const style = getComputedStyle(card);
      const left = box.left + parseFloat(style.borderLeftWidth) - 0.5;
      const right = box.right - parseFloat(style.borderRightWidth) + 0.5;
      const title = name(card.querySelector('[data-slot="card-title"]') ?? card);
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
    // A cell's own padding is the gap to the next column, so its words stop at the padding (a
    // button may be drawn into it). What a parent cuts off with "…" ends at the parent's edge.
    for (const cell of document.querySelectorAll("main td, main th")) {
      if (cell.getClientRects().length === 0) continue; // a column the narrow table folds away
      const edge =
        cell.getBoundingClientRect().right - parseFloat(getComputedStyle(cell).paddingRight) + 0.5;
      const texts = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
      while (texts.nextNode()) {
        const parent = texts.currentNode.parentElement;
        if (!parent.checkVisibility() || parent.closest(".sr-only, [class*=sr-only]") !== null)
          continue;
        const words = document.createRange();
        words.selectNodeContents(texts.currentNode);
        let { right } = words.getBoundingClientRect();
        for (let el = parent; el !== cell; el = el.parentElement)
          if (getComputedStyle(el).overflowX !== "visible")
            right = Math.min(right, el.getBoundingClientRect().right);
        if (right > edge) {
          out.push(`"${name(cell)}" runs out of its cell`);
          break;
        }
      }
    }
    const doc = document.documentElement;
    if (doc.scrollWidth > doc.clientWidth) out.push("the page scrolls sideways");
    return out;
  });

for (const width of [1024, 1056, 1088, 1216, 1248, 1440]) {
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
