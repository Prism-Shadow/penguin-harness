/**
 * The two edges a person drags in the shell, the sidebar's and the side panel's: a drag ends
 * however the pointer goes, and the width shown, the width kept and the width the handle reports
 * are one number.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = `handles${process.pid}`;
const P = "password123";

/** Opens a new conversation. */
async function openChat(page, { width = 1600 } = {}) {
  await page.setViewportSize({ width, height: 900 });
  await provisionAndLogin(page.request, U, P);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const { projectId } = projects[0];
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const created = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
    { data: {} },
  );
  expect(created.ok(), "create session").toBeTruthy();
  const { sessionId } = (await created.json()).session;
  await page.goto(`${BASE}/chat/${sessionId}`);
  await composer(page).waitFor();
}

const composer = (page) => page.getByPlaceholder(/输入消息/);
const panel = (page) => page.locator('[data-testid="dock"][data-position="right"]');
const panelEdge = (page) => panel(page).getByTestId("dock-resizer");
const sidebar = (page) => page.locator('[data-slot="sidebar-container"]');
const sidebarEdge = (page) => page.locator('[data-slot="sidebar-resize-handle"]');
const widthOf = async (locator) => (await locator.boundingBox()).width;
const reported = async (handle) => Number(await handle.getAttribute("aria-valuenow"));

/** Opens the side panel on `kind` and waits until it stands still. */
async function openPanel(page, kind) {
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId(`dock-pick-${kind}`).click();
  await expect(panel(page)).toHaveAttribute("data-open", "true");
  await settled(panel(page));
}

/** Waits until `locator` has kept its width for a few frames. */
async function settled(locator) {
  await expect
    .poll(() =>
      locator.evaluate(async (el) => {
        const before = el.getBoundingClientRect().width;
        for (let i = 0; i < 6; i += 1) await new Promise(requestAnimationFrame);
        return Math.abs(el.getBoundingClientRect().width - before);
      }),
    )
    .toBeLessThan(0.1);
}

/** Presses `handle`, `off` px from its middle, and returns how to move and let go. */
async function press(page, handle, off = 0) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2 + off;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return {
    by: (dx, steps = 8) => page.mouse.move(x + dx, y, { steps }),
    release: () => page.mouse.up(),
  };
}

const frame = (page) => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));

for (const edge of ["sidebar", "panel"]) {
  const box = (page) => (edge === "sidebar" ? sidebar(page) : panel(page));
  const handle = (page) => (edge === "sidebar" ? sidebarEdge(page) : panelEdge(page));
  /** The px a drag of `dx` adds. */
  const grown = (dx) => (edge === "sidebar" ? dx : -dx);
  const open = async (page, options) => {
    await openChat(page, options);
    if (edge === "panel") await openPanel(page, "memory");
    await settled(box(page));
  };
  const resizing = (page) => page.locator("[data-resizing]");

  test.describe(`the ${edge}'s edge`, () => {
    test("stays under the pointer where it was taken", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      for (const off of [-2, 2]) {
        const drag = await press(page, handle(page), off);
        await drag.by(-1, 1);
        await frame(page);
        expect(await widthOf(box(page))).toBeCloseTo(before + grown(-1), 0);
        await drag.by(-40);
        await frame(page);
        expect(await widthOf(box(page))).toBeCloseTo(before + grown(-40), 0);
        await drag.by(0);
        await drag.release();
        expect(await widthOf(box(page))).toBeCloseTo(before, 0);
      }
    });

    test("is let go when the pointer is lost without a release", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      const drag = await press(page, handle(page));
      await drag.by(-40);
      // The browser says so with the next pointer event.
      await handle(page).evaluate((el) => el.releasePointerCapture(1));
      await drag.by(-44, 2);
      await expect(resizing(page)).toHaveCount(0);
      await drag.by(-36, 2);
      await frame(page);
      expect(await widthOf(box(page))).toBeCloseTo(before + grown(-40), 0);
      await page.mouse.up();
      expect(await reported(handle(page))).toBeCloseTo(before + grown(-40), 0);
    });

    test("goes back where it was on Escape, and the drag is over", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      await composer(page).focus();
      const drag = await press(page, handle(page));
      await drag.by(-60);
      await page.keyboard.press("Escape");
      await expect(resizing(page)).toHaveCount(0);
      await drag.by(-90);
      await drag.release();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(before, 0);
      expect(await reported(handle(page))).toBeCloseTo(before, 0);
      await page.reload();
      await expect(handle(page)).toBeVisible();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(before, 0);
    });

    test("reports its width before it has the focus", async ({ page }) => {
      for (const width of [1600, 1100]) {
        await open(page, { width });
        await expect
          .poll(async () => (await reported(handle(page))) - (await widthOf(box(page))))
          .toBeCloseTo(0, 0);
      }
    });

    test("moves from the width a double click went back to", async ({ page }) => {
      await open(page);
      const home = await widthOf(box(page));
      const drag = await press(page, handle(page));
      await drag.by(-60);
      await drag.release();
      expect(await widthOf(box(page))).toBeCloseTo(home + grown(-60), 0);
      await handle(page).dblclick();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(home, 0);
      expect(await reported(handle(page))).toBeCloseTo(home, 0);
      await handle(page).focus();
      await page.keyboard.press("ArrowRight");
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(home + grown(16), 0);
    });

    test("ends its drag as it goes, and keeps the width", async ({ page }) => {
      await open(page);
      const before = await widthOf(box(page));
      const drag = await press(page, handle(page));
      await drag.by(-60);
      if (edge === "panel") {
        await panel(page).getByTestId("dock-close").evaluate((el) => el.click());
        await expect(panel(page)).not.toHaveAttribute("data-open", "true");
      } else {
        await page.getByRole("button", { name: /收起侧栏/ }).first().evaluate((el) => el.click());
        await expect(sidebarEdge(page)).toHaveCount(0);
      }
      await expect(resizing(page)).toHaveCount(0);
      await drag.release();
      if (edge === "panel") {
        await page.getByTestId("dock-toggle-right").click();
      } else {
        await page.getByRole("button", { name: /展开侧栏/ }).first().click();
      }
      await expect(handle(page)).toBeVisible();
      await settled(box(page));
      expect(await widthOf(box(page))).toBeCloseTo(before + grown(-60), 0);
    });
  });
}
