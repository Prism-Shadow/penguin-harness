/**
 * Folding the sidebar to its icons and back, read on every frame, in a conversation somebody reads.
 *
 * - The icons both states show, the row across the window's top and the page's top edge stand still.
 * - What the page shows goes one way to its place, with no jump at either end, also when the fold is
 *   turned back halfway.
 * - Folded, the column of icons stays, the foot's three among them, and the page's surface has the
 *   whole window.
 * - Somebody who has scrolled up stays on their line, or is back on it where the folded page has too
 *   little text below it.
 * - An open find bar's buttons stay at the page's end, under the notice about the password.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openShellPage, shellPages, standInBridge } from "./shell-pages.mjs";

test.use({ viewport: { width: 1440, height: 860 } });

/** Presses the sidebar's button, again after `turnAt` frames, and reads every frame until it rests. */
const fold = (page, turnAt = null) =>
  page.evaluate(async (turnAt) => {
    const shell = document.querySelector(".ui-shell");
    const press = () => document.querySelector('[data-slot="window-nav"] button').click();
    const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)));
    const seen = (el) => el.checkVisibility({ visibilityProperty: true });
    const all = (selector) => [...document.querySelectorAll(selector)].filter(seen);
    const icons = all(
      '[data-slot="window-nav"] svg, .panel-switches svg, [data-slot="sidebar-container"] [data-icon-cell] [data-slot="sidebar-menu-icon"]',
    );
    const page = all('[data-slot="page-bar-content"]')[0];
    const box = all('[data-slot="prompt-input"]')[0];
    const lines = all('[data-slot="markdown"] p');
    const line = lines.find((p) => p.getBoundingClientRect().top > 300);
    const close = all('[role="search"] button').at(-1);
    const at = (el) => {
      const { left, top } = el.getBoundingClientRect();
      return { left, top };
    };
    const read = () => ({
      icons: icons.map((el) => (seen(el) ? at(el) : null)),
      top: at(page).top,
      box: at(box).left,
      line: at(line),
      close: close ? at(close) : at(page),
    });
    const frames = [read()];
    press();
    for (let i = 0, still = 0; still < 10; i += 1) {
      await frame();
      if (i === turnAt) press();
      frames.push(read());
      still = shell.hasAttribute("data-folding") || i < 5 ? 0 : still + 1;
    }
    const [first, last] = [frames[0], frames.at(-1)];
    // Those that the folded column has as well.
    const shared = icons.flatMap((_, i) => (first.icons[i] && last.icons[i] ? [i] : []));
    const off = (a, b) => Math.max(Math.abs(a.left - b.left), Math.abs(a.top - b.top));
    // How far something goes past where it stood and where it ends up standing.
    const past = (name, side) => {
      const [a, b] = [first[name][side], last[name][side]];
      return Math.max(
        ...frames.map(({ [name]: { [side]: now } }) =>
          Math.max(Math.min(a, b) - now, now - Math.max(a, b)),
        ),
      );
    };
    const steps = frames.slice(1).map((f, i) => f.box - frames[i].box);
    return {
      shared: shared.length,
      moved: Math.max(...frames.flatMap((f) => shared.map((i) => off(f.icons[i], first.icons[i])))),
      top: Math.max(...frames.map((f) => Math.abs(f.top - first.top))),
      way: last.box - first.box,
      least: Math.min(...steps),
      most: Math.max(...steps),
      line: Math.max(...frames.map((f) => Math.abs(f.line.top - first.line.top))),
      past: past("line", "top"),
      find: Math.max(past("close", "left"), past("close", "top")),
      apart: Math.max(
        ...frames.map((f) => Math.abs(f.line.left - f.box - (first.line.left - first.box))),
      ),
    };
  }, turnAt);

test("nothing jumps as the sidebar folds and unfolds, and the reader stays on their line", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.addInitScript(standInBridge, "darwin");
  const pages = await shellPages(page, "fold_reader", "password123");
  await openShellPage(
    page,
    pages.find(({ name }) => name === "conversation"),
  );
  await page.locator('[data-slot="markdown"] p').last().hover();
  await page.mouse.wheel(0, -900);
  await page.waitForTimeout(600);

  const stands = ({ shared, moved, top, line, apart }, way) => {
    // The Project, New chat, Agents, the App Center, the account; the row's four; the panels' two.
    expect(shared, way).toBeGreaterThanOrEqual(11);
    expect(moved, `${way}: an icon moved`).toBeLessThan(0.6);
    expect(top, `${way}: the page's top moved`).toBeLessThan(0.6);
    expect(line, `${way}: the line being read moved up or down`).toBeLessThan(1);
    expect(apart, `${way}: the text and the message box went apart`).toBeLessThan(1);
  };
  for (const way of ["folding", "unfolding"]) {
    const seen = await fold(page);
    stands(seen, way);
    // The page is wider on one side by as much as the edge goes: the column's middle by half.
    expect(Math.abs(seen.way), way).toBeGreaterThan(80);
    const [least, most] = way === "folding" ? [-seen.most, -seen.least] : [seen.least, seen.most];
    // The spring goes a hair past its end.
    expect(least, `${way}: a step back`).toBeGreaterThan(-1);
    expect(most, `${way}: a jump`).toBeLessThan(Math.abs(seen.way) * 0.6);
    if (way === "unfolding") continue;
    const ground = page.locator(".shell-ground");
    await expect(ground).toHaveCSS("opacity", "1");
    expect(await ground.boundingBox()).toEqual({ x: 0, y: 0, width: 1440, height: 860 });
    for (const name of ["帮助", "已归档对话", "设置"])
      await expect(
        page.locator(`[data-slot="sidebar-footer"] button[aria-label="${name}"]:visible`),
      ).toHaveCount(1);
  }
  const back = await fold(page, 6);
  stands(back, "turned back");
  expect(Math.abs(back.way), "turned back, it ends where it began").toBeLessThan(0.6);

  // In a narrow window the text wraps anew.
  const view = page.locator('[data-find-region="conversation"]');
  const below = () => view.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  await page.setViewportSize({ width: 900, height: 860 });
  const comesBack = async (up) => {
    await view.evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect.poll(below).toBeLessThan(1.5);
    await page.mouse.wheel(0, -up);
    await page.waitForTimeout(600);
    const before = await below();
    expect(before).toBeGreaterThan(up - 2);
    for (const way of ["folding", "unfolding"]) {
      expect((await fold(page)).past, `${way}, ${up} px from the end: a jump`).toBeLessThan(3);
      // Longer than the conversation holds a line by itself after a change of width.
      await page.waitForTimeout(1200);
    }
    expect(Math.abs((await below()) - before), `${up} px from the end: another line`).toBeLessThan(
      2,
    );
  };
  for (const up of [40, 200]) await comesBack(up);

  // The notice above, in English, has a line less beside the folded sidebar: the transcript's view gets
  // taller and its text shorter at once, and the browser pulls the view back from its end.
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: false, lang: "en" });
  await page.reload();
  const notice = page.locator("[data-shell-notices] [data-banner]");
  await notice.waitFor();
  await page.locator('[data-slot="markdown"] p').last().waitFor();
  await page.setViewportSize({ width: 768, height: 860 });
  await page.waitForTimeout(600);
  await page.locator('[data-slot="markdown"] p').last().hover();
  const tall = (await notice.boundingBox()).height;
  await fold(page);
  expect((await notice.boundingBox()).height, "the notice has a line less").toBeLessThan(tall - 10);
  await fold(page);
  await page.waitForTimeout(1200);
  for (const up of [40, 120]) await comesBack(up);

  // The bar has another form beside the open sidebar here, and stands under the notice.
  await page.keyboard.press("ControlOrMeta+f");
  await page.getByRole("search").waitFor();
  await page.waitForTimeout(600);
  for (const way of ["folding", "unfolding"]) {
    expect((await fold(page)).find, `${way}: the find bar's button leaves its place`).toBeLessThan(
      1,
    );
    await page.waitForTimeout(300);
  }
});
