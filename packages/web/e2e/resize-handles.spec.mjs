/**
 * The two edges a person drags in the shell, the sidebar's and the side panel's: each is taken from
 * both sides of its line, stays under the pointer, also over a web page in the panel, and is let go.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const PAGE = "<!doctype html><title>Page</title><h1>A page</h1>";

test("the sidebar's and the panel's edge follow the pointer from both sides of their line", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 900 });
  await provisionAndLogin(page.request, `handles${process.pid}`, "password123");
  // The notice of the first password spans the page over both edges.
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  const of = { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 };
  await page.request.put(`${project}/models`, { data: { defaultModel: model, models: [of] } });
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: model,
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const { sessionId } = (await made.json()).session;
  const put = await page.request.put(
    `${BASE}/api/sessions/${sessionId}/files/content?path=page.html`,
    { data: { dataBase64: Buffer.from(PAGE).toString("base64") } },
  );
  expect(put.ok(), await put.text()).toBeTruthy();
  await page.goto(`${BASE}/chat/${sessionId}`);
  const panel = page.locator('[data-testid="dock"][data-position="right"]');
  await page.getByTestId("dock-toggle-right").click();
  await panel.getByTestId("dock-pick-workspace").click();
  await panel.getByText("page.html").first().click();
  await expect(panel.locator("iframe")).toBeVisible();
  await page.waitForTimeout(600);

  const edges = [
    [page.locator('[data-slot="sidebar-container"]'), "[data-slot=sidebar-resize-handle]", 1],
    [panel, '[data-position="right"] [data-testid=dock-resizer]', -1],
  ];
  for (const [box, handle, grows] of edges) {
    const width = async () => (await box.boundingBox()).width;
    for (const off of [-2, 2]) {
      const at = await page.locator(handle).boundingBox();
      const [x, y] = [at.x + at.width / 2 + off, at.y + at.height / 2];
      const before = await width();
      await page.mouse.move(x, y);
      await page.mouse.down();
      // At a hand's pace: the frame of a page needs a moment before it would take the pointer.
      for (let dx = 20; dx <= 80; dx += 20) {
        await page.mouse.move(x - grows * dx, y);
        await page.waitForTimeout(60);
        expect(await width(), `${handle}, taken at ${off}, ${dx} px in`).toBeCloseTo(
          before - dx,
          0,
        );
      }
      await page.mouse.move(x, y, { steps: 4 });
      await page.mouse.up();
      await expect(page.locator("[data-resizing]")).toHaveCount(0);
      expect(await width()).toBeCloseTo(before, 0);
      // Let go, it stays.
      await page.mouse.move(x + 50, y, { steps: 4 });
      expect(await width()).toBeCloseTo(before, 0);
    }
  }
});
