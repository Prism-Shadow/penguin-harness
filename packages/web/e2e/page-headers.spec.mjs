/**
 * The top row at every width: the page's title and actions, the window's buttons beside them.
 *
 * - Given the desktop window on macOS or Windows, in Chinese or English, with the sidebar open or
 *   folded, when the window goes from 1440 to 768 px, then on every page nothing on the row lies
 *   over another part of it or leaves the row's line; the title keeps 10rem, or its own width when
 *   that is less, and is a hint in full once it is cut; a field shows its placeholder whole; and
 *   every action the page has at 1440 is still there, on the row or in its "…" menu.
 * - Given a narrower window, down to 320 px, then the header stands in the page, where nothing of
 *   it lies over the rest or leaves the window.
 * - And the same holds at the extra large text size.
 */
import { test, expect } from "@playwright/test";
import {
  foldSidebar,
  openShellPage,
  shellPages,
  shellRoutes,
  standInBridge,
} from "./shell-pages.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const WIDTHS = [1440, 1360, 1280, 1200, 1100, 1024, 960, 900, 840, 780, 768, 640, 480, 320];

/** What is wrong with the header now, and the names of its actions. */
function header({ phone }) {
  const seen = (el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const nameOf = (el) =>
    (el.getAttribute("aria-label") ?? el.placeholder ?? el.textContent).trim().slice(0, 40);
  const CONTROL = "button, a[href], input, select, [role=combobox], [role=tab], [role=radio]";
  const head =
    [...document.querySelectorAll('[data-slot="page-header"], [data-session-toolbar]')].find(
      (el) => seen(el) && !el.closest('[role="dialog"]'),
    ) ?? null;
  const box = (el) => {
    const { left, right, top, bottom } = el.getBoundingClientRect();
    return { left, right, top, bottom };
  };
  const faults = [];
  /** The text of a title that is cut and has no `title` with the whole of it. */
  let cut = null;
  // The row's line is the sidebar's own button's.
  const nav = document.querySelector('[data-slot="window-nav"] button')?.getBoundingClientRect();
  const line = nav && (nav.top + nav.bottom) / 2;
  const inHead = (el) => head !== null && head.contains(el);
  const parts = [...document.querySelectorAll(`${CONTROL}, h1`)]
    .filter((el) => seen(el) && !el.closest("[data-popup-open] *, [inert]"))
    .map((el) => ({ el, name: nameOf(el), ...box(el) }))
    .filter((part) => part.right - part.left > 1 && part.bottom - part.top > 1)
    .filter((part) =>
      phone ? inHead(part.el) : inHead(part.el) || (part.top + part.bottom) / 2 < line + 16,
    )
    .filter(({ el }) => !el.closest('[data-slot="popover-content"], [data-slot="sidebar"]'));
  for (const [i, a] of parts.entries()) {
    if (a.left < -0.5 || a.right > innerWidth + 0.5) faults.push(`${a.name} leaves the window`);
    if (!phone && inHead(a.el)) {
      const off = (a.top + a.bottom) / 2 - line;
      if (Math.abs(off) > 2) faults.push(`${a.name} is ${off.toFixed(1)} px off the row's line`);
    }
    for (const b of parts.slice(i + 1)) {
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const field = a.el.closest('[data-slot="input-group"]');
      if (field !== null && field === b.el.closest('[data-slot="input-group"]')) continue;
      if (across > 1 && down > 1) faults.push(`${a.name} lies over ${b.name} by ${across | 0} px`);
    }
  }
  const title = head?.querySelector("h1");
  if (title) {
    const texts = [title, ...title.querySelectorAll("*")].filter((el) =>
      [...el.childNodes].some((node) => node.nodeType === 3 && node.data.trim()),
    );
    const own = Math.max(...texts.map((el) => el.scrollWidth));
    const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
    const least = Math.min(own, 10 * rem);
    const shown = title.getBoundingClientRect().width;
    if (!phone && shown < least - 1.5)
      faults.push(`the title is ${shown | 0} px wide, under ${least | 0}`);
    for (const el of texts)
      if (el.scrollWidth > el.clientWidth + 1 && el.closest("[title]") === null)
        cut = el.textContent.trim();
  }
  for (const field of head?.querySelectorAll("input[placeholder]") ?? []) {
    if (!seen(field) || field.closest('[data-slot="popover-content"]')) continue;
    const style = getComputedStyle(field);
    const pen = document.createElement("canvas").getContext("2d");
    pen.font = style.font;
    const room =
      field.clientWidth -
      Number.parseFloat(style.paddingLeft) -
      Number.parseFloat(style.paddingRight);
    const needs = pen.measureText(field.placeholder).width;
    if (needs > room + 1) faults.push(`"${field.placeholder}" is cut: ${needs | 0} in ${room | 0}`);
  }
  const page = document.scrollingElement;
  if (page.scrollWidth > innerWidth + 1) faults.push("the window scrolls sideways");
  const actions = head?.querySelector('[data-slot="page-header-actions"]');
  const names = [
    ...(actions?.querySelectorAll(CONTROL) ?? []),
    ...document.querySelectorAll(`.pk-page-header-menu :is(${CONTROL})`),
  ].map(nameOf);
  return {
    faults,
    cut,
    names: [...new Set(names)].filter((name) => !/^(更多操作|More actions)$/.test(name)).sort(),
  };
}

test("every page the shell has is in the list these specs walk", async ({ page }) => {
  const listed = (await shellPages(page, "heads_list", "password123")).map(({ path }) => path);
  const routes = shellRoutes();
  expect(routes.length).toBeGreaterThan(15);
  const missing = routes.filter(({ pattern }) => !listed.some((path) => pattern.test(path)));
  expect(missing.map(({ path }) => path)).toEqual([]);
});

/** Waits until a new width has been answered: a dock closes, the sidebar folds beside one. */
const settled = () =>
  new Promise((done) => {
    const until = performance.now() + 3000;
    const look = () => {
      const runs = document
        .getAnimations()
        .some(
          (run) =>
            run.playState === "running" && run.effect.getComputedTiming().endTime !== Infinity,
        );
      if (runs && performance.now() < until) requestAnimationFrame(look);
      else requestAnimationFrame(() => setTimeout(done, 30));
    };
    setTimeout(look, 100);
  });

for (const [platform, locale, textSize] of [
  ["darwin", "zh", "m"],
  ["darwin", "en", "m"],
  ["win32", "zh", "m"],
  ["win32", "en", "m"],
  ["darwin", "en", "xl"],
  ["win32", "zh", "xl"],
])
  test(`the header at every width: ${platform}, ${locale}, text ${textSize}`, async ({ page }) => {
    test.setTimeout(900_000);
    await page.addInitScript(standInBridge, platform);
    const pages = await shellPages(page, `heads_${platform}`, "password123");
    await setAccountPrefs(page.request, { lang: locale, textSize });
    for (const entry of pages) {
      await page.setViewportSize({ width: WIDTHS[0], height: 900 });
      await openShellPage(page, entry);
      const whole = await page.evaluate(header, { phone: false });
      let hinted = false;
      for (const folded of [false, true]) {
        await page.setViewportSize({ width: WIDTHS[0], height: 900 });
        await foldSidebar(page, folded);
        for (const width of WIDTHS) {
          const phone = width < 768;
          if (phone && folded) continue;
          await page.setViewportSize({ width, height: 900 });
          await page.evaluate(settled);
          const { faults, names, cut } = await page.evaluate(header, { phone });
          const where = `${entry.name} at ${width}, ${folded ? "folded" : "open"}`;
          expect.soft(faults, where).toEqual([]);
          expect
            .soft(
              whole.names.filter((name) => !names.includes(name)),
              `${where}: actions that are gone`,
            )
            .toEqual([]);
          if (cut === null || hinted) continue;
          // It says the whole of it when pointed at.
          hinted = true;
          await page.locator(':is([data-slot="page-header"], [data-session-toolbar]) h1').hover();
          await expect
            .soft(page.locator('[data-slot="tooltip-content"]').first(), `${where}: the hint`)
            .toContainText(cut);
          await page.mouse.move(5, 895);
        }
      }
    }
  });
