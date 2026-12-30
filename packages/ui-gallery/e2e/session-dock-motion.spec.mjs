/**
 * How a conversation's dock moves. The dock's box is what is animated, its width at the side and
 * its height along a phone's bottom; what it holds is laid out at the open size from the start.
 *
 * - Given a conversation, when a tool opens, then the dock slides in once, and further tools join
 *   it without any motion; with reduced motion nothing slides at all.
 * - Given the dock half way in, when its edge is dragged, then the edge follows the pointer and
 *   stays where it was let go. The page beside it takes clicks meanwhile.
 * - Given a dock at its widest in a window that grows, when it takes its new size, then it is
 *   there at once, and the header button beside it can be pressed.
 * - Given a dock just moved from the side to the bottom, a tab can be dragged back at once.
 */
import { expect, test } from "@playwright/test";
import { tapTold } from "../../web/e2e/tap-told.mjs";

/** Opens the tools ball's menu. On a phone the ball waits behind its handle at the edge. */
async function openLauncher(page) {
  const ball = page.getByTestId("dock-launcher-ball");
  const handle = page.locator('[data-slot="floating-ball-handle"]');
  await expect(ball).toBeAttached();
  if (page.viewportSize().width < 768) await handle.click();
  await ball.click();
}

for (const [width, reducedMotion] of [
  [1280, "no-preference"],
  [375, "no-preference"],
  [375, "reduce"],
]) {
  test(`opening a Session tool preserves native dock motion at ${width}px with ${reducedMotion}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 820 });
    await page.emulateMedia({ reducedMotion });
    await page.goto("app.html?route=%2Fchat%2Fs-hooks-index&lang=en&theme=modern");
    const transitions = [];
    await page.exposeFunction("recordDockTransition", (property) => transitions.push(property));
    await page.evaluate(() => {
      document.addEventListener("transitionrun", (event) => {
        if (event.target.matches('[data-testid="dock"]'))
          window.recordDockTransition(event.propertyName);
      });
    });
    await openLauncher(page);
    await page.getByTestId("dock-launcher-open-agents").click();
    const dock = page.locator('[data-testid="dock"][data-open="true"]');
    const agent = dock.getByRole("tab", { name: /agent/i, selected: true });
    await expect(agent).toBeVisible();
    const axis = width < 600 ? "height" : "width";
    if (reducedMotion !== "reduce") await expect.poll(() => transitions).toEqual([axis]);
    await dock.evaluate((element) => Promise.all(element.getAnimations().map((a) => a.finished)));
    await dock.getByTestId("dock-add").click();
    await page.getByTestId("dock-add-trace").click();
    await dock.getByTestId("dock-add").click();
    await page.getByTestId("dock-add-agents").click();
    await expect(agent).toBeVisible();
    expect(transitions).toEqual(reducedMotion === "reduce" ? [] : [axis]);
  });
}

for (const phone of [false, true]) {
  test.describe(phone ? "phone touch" : "desktop mouse", () => {
    test.use({ viewport: { width: phone ? 390 : 1280, height: 900 }, hasTouch: phone });
    test("a first drag can interrupt the dock entrance", async ({ page }) => {
      await page.goto(
        `app.html?route=%2Fchat%2Fs-hooks-index&lang=en&theme=${phone ? "modern" : "geek"}`,
      );
      const dock = page.locator('[data-testid="dock"][data-open="true"]');
      const handle = page.getByTestId("dock-resizer").filter({ visible: true });
      await page.evaluate(() => {
        document.addEventListener("transitionrun", (event) => {
          if (!event.target.matches('[data-testid="dock"]')) return;
          const entry = event.target
            .getAnimations()
            .find((a) => a.transitionProperty === event.propertyName);
          if (entry) {
            entry.pause();
            entry.currentTime = entry.effect.getTiming().duration * 0.15;
          }
        });
      });
      await openLauncher(page);
      await page.getByTestId("dock-launcher-open-agents").click();
      await expect
        .poll(() => dock.evaluate((el) => el.getAnimations()[0]?.playState))
        .toBe("paused");
      const before = await dock.boundingBox();
      await dock.evaluate((el) => {
        const entry = el.getAnimations()[0];
        entry.currentTime = entry.effect.getTiming().duration * 0.55;
      });
      const later = await dock.boundingBox();
      const axis = phone ? "height" : "width";
      expect(later[axis] - before[axis]).toBeGreaterThan(10);
      const grip = await handle.boundingBox();
      const x = Math.round(grip.x + grip.width / 2);
      const y = Math.round(grip.y + grip.height / 2);
      const frame = await dock.boundingBox();
      const reach = phone ? grip.height : grip.width;
      expect(Math.abs(phone ? frame.y - y : frame.x - x)).toBeLessThanOrEqual(reach);

      if (!phone) {
        const files = page.getByRole("button", { name: "Show 1 more", exact: true });
        await files.scrollIntoViewIfNeeded();
        const button = await files.boundingBox();
        const clickX = Math.max(button.x + 2, Math.min(x, button.x + button.width - 2));
        await page.mouse.click(clickX, button.y + button.height / 2);
        await expect(files).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Show less" }).first()).toBeVisible();
      }
      const edge = async () => {
        const box = await dock.boundingBox();
        return phone ? box.y : box.x;
      };
      let pressedAt;
      if (phone) {
        const composer = page.locator('[data-slot="composer"] textarea:visible').first();
        await composer.tap();
        await expect(composer).toBeFocused();
        pressedAt = await edge();
        const cdp = await page.context().newCDPSession(page);
        await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
        await cdp.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x, y: y + 45 }],
        });
        await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      } else {
        await page.mouse.move(x, y);
        pressedAt = await edge();
        await page.mouse.down();
        // Inwards: at this width the dock opens as wide as it goes.
        await page.mouse.move(x + 60, y, { steps: 3 });
        await page.mouse.up();
      }
      // As far as the pointer: the edge keeps the distance at which it was taken.
      expect(Math.abs((await edge()) - pressedAt - (phone ? 45 : 60))).toBeLessThan(2);
      if (phone) {
        await tapTold(page, dock.getByTestId("dock-fullscreen"), () =>
          expect(dock).toHaveAttribute("data-fullscreen", "full"),
        );
      }
    });
  });
}

test("widening an open dock leaves the Session info button clickable", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("app.html?route=%2Fchat%2Fs-hooks-index&lang=en&theme=geek");
  await openLauncher(page);
  await page.getByTestId("dock-launcher-open-agents").click();
  const handle = page.getByTestId("dock-resizer").filter({ visible: true });
  const dock = page.locator('[data-testid="dock"][data-position="right"]');
  const info = page.getByRole("button", { name: "Session info", exact: true });
  const settled = () =>
    dock.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await settled();
  const grip = await handle.boundingBox();
  await page.mouse.move(grip.x + 3, grip.y + 100);
  await page.mouse.down();
  await page.mouse.move(1, grip.y + 100, { steps: 3 });
  await page.mouse.up();
  await settled();
  const widest = (await dock.boundingBox()).width;
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect.poll(async () => (await dock.boundingBox()).width).toBeLessThan(widest);
  await settled();
  const moved = await dock.evaluateHandle((el) => {
    const properties = [];
    el.addEventListener("transitionrun", (event) => {
      if (event.target === el) properties.push(event.propertyName);
    });
    return properties;
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect
    .poll(async () => Math.abs((await dock.boundingBox()).width - widest))
    .toBeLessThan(2);
  expect(await moved.jsonValue()).toEqual([]);
  const button = await info.boundingBox();
  expect(button.x + button.width).toBeLessThanOrEqual((await dock.boundingBox()).x);
  // Its last two pixels before the dock.
  await page.mouse.click(button.x + button.width - 2, button.y + button.height / 2);
  await expect(info).toHaveAttribute("aria-expanded", "true");
});

for (const reducedMotion of ["no-preference", "reduce"]) {
  test(`a moved dock accepts a tab drag immediately with ${reducedMotion} motion`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.emulateMedia({ reducedMotion });
    await page.goto("app.html?route=%2Fchat%2Fs-hooks-index&lang=en&theme=modern");
    const right = page.locator('[data-testid="dock"][data-position="right"][data-open="true"]');
    const bottom = page.locator('[data-testid="dock"][data-position="bottom"][data-open="true"]');
    await page.getByTestId("dock-toggle-right").click();
    await right.getByTestId("dock-pick-workspace").click();
    await right.getByTestId("dock-add").click();
    await page.getByTestId("dock-add-trace").click();

    const arrivals = await page.evaluateHandle(() => {
      const transitions = [];
      document.addEventListener("transitionrun", (event) => {
        if (event.target.matches('[data-testid="dock"][data-position="bottom"]'))
          transitions.push(event.propertyName);
      });
      return transitions;
    });
    await right.getByTestId("dock-add").click();
    await page.getByTestId("dock-move").click();
    // The start page opens the conversation's Files tool, keyed by its page.
    const files = '[data-tab-id^=":app:session-tool/workspace/"]';
    const tab = bottom.locator(files);
    const box = await tab.boundingBox();
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x + 10, box.y - 120, { steps: 5 });
    const target = page.getByTestId("dock-landing");
    await expect(target).toBeVisible();
    expect(await arrivals.jsonValue()).toEqual([]);
    const drop = await target.boundingBox();
    await page.mouse.move(drop.x + drop.width / 2, drop.y + drop.height / 2);
    await page.mouse.up();
    await expect(right.locator(files)).toHaveAttribute("aria-selected", "true");
  });
}
