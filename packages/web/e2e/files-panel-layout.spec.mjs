/**
 * The Files panel's two panes, the tree and the open file, while a person drags one of its edges.
 *
 * - The divider between the panes stays under the pointer through the whole drag, stops where the
 *   file has its least room, and the width it is let go at is kept. Dragged shut, the tree is
 *   hidden and its toggle says so.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = `fileslayout${process.pid}`;
const P = "password123";
const README = `# Guide\n\n${["Install", "Configure", "Run", "Extend"]
  .map((name) => `## ${name}\n\n${"A paragraph of the guide. ".repeat(40)}\n`)
  .join("\n")}`;

/** Opens a new conversation whose Workspace holds `guide.md`, with that file in the Files panel. */
async function openGuide(page) {
  await page.setViewportSize({ width: 1600, height: 900 });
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
  const up = await page.request.put(
    `${BASE}/api/sessions/${sessionId}/files/content?path=guide.md`,
    { data: { dataBase64: Buffer.from(README).toString("base64") } },
  );
  expect(up.ok(), "upload guide.md").toBeTruthy();
  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByPlaceholder(/输入消息/).waitFor();
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-workspace").click();
  await expect(panel(page)).toHaveAttribute("data-open", "true");
  await settled(panel(page));
  await panel(page).getByText("guide.md").first().click();
  await expect(panel(page).locator('[data-slot="document-reader-body"]')).toBeVisible();
}

const panel = (page) => page.locator('[data-testid="dock"][data-position="right"]');
const divider = (page) => panel(page).getByRole("separator", { name: "调整文件树宽度" });
const tree = (page) => panel(page).locator("#files-tree");
const file = (page) => panel(page).locator("#files-preview");
const widthOf = async (locator) => (await locator.boundingBox()).width;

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

/** Presses `handle` at its middle, and returns how to move and let go. */
async function press(page, handle) {
  const box = await handle.boundingBox();
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  return {
    by: async (dx, steps = 8) => {
      await page.mouse.move(x + dx, y, { steps });
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r))));
    },
    release: () => page.mouse.up(),
  };
}

test("the divider follows the pointer through a whole drag, and its width is kept", async ({
  page,
}) => {
  await openGuide(page);
  const before = await widthOf(tree(page));
  const room = before + (await widthOf(file(page)));
  let drag = await press(page, divider(page));
  for (const dx of [12, 24, 36, 48, 60, 30, -20, 40]) {
    await drag.by(dx, 2);
    expect(await widthOf(tree(page)), `the tree with the pointer at ${dx}`).toBeCloseTo(
      before + dx,
      0,
    );
  }
  // The file keeps 240 px, however far the pointer goes, and the divider meets the pointer again.
  await drag.by(900, 4);
  expect(await widthOf(file(page))).toBeCloseTo(240, 0);
  await drag.by(40);
  await drag.release();
  expect(await widthOf(tree(page))).toBeCloseTo(before + 40, 0);
  await divider(page).focus();
  await page.keyboard.press("ArrowRight");
  const kept = await widthOf(tree(page));
  expect(kept).toBeGreaterThan(before + 40);
  expect(kept).toBeLessThan(room - 240);
  await page.reload();
  await expect(divider(page)).toBeVisible();
  await settled(panel(page));
  expect(Math.abs((await widthOf(tree(page))) - kept)).toBeLessThanOrEqual(1);

  const toggle = panel(page).getByRole("button", { name: "文件树", exact: true });
  drag = await press(page, divider(page));
  await drag.by(-kept + 10);
  await drag.release();
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await expect(divider(page)).toBeHidden();
  await toggle.click();
  await expect(divider(page)).toBeVisible();
  await settled(tree(page));
  expect(Math.abs((await widthOf(tree(page))) - kept)).toBeLessThanOrEqual(1);
});
