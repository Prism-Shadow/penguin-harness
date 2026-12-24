/**
 * A formula in running text (packages/kit/src/styles/reader.css).
 * - Given it fits the column, then nothing in it scrolls, in neither direction, whatever hangs out of
 *   its line: a subscript, a root, an accent, a fraction.
 * - Given it is wider than a phone, then it scrolls sideways alone, in the text and on a line of its
 *   own, and the page does not.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const model = { provider: "custom", modelId: "claude-4-8" };

test("a formula that fits does not scroll, and one that does not scrolls sideways", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await provisionAndLogin(page.request, "formulauser", "password123");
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
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  const box = page.locator('[data-slot="composer"] textarea').first();
  await box.fill("formula test");
  await box.press("Enter");
  const formulas = page.locator(".pk-markdown p .katex");
  await expect(formulas).toHaveCount(7);

  for (const size of ["16px", "20px"]) {
    await page.evaluate(async (size) => {
      document.documentElement.style.fontSize = size;
      await document.fonts.ready;
    }, size);
    const all = await formulas.evaluateAll((list) =>
      list.map((e) => ({
        text: e.querySelector("annotation").textContent,
        down: e.scrollHeight - e.clientHeight,
        canGoDown: getComputedStyle(e).overflowY,
        sideways: e.scrollWidth - e.clientWidth,
      })),
    );
    const long = all.pop();
    for (const { text, down, canGoDown, sideways } of all) {
      expect(sideways, `${text} at ${size}, sideways`).toBe(0);
      expect(down === 0 || canGoDown === "hidden", `${text} at ${size}, down`).toBe(true);
    }
    expect(long.sideways, `the long one at ${size}`).toBeGreaterThan(100);
    expect(long.canGoDown).toBe("hidden");

    for (const wide of [formulas.last(), page.locator(".pk-markdown .katex-display")])
      expect(await wide.evaluate((e) => ((e.scrollLeft = 60), e.scrollLeft))).toBe(60);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  }
});
