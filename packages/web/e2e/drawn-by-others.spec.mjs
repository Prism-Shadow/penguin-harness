/**
 * What another library draws, with a style sheet or a file of its own, in the built app: when that
 * piece is missing from the build, no unit test sees it. Formulas have formula-fits.spec.
 * - Given a reply with a block of code, then its words have the colours of their kinds.
 * - Given a reply with a diagram, then its drawing stands there and its boxes hold their words.
 * - Given a terminal, then its lines lie over each other as xterm's sheet says, and the field it
 *   reads the keys with is out of sight.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const model = { provider: "custom", modelId: "claude-4-8" };

/** The mock's reply of one kind (`mock-llm.mjs`, "still at rest test"), opened. */
async function openReply(page, name, kind) {
  await provisionAndLogin(page.request, name, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok()).toBeTruthy();
  const { session } = await (
    await page.request.post(`${project}/agents/default_agent/sessions`, { data: model })
  ).json();
  const sent = await page.request.post(`${BASE}/api/sessions/${session.sessionId}/tasks`, {
    data: { input: [{ type: "text", text: `still at rest test ${kind}` }] },
  });
  expect(sent.ok()).toBeTruthy();
  await page.goto(`${BASE}/chat/${session.sessionId}`);
}

test("a block of code has the colours of its words", async ({ page }) => {
  await openReply(page, "othercode", 3);
  const code = page.locator('.pk-markdown [data-slot="code-block"]').first();
  await expect(code).toBeVisible();
  await expect
    .poll(() =>
      code.evaluate(
        (block) =>
          new Set([...block.querySelectorAll("code span")].map((e) => getComputedStyle(e).color))
            .size,
      ),
    )
    .toBeGreaterThan(2);
});

test("a diagram stands there with its words in its boxes", async ({ page }) => {
  await openReply(page, "otherdiagram", 6);
  const drawing = page.locator('[data-slot="mermaid-scroller"] svg');
  await expect(drawing).toBeVisible({ timeout: 60_000 });
  const boxes = await drawing.evaluate((svg) =>
    [...svg.querySelectorAll(".node")].map((node) => {
      const shape = node.querySelector("rect, polygon, path").getBoundingClientRect();
      const words = node.querySelector(".label").getBoundingClientRect();
      return {
        text: node.textContent.trim(),
        holds: words.width > 0 && words.left >= shape.left - 1 && words.right <= shape.right + 1,
      };
    }),
  );
  expect(boxes).toEqual([
    { text: "Ask 6", holds: true },
    { text: "Read", holds: true },
    { text: "Answer", holds: true },
  ]);
});

test("a terminal is drawn with xterm's sheet", async ({ page }) => {
  await provisionAndLogin(page.request, "otherterminal", "password123");
  await page.goto(`${BASE}/terminal`);
  await expect(page.locator(".xterm-screen")).toBeVisible({ timeout: 20_000 });
  const style = (selector, name) =>
    page
      .locator(selector)
      .first()
      .evaluate((e, name) => getComputedStyle(e)[name], name);
  expect(await style(".xterm", "position")).toBe("relative");
  expect(await style(".xterm-helpers", "position")).toBe("absolute");
  expect(await style(".xterm-helper-textarea", "opacity")).toBe("0");
});
