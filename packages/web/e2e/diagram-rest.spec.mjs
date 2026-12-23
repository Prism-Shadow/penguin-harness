/**
 * A diagram a little too wide for its column comes to rest.
 *
 * Its drawing never gets smaller than its labels can be read at (`--mermaid-floor`). In a column
 * where that fits only without the well's padding, the padding gives way. Once, the decision looked
 * at the width the padding itself had just changed: the page then laid itself out 360 times a
 * second, for as long as the diagram was on screen.
 *
 * The diagram is one in a reply, in a conversation.
 *
 * - Given the smallest, the normal and the largest text size, in every column from narrower than
 *   the drawing to wider than the drawing with its padding, the page does no layout at rest, and
 *   the drawing scrolls sideways only where it is wider than the column.
 */
import { expect, test } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const REST_MS = 200;

// No trace: it takes pictures of the page, which is work the page is to be free of here.
test.use({ viewport: { width: 1180, height: 760 }, trace: "off" });

/** A conversation whose one reply holds a diagram; its reader has this text size. */
async function conversation(page, size) {
  await provisionAndLogin(page.request, `diagram_${size}`, "password123");
  await setAccountPrefs(page.request, { textSize: size });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const model = { ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 };
  const put = await page.request.put(`${project}/models`, {
    data: { defaultModel: MODEL, models: [model] },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;
  // The mock's sixth reply of this kind holds the diagram.
  const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
    data: { input: [{ type: "text", text: "still at rest test 6" }] },
  });
  expect(sent.ok(), "send the question").toBeTruthy();
  return id;
}

for (const size of ["xs", "m", "xl"]) {
  test(`a diagram rests in a column of any width at text size ${size}`, async ({ page }) => {
    const id = await conversation(page, size);
    await page.goto(`${BASE}/chat/${id}`);
    const well = page.locator('[data-slot="mermaid-scroller"]');
    // Drawn once the reply is whole, by a part of the app that is loaded for it.
    await expect(well.locator("svg")).toBeVisible({ timeout: 60_000 });
    await page.evaluate(() => document.fonts.ready);

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Performance.enable");
    const layouts = async () => {
      const { metrics } = await cdp.send("Performance.getMetrics");
      return metrics.find((m) => m.name === "LayoutCount").value;
    };
    const { floor, padding } = await well.evaluate((el) => {
      const { paddingLeft, paddingRight } = getComputedStyle(el);
      return {
        floor: parseFloat(getComputedStyle(el).getPropertyValue("--mermaid-floor")),
        padding: parseFloat(paddingLeft) + parseFloat(paddingRight),
      };
    });

    const restless = [];
    const cut = [];
    for (let width = floor - 4; width <= floor + padding + 6; width += 2) {
      const box = await well.evaluate(async (el, width) => {
        const figure = el.closest('[data-slot="mermaid"]');
        figure.style.width = `${width}px`;
        // As wide as asked, borders or not.
        figure.style.width = `${width + width - el.clientWidth}px`;
        for (let n = 0; n < 4; n += 1) await new Promise(requestAnimationFrame);
        return { inner: el.clientWidth, scrolls: el.scrollWidth > el.clientWidth };
      }, width);
      const before = await layouts();
      await page.waitForTimeout(REST_MS);
      const count = (await layouts()) - before;
      // One or two may still be the page's own; a diagram that does not settle takes six a frame.
      if (count > 5) restless.push(`${width} px: ${count} layouts in ${REST_MS} ms`);
      if (box.scrolls !== box.inner < floor) cut.push(`${width} px, the drawing ${floor} px`);
    }
    expect(restless).toEqual([]);
    expect(cut).toEqual([]);
  });
}
