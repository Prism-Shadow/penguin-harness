import { pathToFileURL } from "node:url";
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
const BASE = process.env.BASE_URL;

test("a visitor opens only the published deck", async ({ page, browser }, testInfo) => {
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
  const dialog = page.getByRole("dialog");
  const publish = async () => {
    await page.getByRole("button", { name: /^More / }).click();
    await page.getByRole("menuitem", { name: "Publish site" }).click();
    await dialog.getByRole("button", { name: "Publish site" }).click();
  };
  await publish();
  await expect(page.getByText(/Replace the fields with plain text/).first()).toBeVisible();
  await page.keyboard.press("Escape");
  await app.locator("#show-decks").click();
  await expect(app.locator("#start-blank")).toBeVisible();
  sample.slides.push({ ...structuredClone(sample.slides[0]), id: "hidden-draft", hidden: true });
  delete sample.slides[0].name;
  await openAgenda("private-source.bento.json", "PUBLIC_AGENDA");
  const decks = agent + "/workbenches/slides/api/decks";
  const originals = async () => {
    const { decks: list } = await (await page.request.get(decks)).json();
    expect(list.map((deck) => deck.title)).toEqual(["Agenda", "Agenda"]);
    return Promise.all(
      list.map(async ({ id }) => (await page.request.get(decks + "/" + id)).json()),
    );
  };
  const before = await originals();
  await publish();
  const link = dialog.getByRole("link");
  await expect(link).toBeVisible();
  const previous = await link.getAttribute("href");
  await page.keyboard.press("Escape");
  await publish();
  await expect(link).toBeVisible();
  const root = await link.getAttribute("href");
  expect(root).not.toBe(previous);
  await dialog.getByRole("button", { name: "Published versions" }).click();
  const old = dialog.getByRole("listitem").filter({ hasText: previous });
  await expect(dialog.getByRole("link", { name: root })).toBeVisible();
  expect((await page.request.get(previous)).status()).toBe(200);
  await old.getByRole("button", { name: "Withdraw" }).click();
  await page.getByRole("button", { name: "Confirm withdrawal" }).click();
  await expect(old).toHaveCount(0);
  await expect(dialog.getByRole("link", { name: root })).toBeVisible();
  expect((await page.request.get(previous)).status()).toBe(404);
  await page.keyboard.press("Escape");
  const context = await browser.newContext({ locale: "en-US" });
  try {
    const open = async () => {
      const tab = await context.newPage();
      await tab.goto(root);
      const title = tab.frameLocator("#editor").locator(".ed-title");
      await expect(title).toHaveValue("Agenda");
      return { tab, title };
    };
    const first = await open();
    expect((await context.request.get(new URL("/api/projects", root).href)).status()).toBe(404);
    const deck = await first.tab.evaluate(async () => (await fetch("./site.json")).json());
    expect(deck.slides).toHaveLength(4);
    expect(deck.slides.every((slide) => !("notes" in slide))).toBe(true);
    expect(JSON.stringify(deck)).toContain("PUBLIC_AGENDA");
    for (const secret of [
      "hidden-draft",
      "NOT_SELECTED",
      "PRIVATE_KEYWORDS",
      "SPEAKER_ONLY",
      "private-source",
    ])
      expect(JSON.stringify(deck)).not.toContain(secret);
    const other = await open();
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
    expect(await originals()).toEqual(before);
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

  // Managing existing links does not require a running editor.
  const disabled = await page.request.put(agent + "/workbenches/slides/enabled", {
    data: { enabled: false },
  });
  expect(disabled.ok()).toBeTruthy();
  await page.goto(BASE + "/app/" + project + "/default_agent/slides/main");
  await expect(page.getByText(/This workbench is turned off/)).toBeVisible();
  await expect(page.locator("iframe[src*='/workbenches/slides/ui/']")).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+Shift+KeyP");
  await page.getByPlaceholder("Type to filter commands…").fill("Published versions");
  await page.getByRole("option", { name: /Published versions/ }).click();
  await expect(dialog.getByRole("link", { name: root })).toBeVisible();
  await expect(dialog.getByRole("link", { name: previous })).toHaveCount(0);
});
