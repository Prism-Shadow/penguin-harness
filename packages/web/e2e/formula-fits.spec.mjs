/**
 * A formula in running text (packages/kit/src/styles/reader.css).
 * - Given it fits the column, then nothing in it scrolls, in neither direction, whatever hangs out of
 *   its line: a subscript, a root, an accent, a fraction.
 * - Given it is wider than a phone, then it scrolls sideways alone, in the text and on a line of its
 *   own, and the page does not.
 * - In a reply, a Markdown file and a plugin's page each formula stands there once: KaTeX's copy for
 *   screen readers takes no room.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const model = { provider: "custom", modelId: "claude-4-8" };

/** A new account's project with the mock model, and a conversation in it. */
async function conversation(page, name) {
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
  return session.sessionId;
}

async function askForFormulas(page, id) {
  await page.goto(`${BASE}/chat/${id}`);
  const box = page.locator('[data-slot="composer"] textarea').first();
  await box.fill("formula test");
  await box.press("Enter");
}

test("a formula that fits does not scroll, and one that does not scrolls sideways", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await askForFormulas(page, await conversation(page, "formulauser"));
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

/** The room each formula's copy for screen readers takes below `scope`, once there are `count`. */
async function copies(scope, count) {
  const copy = scope.locator(".katex-mathml");
  await expect(copy).toHaveCount(count);
  await expect(scope.locator(".katex-html").first()).toBeVisible();
  return copy.evaluateAll((list) => list.map((e) => [e.offsetWidth, e.offsetHeight].join("x")));
}

test("a formula stands there once, wherever Markdown is drawn", async ({ page }) => {
  const id = await conversation(page, "formulaonce");
  const text = "The tide $f(x)$ rises.\n\n$$\nh = \\frac{1}{n}\n$$\n";
  const file = `# Tide\n\n${text}\nIt is $h_{\\text{最高}}$ and $\\frac{1}{$.\n`;
  const sent = await page.request.put(`${BASE}/api/sessions/${id}/files/content?path=tide.md`, {
    data: { dataBase64: Buffer.from(file).toString("base64") },
  });
  expect(sent.ok()).toBeTruthy();
  await askForFormulas(page, id);
  await expect(page.locator(".pk-markdown .katex-display")).toBeVisible();
  expect(await copies(page.locator(".pk-markdown"), 8), "a reply").toEqual(Array(8).fill("1x1"));

  await page.getByTestId("dock-toggle-right").first().click();
  await page.getByTestId("dock-pick-workspace").first().click();
  await page.locator('[data-tree-path="tide.md"]').click();
  const panel = page.locator("[data-dock-panel]");
  expect(await copies(panel, 3), "a Markdown file").toEqual(["1x1", "1x1", "1x1"]);
  // Chinese in a formula is in the text's face, and a formula that can't be read says so.
  const face = (scope) => scope.first().evaluate((e) => getComputedStyle(e).fontFamily);
  expect(await face(panel.locator(".cjk_fallback"))).toBe(await face(panel.locator("h1")));
  await expect(panel.locator(".katex-error")).toHaveCSS("text-decoration-line", "underline");

  // Without a WebSocket every call is a fetch, so the spec can answer for the plugin's README.
  await page.addInitScript(() =>
    Object.defineProperty(window, "WebSocket", { value: undefined, configurable: true }),
  );
  await page.route(/\/api\/.*readme/, (route) =>
    route.fulfill({ json: { name: "computer-use", readme: text } }),
  );
  await page.goto(`${BASE}/plugins?plugin=computer-use`);
  // The kit's own grammar reads it, which has no formulas between single dollars.
  expect(await copies(page.locator("body"), 1), "a plugin's page").toEqual(["1x1"]);
});
