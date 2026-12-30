import { pathToFileURL } from "node:url";
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
const BASE = process.env.BASE_URL;

test("a visitor opens only the published deck", async ({ page, request, browser }, testInfo) => {
  await provisionAndLogin(page.request, "bentopublishuser", "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get(BASE + "/api/projects")).json();
  const project = projects[0].projectId;
  const agent = BASE + "/api/projects/" + project + "/agents/default_agent";
  const installed = await page.request.post(agent + "/plugins", {
    data: { names: ["use-bento-slides"] },
  });
  expect(installed.ok(), await installed.text()).toBeTruthy();
  await page.goto(BASE + "/app/" + project + "/default_agent/slides/main");
  const app = page.frameLocator("iframe[src*='/workbenches/slides/ui/']:visible");
  const editor = app.frameLocator("#editor");
  const filePicker = app.locator("#file");
  const sample = await filePicker.evaluate(async () => (await fetch("./sample.bento.json")).json());
  sample.title = "Agenda";
  sample.meta = { event: "Spring General Meeting", keywords: "PRIVATE_KEYWORDS" };
  sample.slides[0].notes = "SPEAKER_ONLY";
  const openAgenda = async (name, text) => {
    sample.slides[0].elements.find((el) => el.type === "text").html = text;
    await filePicker.setInputFiles({
      name,
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(sample)),
    });
    await expect(editor.locator(".ed-title")).toHaveValue("Agenda");
  };
  sample.slides[0].name = "NOT_SELECTED";
  await openAgenda("other-private.bento.json", "{{event}}");
  await expect(editor.getByText(sample.meta.event, { exact: true }).first()).toBeVisible();
  await app.locator("#file-button").click();
  const downloads = [];
  page.on("download", (file) => downloads.push(file));
  await app.locator("#publish").click();
  await expect(app.locator("#notice")).toContainText("Replace the fields with plain text");
  await expect(editor.getByText(sample.meta.event, { exact: true }).first()).toBeVisible();
  expect(downloads).toHaveLength(0);
  await app.locator("#show-decks").click();
  await expect(app.locator("#start-blank")).toBeVisible();
  sample.slides.push({ ...structuredClone(sample.slides[0]), id: "hidden-draft", hidden: true });
  delete sample.slides[0].name;
  await openAgenda("private-source.bento.json", "PUBLIC_AGENDA");
  const listing = await (await page.request.get(agent + "/workbenches/slides/api/decks")).json();
  expect(listing.decks.map((deck) => deck.title)).toEqual(["Agenda", "Agenda"]);
  const hidden = await editor
    .locator("body")
    .evaluate(() => window.bento.read().slides.at(-1).hidden);
  expect(hidden).toBe(true);
  const clicked = page.waitForResponse((r) => r.url().endsWith("/publish"));
  await app.locator("#file-button").click();
  await app.locator("#publish").click();
  const response = await clicked;
  expect(response.ok(), await response.text()).toBeTruthy();
  const root = (await response.json()).url;
  await expect(app.locator("#site-link")).toHaveAttribute("href", root);
  await expect(app.locator("#site-scope")).toBeVisible();
  expect(downloads).toHaveLength(0);
  const site = new URL(root);
  expect(site.port).toBe(new URL(BASE).port);
  expect(site.hostname).toMatch(/^agenda[-a-z0-9]*\.app\.localhost$/);
  const popup = page.waitForEvent("popup");
  await app.locator("#site-link").click();
  const preview = await popup;
  await expect(preview.frameLocator("#editor").locator(".ed-title")).toHaveValue("Agenda");
  await preview.close();
  const endpoint = response.url();
  const source = endpoint.slice(0, -"/publish".length);
  const original = await (await page.request.get(source)).json();
  expect((await request.post(endpoint, { data: { base: original.rev } })).ok()).toBe(false);
  expect((await page.request.post(endpoint, { data: { base: "stale" } })).status()).toBe(409);
  await app.locator("#site-dialog button[type=submit]").click();
  // The Agent can publish directly with the saved revision, without driving the editor.
  const direct = await page.request.post(endpoint, { data: { base: original.rev } });
  expect(direct.ok(), await direct.text()).toBeTruthy();
  const second = (await direct.json()).url;
  expect(new URL(second).origin).not.toBe(site.origin);
  const context = await browser.newContext({ locale: "en-US" });
  const missing = [];
  try {
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (
        [site.origin, new URL(second).origin].includes(url.origin) &&
        !url.pathname.startsWith("/api/")
      )
        return route.continue();
      missing.push(url.pathname);
      return route.abort();
    });
    const open = async (url = root) => {
      const tab = await context.newPage();
      await tab.goto(url);
      const title = tab.frameLocator("#editor").locator(".ed-title");
      await expect(title).toHaveValue("Agenda");
      return { tab, title };
    };
    const first = await open();
    const deck = await first.tab.evaluate(async () =>
      (await fetch(document.documentElement.dataset.deck)).json(),
    );
    expect(deck.slides).toHaveLength(4);
    expect(deck.slides.every((slide) => !("notes" in slide))).toBe(true);
    expect(JSON.stringify(deck)).toContain("PUBLIC_AGENDA");
    for (const marker of [
      "hidden-draft",
      "NOT_SELECTED",
      "Spring General Meeting",
      "PRIVATE_KEYWORDS",
      "SPEAKER_ONLY",
      "private-source",
      "other-private",
      agent,
    ])
      expect(JSON.stringify(deck)).not.toContain(marker);
    const other = await open();
    await expect(first.tab.locator("script")).toHaveCount(1);
    await expect(first.tab.locator("#publish")).toHaveCount(0);
    await first.tab.locator("#present").click();
    await expect(first.tab.locator("#player")).toBeVisible();
    await first.tab.locator("#player-close").click();
    const save = async ({ tab, title }, name) => {
      await title.fill(name);
      await tab.locator("#file-button").click();
      await tab.locator("#save").click();
    };
    await save(first, "Saved draft");
    await expect(first.tab.locator("#notice")).toBeVisible();
    await save(other, "Unsaved edits");
    await expect(other.tab.locator("#notice")).toContainText("another tab");
    await first.tab.reload();
    await expect(first.title).toHaveValue("Saved draft");
    await other.tab.locator("#file-button").click();
    const keeping = other.tab.waitForEvent("download");
    await other.tab.locator("#export").click();
    await (await keeping).saveAs(testInfo.outputPath("mine.html"));
    await open(second);
    expect(missing).toEqual([]);
    expect(await (await page.request.get(source)).json()).toEqual(original);
  } finally {
    await context.close();
  }

  // A new browser profile has neither the published site nor the visitor's IndexedDB.
  const offline = await browser.newPage({ offline: true });
  try {
    await offline.goto(pathToFileURL(testInfo.outputPath("mine.html")).href);
    const title = offline.locator(".ed-title");
    await expect(title).toHaveValue("Unsaved edits");
    await title.fill("Edited offline");
    await title.press("Enter");
    const edited = await offline.evaluate(() => window.bento.read().title);
    expect(edited).toBe("Edited offline");
  } finally {
    await offline.close();
  }
});
