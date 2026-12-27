import { pathToFileURL } from "node:url";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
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
  const publish = async (name) => {
    await app.locator("#file-button").click();
    const downloading = page.waitForEvent("download");
    await app.locator("#publish").click();
    const download = await downloading;
    expect(download.suggestedFilename()).toMatch(/\.zip$/);
    expect((await request.get(download.url())).status()).toBe(401);
    await download.saveAs(testInfo.outputPath(name));
  };
  await publish("site.zip");
  // A long second title must not turn the ZIP into an extensionless HTML download.
  const revision = "Agenda ".repeat(20).trim();
  await editor.locator(".ed-title").fill(revision);
  await publish("second.zip");
  const file = testInfo.outputPath("site.zip");
  const files = await app.locator("#publish").evaluate(
    async (_, bytes) => {
      const zip = await window.JSZip.loadAsync(bytes, { base64: true });
      const entries = Object.values(zip.files).filter((entry) => !entry.dir);
      return Promise.all(entries.map(async (entry) => [entry.name, await entry.async("text")]));
    },
    (await readFile(file)).toString("base64"),
  );
  const data = files.filter(([name]) => name.endsWith(".json"));
  expect(data.map(([name]) => name)).toEqual(["deck.bento.json"]);
  const deck = JSON.parse(data[0][1]);
  expect(deck.slides).toHaveLength(4);
  expect(deck.slides.every((slide) => !("notes" in slide))).toBe(true);
  expect(deck.slides.map((slide) => slide.id)).not.toContain("hidden-draft");
  expect(JSON.stringify(deck)).toContain("PUBLIC_AGENDA");
  for (const marker of [
    "NOT_SELECTED",
    "Spring General Meeting",
    "PRIVATE_KEYWORDS",
    "SPEAKER_ONLY",
    "private-source",
    "other-private",
    agent,
  ])
    expect(JSON.stringify(files)).not.toContain(marker);

  // A fresh browser can fetch only files in the actual download, under a nested site path.
  const root = "http://127.0.0.1/published/spring/";
  const paths = new Map();
  for (const [name, content] of files) {
    const path = testInfo.outputPath("site", name);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    paths.set(new URL(name, root).href, path);
  }
  const context = await browser.newContext({ locale: "en-US" });
  const missing = [];
  try {
    await context.route("**/*", (route) => {
      const url = new URL(route.request().url());
      url.search = "";
      const path = paths.get(url.href);
      if (path) return route.fulfill({ path });
      missing.push(url.pathname);
      return route.abort();
    });
    const open = async () => {
      const tab = await context.newPage();
      await tab.goto(root + "index.html");
      const title = tab.frameLocator("#editor").locator(".ed-title");
      await expect(title).toHaveValue("Agenda");
      return { tab, title };
    };
    const first = await open();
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
    expect(missing).toEqual([]);
    await expect(editor.locator(".ed-title")).toHaveValue(revision);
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
