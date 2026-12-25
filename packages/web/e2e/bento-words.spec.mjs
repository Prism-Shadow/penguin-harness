// What somebody writes in a deck is in its file soon, also from a text box that is still open, and
// two windows on one deck never lose words without a trace in its history.
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
const BASE = process.env.BASE_URL;

const text = (id, html, y) => ({ id, type: "text", x: 96, y, w: 900, h: 90, fontSize: 40, html });
const deck = {
  format: "bento/slides",
  version: 1,
  title: "Tides",
  size: { width: 1280, height: 720 },
  slides: [{ id: "a", elements: [text("title", "Low water", 160), text("sub", "Harbour", 400)] }],
};

async function setUp(page, user) {
  await provisionAndLogin(page.request, user, "password123");
  const { projects } = await (await page.request.get(BASE + "/api/projects")).json();
  const agent = BASE + "/api/projects/" + projects[0].projectId + "/agents/default_agent";
  const installed = await page.request.post(agent + "/plugins", {
    data: { names: ["use-bento-slides"] },
  });
  expect(installed.ok(), await installed.text()).toBeTruthy();
  const api = agent + "/workbenches/slides/api/decks";
  const made = await page.request.post(api, { data: { id: "tides", text: JSON.stringify(deck) } });
  expect(made.ok(), await made.text()).toBeTruthy();
  const words = (doc) => JSON.parse(doc).slides[0].elements.map(({ html }) => html);
  const read = async (path) => (await (await page.request.get(api + "/tides" + path)).json()).text;
  return {
    address: BASE + "/app/" + projects[0].projectId + "/default_agent/slides/main",
    inFile: async () => words(await read("")),
    inHistory: async () => {
      const { versions } = await (await page.request.get(api + "/tides/history")).json();
      return Promise.all(versions.map(async ({ name }) => words(await read("/history/" + name))));
    },
  };
}

async function openDeck(page, address) {
  await page.goto(address);
  const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
  await app.locator("[data-open-deck]").click();
  const slide = app.frameLocator("#editor").locator(".ed-canvas-wrap");
  await expect(slide.getByText("Harbour", { exact: true })).toBeVisible({ timeout: 40_000 });
  return {
    page,
    slide,
    /** Puts `now` where `was` stands and leaves the box open. */
    async write(was, now) {
      await slide.getByText(was, { exact: true }).dblclick();
      await expect(slide.locator(".bento-editing")).toBeVisible();
      await page.keyboard.press("ControlOrMeta+A");
      await page.keyboard.type(now);
    },
    leave: () => page.keyboard.press("Escape"),
  };
}

test("two windows on one deck: both hear of a save, and words written over are in the history", async ({
  page,
  context,
}) => {
  test.setTimeout(150_000);
  const { address, inFile, inHistory } = await setUp(page, "bentowindowsuser");
  const one = await openDeck(page, address);
  const two = await openDeck(await context.newPage(), address);

  await one.write("Low water", "High water");
  await one.leave();
  await expect(two.slide.getByText("High water", { exact: true })).toBeVisible();
  await two.write("Harbour", "Pier");
  await two.leave();
  await expect(one.slide.getByText("Pier", { exact: true })).toBeVisible();
  expect(await inFile()).toEqual(["High water", "Pier"]);
  expect(await inHistory()).toEqual([]);

  // The same words in both, before either has heard of the other.
  await one.write("High water", "Spring tide");
  await two.write("High water", "Neap tide");
  await one.leave();
  await two.leave();
  const both = ["Neap tide", "Spring tide"];
  const heads = async () => {
    const [now] = await inFile();
    return [now, ...(await inHistory()).map(([head]) => head)];
  };
  await expect
    .poll(async () => (await heads()).filter((x) => both.includes(x)).sort())
    .toEqual(both);
  const [kept] = await inFile();
  for (const { slide } of [one, two])
    await expect(slide.getByText(kept, { exact: true })).toBeVisible();
});

test("words in a box that is still open outlive a reload and a visit to another page", async ({
  page,
}) => {
  const { address, inFile } = await setUp(page, "bentoreloaduser");
  let window = await openDeck(page, address);
  await window.write("Low water", "High water");
  await expect.poll(inFile).toEqual(["High water", "Harbour"]);
  // The box was not left for it, and the next words go into it.
  await expect(window.slide.locator(".bento-editing")).toBeVisible();
  await page.keyboard.type(" at noon");
  await expect.poll(inFile).toEqual(["High water at noon", "Harbour"]);
  await page.reload();
  window = await openDeck(page, address);
  await window.write("High water at noon", "Slack water");
  await expect.poll(inFile).toEqual(["Slack water", "Harbour"]);
  await page.goto(BASE + "/apps");
  window = await openDeck(page, address);
  await expect(window.slide.getByText("Slack water", { exact: true })).toBeVisible();
});

test("what was written without a network is saved once it is back", async ({ page, context }) => {
  const { address, inFile } = await setUp(page, "bentoofflineuser");
  const window = await openDeck(page, address);
  await context.setOffline(true);
  await window.write("Low water", "High water");
  await window.leave();
  const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
  await expect(app.getByText(/未保存|Not saved/).first()).toBeVisible();
  await context.setOffline(false);
  await expect.poll(inFile, { timeout: 20_000 }).toEqual(["High water", "Harbour"]);
  await expect(app.getByText(/^(已保存|Saved)$/)).toBeVisible();
});
