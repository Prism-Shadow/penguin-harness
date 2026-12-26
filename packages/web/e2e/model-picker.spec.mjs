/**
 * The model picker keeps its place: what is typed or chosen in it changes its lines, never its box.
 *
 * - The `/model` dialog and the message box's popup have the same four edges on every painted frame
 *   while a search is typed and emptied, and another provider is chosen; the way to the Models page
 *   stands at the foot of the left side.
 * - The current model is whole in the list as the picker opens, in a low window too.
 * - On a small phone, with large text, nothing in the sheet is wider than the window.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { paintedFrames } from "./painted-frames.mjs";

const BASE = process.env.BASE_URL;
const FIRST = { provider: "custom", modelId: "claude-4-8" };
const LAST = { provider: "lighthouse", modelId: "claude-lab-12" };
/** Groups of the user's own: a vendor's group takes only the models it comes with. */
const PROVIDERS = ["custom", "harbour", "lighthouse"];

test.use({ viewport: { width: 1440, height: 900 } });

/** Signs in with three providers of thirteen models each, and opens a conversation on `model`. */
async function conversation(page, { model = FIRST, ...prefs } = {}) {
  await page.addInitScript(paintedFrames);
  await provisionAndLogin(page.request, "pickeruser", "password123");
  await setAccountPrefs(page.request, { lang: "en", textSize: "m", ...prefs });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const own = { apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 1_000_000 };
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: FIRST,
      models: [
        { ...FIRST, ...own },
        ...PROVIDERS.flatMap((provider) =>
          Array.from({ length: 13 }, (_, i) => ({ provider, modelId: `claude-lab-${i}`, ...own })),
        ),
      ],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...model, approvalMode: "allow-all" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  await page.goto(`${BASE}/chat/${(await made.json()).session.sessionId}`);
  const text = page.locator('[data-pane] [data-slot="composer"] textarea');
  await expect(text).toBeVisible();
  return text;
}

const search = (page) => page.getByRole("combobox", { name: /^Search \d+ models/ });
/** The popup that holds the picker, whichever it is. */
const popup = (page) =>
  page.locator('[data-slot$="-content"]').filter({ has: page.getByRole("listbox") });

/** The four edges of the picker in `slot` on every painted frame, until the function it returns is called. */
async function edges(page, slot) {
  await page.evaluate((slot) => {
    window.__edges = [];
    window.__stop = window.__painted(() => {
      // The slash menu is a list too, but in the page and not in a popup.
      const list = document.querySelector(`[data-slot="${slot}"] [role="listbox"]`);
      const box = list?.closest(`[data-slot="${slot}"]`).getBoundingClientRect();
      const now = box && [box.left, box.top, box.right, box.bottom].map(Math.round).join(" ");
      if (now && window.__edges.at(-1) !== now) window.__edges.push(now);
    });
  }, slot);
  return () => page.evaluate(() => (window.__stop(), window.__edges));
}

/** Types a search, empties it, and goes through the providers. */
async function useIt(page) {
  await page.keyboard.type("lab-7", { delay: 40 });
  await expect(page.getByRole("option")).toHaveCount(3);
  await page.keyboard.press("Escape");
  await expect(search(page)).toHaveValue("");
  for (const provider of [/^harbour/i, /^All/]) {
    await page.getByRole("tab", { name: provider }).click();
    await expect(page.getByRole("tab", { name: provider })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  }
}

/** The way to the Models page is in the popup's last row, which two lines of thinking levels make taller. */
async function managesAtTheFoot(page) {
  const box = await popup(page).boundingBox();
  const button = await page.getByRole("button", { name: "Manage models" }).boundingBox();
  expect(box.y + box.height - (button.y + button.height)).toBeLessThan(24);
  expect(button.x - box.x).toBeLessThan(16);
}

test("the /model dialog has one size from its first frame", async ({ page }) => {
  const text = await conversation(page);
  await text.fill("/model");
  const stop = await edges(page, "dialog-content");
  await text.press("Enter");
  await expect(search(page)).toBeFocused();
  await managesAtTheFoot(page);
  await useIt(page);
  expect(await stop()).toHaveLength(1);
});

test("the message box's picker keeps its size once it is open", async ({ page }) => {
  await conversation(page);
  await page.getByRole("button", { name: /Choose model$/ }).click();
  await expect(search(page)).toBeFocused();
  // It grows out of its button for a moment.
  await popup(page).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  await managesAtTheFoot(page);
  const stop = await edges(page, "popover-content");
  await useIt(page);
  expect(await stop()).toHaveLength(1);
});

test("a low window's picker opens on the current model", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 400 });
  await conversation(page, { model: LAST });
  await page.getByRole("button", { name: /Choose model$/ }).click();
  const current = page.getByRole("option", { selected: true });
  await expect(current).toBeInViewport({ ratio: 1 });
  await expect(current).toHaveAccessibleName(/^claude-lab-12, lighthouse/i);
});

test("a small phone's sheet is no wider than the window", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await conversation(page, { model: LAST, textSize: "xl" });
  await page.getByRole("button", { name: /Choose model$/ }).click();
  await expect(page.getByRole("option", { selected: true })).toBeInViewport({ ratio: 1 });
  await page.getByRole("tab").last().click();
  const past = await popup(page).evaluate((el) =>
    [...el.querySelectorAll("*")]
      .filter((n) => !n.closest('[role="tablist"]') && n.getBoundingClientRect().right > 321)
      .map((n) => n.outerHTML.slice(0, 80)),
  );
  expect(past).toEqual([]);
  expect(await popup(page).evaluate((el) => el.scrollLeft)).toBe(0);
});
