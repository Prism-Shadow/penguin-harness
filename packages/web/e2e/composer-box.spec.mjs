/**
 * The message box in a conversation follows what is in it, and the transcript over it keeps its
 * place. Heights are read on every painted frame, behind the app's own observers.
 *
 * - A picture staged beside a file: the box takes its new height once, however long the picture
 *   is being made ready.
 * - Text put in place of selected text: the transcript stays at its end. (A browser takes the
 *   selection out and lays the page out before it puts the new text in.)
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
/** A picture wide enough to be made smaller off the page before it is shown. */
const picture = (page) =>
  page.evaluate(async () => {
    const canvas = new OffscreenCanvas(2400, 1350);
    const pen = canvas.getContext("2d");
    for (let x = 0; x < 2400; x += 40) {
      pen.fillStyle = `hsl(${x / 7} 60% 60%)`;
      pen.fillRect(x, 0, 40, 1350);
    }
    const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer());
    return Array.from(bytes);
  });

test.use({ viewport: { width: 1080, height: 720 } });

async function conversation(page) {
  await provisionAndLogin(page.request, "boxuser", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;
  const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
    data: { input: [{ type: "text", text: "Some words to read here.\n".repeat(60) }] },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  await expect
    .poll(async () => (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status)
    .toBe("idle");
  await page.goto(`${BASE}/chat/${id}`);
  const text = page.locator('[data-pane] [data-slot="composer"] textarea');
  await expect(text).toBeVisible();
  await expect.poll(() => fromEnd(page)).toBeLessThan(2);
  return text;
}

/** How far the transcript stands off its end (px). */
const fromEnd = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("[data-pane] [data-find-region=conversation]");
    const scroller = [el, ...el.querySelectorAll("*")].find(
      (n) => n.scrollHeight > n.clientHeight + 100 && getComputedStyle(n).overflowY !== "visible",
    );
    return scroller ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : Infinity;
  });

/** The box's height on every painted frame until `stop`, each value once. */
async function heights(page, act) {
  await page.evaluate(() => {
    const box = document.querySelector("[data-pane] .pk-prompt-input-group");
    const seen = (window.__heights = []);
    const tick = () => {
      if (window.__heights !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        if (seen.at(-1) !== box.offsetHeight) seen.push(box.offsetHeight);
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  return page.evaluate(() => {
    const seen = window.__heights;
    window.__heights = null;
    return seen;
  });
}

test("a staged picture changes the box's height once", async ({ page }) => {
  await conversation(page);
  const buffer = Buffer.from(await picture(page));
  const seen = await heights(page, async () => {
    await page.locator("[data-pane] input[type=file]").first().setInputFiles([{ name: "a.png", mimeType: "image/png", buffer }]);
    await expect(page.locator('[data-pane] [data-slot="attachment-media"] img')).toBeVisible();
    await page.waitForTimeout(500);
  });
  expect(seen).toHaveLength(2);
  expect(await fromEnd(page)).toBeLessThan(2);
});

test("text put in place of a selection leaves the transcript at its end", async ({ page }) => {
  const text = await conversation(page);
  const long = "A question long enough that it does not fit the one line of a box this wide, not even nearly so";
  for (const [first, then] of [
    [long, "one\ntwo\nthree\nfour"],
    ["one\ntwo\nthree\nfour\nfive", "one"],
    ["one\ntwo\nthree", "four\nfive\nsix\nseven"],
  ]) {
    await text.fill(first);
    await expect.poll(() => fromEnd(page)).toBeLessThan(2);
    await text.selectText();
    await page.keyboard.insertText(then);
    await expect(text).toHaveValue(then);
    await page.waitForTimeout(400);
    expect(await fromEnd(page), `"${then}" over "${first}"`).toBeLessThan(2);
  }
});
