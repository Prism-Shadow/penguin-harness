/**
 * Folding the sidebar restyles the parts that move, never what the page or the lists hold.
 *
 * The fold's state is an attribute on the shell, with the whole app below it. One rule under it that
 * ends in `*`, `:first-child` or `[data-slot]`, or one inherited property that turns with it
 * (`visibility`, or a custom property a transition runs on), has every element there styled again:
 * on the frame that should answer the press, on the last one, or on each in between.
 *
 * - Given thousands of elements in the page and in the sidebar's lists, when the sidebar folds and
 *   unfolds, then no style pass visits even a third of either.
 * - And what the folded sidebar does not show is out of the keyboard's reach, and back once open.
 *
 * Counted, not timed: the browser reports how many elements each style pass visited.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const HELD = 3000;

const fill = (page, selector) =>
  page
    .locator(selector)
    .first()
    .evaluate((host, count) => {
      const block = document.createElement("div");
      block.style.cssText = "height: 1px; overflow: hidden";
      for (let i = 0; i < count; i += 1) block.append(document.createElement("span"));
      host.append(block);
    }, HELD);

test("folding the sidebar leaves the page's and the lists' elements alone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await provisionAndLogin(page.request, `foldstyle${process.pid}`, "password123");
  await page.goto(`${BASE}/agents`);
  const lists = '[data-slot="sidebar-content"][data-only="open"]';
  await fill(page, '[data-slot="page-frame-content"] > *');
  await fill(page, lists);
  await page.locator(lists).evaluate((host) => {
    host.append(Object.assign(document.createElement("button"), { id: "listed" }));
  });
  const reached = () =>
    page.evaluate(() => {
      const button = document.getElementById("listed");
      button.focus();
      const got = document.activeElement === button;
      button.blur();
      return got;
    });
  const shell = page.locator('[data-slot="app-shell"]');
  const toggle = page.locator('[data-slot="window-nav"] button, [data-sidebar="trigger"]').first();
  await toggle.hover();
  await page.waitForTimeout(400);

  const browser = page.context().browser();
  await browser.startTracing(page, { categories: ["devtools.timeline"] });
  for (const state of ["collapsed", "expanded"]) {
    await toggle.click();
    await expect(shell).toHaveAttribute("data-sidebar", state);
    await expect(page.locator("[data-folding]")).toHaveCount(0);
    expect(await reached(), `the lists' controls, ${state}`).toBe(state === "expanded");
  }
  const trace = JSON.parse((await browser.stopTracing()).toString());
  const passes = trace.traceEvents
    .filter((event) => event.name === "UpdateLayoutTree")
    .map((event) => event.args?.elementCount ?? event.args?.beginData?.elementCount ?? 0);
  expect(passes.length, "the fold was traced").toBeGreaterThan(10);
  expect(Math.max(...passes)).toBeLessThan(HELD / 3);
});
