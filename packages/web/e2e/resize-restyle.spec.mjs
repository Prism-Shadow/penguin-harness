/**
 * Dragging an edge restyles the frame it sizes, never what the frame holds.
 *
 * The sidebar's handle writes `--sidebar-width` on the sidebar and on what stands beside it (the
 * card and the page) on every move, and the dock's writes
 * `--dock-size` on the dock. Both are inherited, so without a stop on the way down every message,
 * row and line of code on screen has its style worked out again for each pixel: with a long
 * conversation open that alone took longer than a frame. The press and the release must not either
 * (an inherited `cursor` or `user-select` on the shell does the same).
 *
 * What the frame itself holds inherits the sidebar's width, and is restyled for it once, when the
 * edge is let go.
 *
 * Counted, not timed: the browser reports how many elements each style pass visited.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = `resize${process.pid}`;
const P = "password123";
const HELD = 3000;

/** A Session needs a model to be created with. */
async function configureProjectModel(request, projectId) {
  const put = await request.put(`${BASE}/api/projects/${projectId}/models`, {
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
}

/** Puts a page's worth of elements in `selector`, as a long conversation or a big diff would. */
const fill = (page, selector) =>
  page
    .locator(selector)
    .first()
    .evaluate((host, count) => {
      const block = document.createElement("div");
      for (let i = 0; i < count; i += 1) block.append(document.createElement("span"));
      host.append(block);
    }, HELD);

/** How many elements each style pass visited while `handle` was dragged by `dx` px and back. */
async function restyledByDragging(page, handle, dx) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.waitForTimeout(400);
  await page
    .context()
    .browser()
    .startTracing(page, { categories: ["devtools.timeline"] });
  await page.mouse.down();
  await page.mouse.move(x + dx, y, { steps: 20 });
  await page.mouse.move(x + dx / 2, y, { steps: 10 });
  await page.mouse.up();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done))));
  const trace = JSON.parse((await page.context().browser().stopTracing()).toString());
  const passes = trace.traceEvents
    .filter((event) => event.name === "UpdateLayoutTree")
    .map((event) => event.args?.elementCount ?? event.args?.beginData?.elementCount ?? 0);
  expect(passes.length, "the drag was traced").toBeGreaterThan(5);
  return passes;
}

test("dragging the sidebar's edge leaves the page's elements alone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await provisionAndLogin(page.request, U, P);
  await page.goto(`${BASE}/agents`);
  await fill(page, '[data-slot="page-frame-content"] > *');
  const sidebar = page.locator('[data-slot="sidebar-container"]');
  const before = (await sidebar.boundingBox()).width;
  const passes = await restyledByDragging(
    page,
    page.locator('[data-slot="sidebar-resize-handle"]'),
    80,
  );
  expect((await sidebar.boundingBox()).width).toBeCloseTo(before + 40, 0);
  expect(Math.max(...passes)).toBeLessThan(HELD / 3);
});

test("the frame around the page is restyled once a drag of the sidebar, at its end", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await provisionAndLogin(page.request, U, P);
  await page.goto(`${BASE}/agents`);
  // Beside the page, in the frame that does not stop the width on its way down.
  await fill(page, "main");
  const handle = page.locator('[data-slot="sidebar-resize-handle"]');
  const passes = await restyledByDragging(page, handle, 80);
  expect(passes.filter((count) => count > HELD / 3).length).toBeLessThan(3);
});

test("dragging the sidebar's edge leaves the sidebar's rows alone", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await provisionAndLogin(page.request, U, P);
  await page.goto(`${BASE}/agents`);
  await fill(page, '[data-sidebar-layout="expanded"] [data-slot="sidebar-content"] [data-list]');
  const sidebar = page.locator('[data-slot="sidebar-container"]');
  const before = (await sidebar.boundingBox()).width;
  const passes = await restyledByDragging(
    page,
    page.locator('[data-slot="sidebar-resize-handle"]'),
    80,
  );
  expect((await sidebar.boundingBox()).width).toBeCloseTo(before + 40, 0);
  expect(Math.max(...passes)).toBeLessThan(HELD / 3);
});

test("dragging the dock's edge leaves the panel's elements alone", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await provisionAndLogin(page.request, U, P);
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  await configureProjectModel(page.request, projects[0].projectId);
  const created = await page.request.post(
    `${BASE}/api/projects/${projects[0].projectId}/agents/default_agent/sessions`,
    { data: {} },
  );
  expect(created.ok(), "create session").toBeTruthy();
  await page.goto(`${BASE}/chat/${(await created.json()).session.sessionId}`);
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-memory").click();
  const dock = page.locator('[data-testid="dock"][data-position="right"][data-open="true"]');
  await expect(dock).toBeVisible();
  await page.waitForTimeout(800);
  await fill(page, '[data-testid="dock"][data-position="right"] [data-dock-content]');
  const before = (await dock.boundingBox()).width;
  const passes = await restyledByDragging(page, dock.getByTestId("dock-resizer"), -60);
  expect((await dock.boundingBox()).width).toBeCloseTo(before + 30, 0);
  expect(Math.max(...passes)).toBeLessThan(HELD / 3);
});
