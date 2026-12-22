/**
 * A conversation read at its end stays at its end while its box changes size.
 *
 * Its text wraps anew at each width, so its height changes by hundreds of pixels. The browser lays
 * the page out to find what the pointer is over, so two moves in one frame can lay out two widths:
 * at the wider one the text is shorter and the offset is pulled to that end, and at the narrower
 * one that end lies above the last lines, as if the reader had scrolled up. The first tests put
 * the two moves in one frame themselves.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";

test.use({ viewport: { width: 1600, height: 900 } });

const composer = (page) => page.getByPlaceholder(/输入消息/);
const transcript = (page) => page.locator('[data-find-region="conversation"]');
const jump = (page) => page.getByRole("button", { name: "回到最新消息", exact: true });

/** How far the transcript is from its end once it has stood still for a few frames. */
const short = (page) =>
  transcript(page).evaluate(async (el) => {
    for (let i = 0; i < 10; i += 1) await new Promise(requestAnimationFrame);
    return el.scrollHeight - el.scrollTop - el.clientHeight;
  });

const atEnd = async (page, after) => expect(await short(page), after).toBeLessThanOrEqual(1);

async function send(page, text, end) {
  const said = page.getByText(end);
  const before = await said.count();
  await composer(page).fill(text);
  await page.keyboard.press("Enter");
  await expect(said).toHaveCount(before + 1, { timeout: 30_000 });
}

/** Opens a conversation of two long replies, with the side panel beside it, at its end. */
async function openChat(page) {
  await provisionAndLogin(page.request, `follow${process.pid}`, P);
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
  await page.goto(`${BASE}/chat/${(await created.json()).session.sessionId}`);
  await composer(page).waitFor();
  for (let i = 0; i < 2; i += 1) await send(page, "follow resize test", "End of the steps.");
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-memory").click();
  await expect(page.locator('[data-testid="dock"][data-position="right"]')).toHaveAttribute(
    "data-open",
    "true",
  );
  await page.waitForTimeout(600);
  await atEnd(page, "before anything moves");
}

/** Each edge, and which way it goes to leave the conversation more room. */
const EDGES = {
  sidebar: { handle: '[data-slot="sidebar-resize-handle"]', wider: -1 },
  panel: { handle: '[data-position="right"] [data-testid="dock-resizer"]', wider: 1 },
};

async function press(page, { handle }) {
  const box = await page.locator(handle).boundingBox();
  const x = box.x + box.width / 2;
  await page.mouse.move(x, 450);
  await page.mouse.down();
  return x;
}

for (const [name, edge] of Object.entries(EDGES)) {
  test(`two moves of the ${name}'s edge in one frame leave the conversation at its end`, async ({
    page,
  }) => {
    await openChat(page);
    const width = () => transcript(page).evaluate((el) => el.clientWidth);
    const before = await width();
    const x = await press(page, edge);
    for (let i = 1; i <= 3; i += 1) {
      await transcript(page).evaluate(
        async (el, { handle, xs }) => {
          const edge = document.querySelector(handle);
          await new Promise(requestAnimationFrame);
          for (const clientX of xs) {
            edge.dispatchEvent(
              new PointerEvent("pointermove", { bubbles: true, pointerId: 1, clientX }),
            );
            // The layout the browser does before the next pointer event.
            el.getBoundingClientRect();
          }
        },
        { handle: edge.handle, xs: [x + edge.wider * 60, x - edge.wider * 40 * i] },
      );
      await atEnd(page, `move ${i}`);
    }
    await page.mouse.up();
    expect(await width(), "the edge moved").toBeLessThan(before - 60);
    await atEnd(page, "after the release");
    await expect(jump(page)).toHaveCount(0);
  });
}

test("the window, the message box and a growing reply leave it at its end too", async ({
  page,
}) => {
  await openChat(page);
  for (const [width, height] of [
    [1200, 900],
    [1500, 700],
    [1100, 950],
    [1600, 900],
  ]) {
    await page.setViewportSize({ width, height });
  }
  await atEnd(page, "after the window");

  for (const lines of [9, 2, 6, 1]) {
    await composer(page).fill(Array.from({ length: lines }, (_, i) => `line ${i}`).join("\n"));
  }
  await atEnd(page, "after the message box");

  // A paragraph every 50 ms for four seconds, and the edge goes to and fro meanwhile.
  await composer(page).fill("scroll bounce test");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Paragraph 3.")).toBeVisible();
  const x = await press(page, EDGES.panel);
  for (const dx of [80, -120, 40, -60, 100, 0]) await page.mouse.move(x + dx, 450, { steps: 6 });
  await page.mouse.up();
  await expect(page.getByText("Paragraph 80.")).toHaveCount(1, { timeout: 30_000 });
  await atEnd(page, "after the reply");
});
