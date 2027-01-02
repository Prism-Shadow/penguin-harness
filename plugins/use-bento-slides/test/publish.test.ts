import { mkdirSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import slides from "../workbenches/slides/index.ts";
import { templateDeck } from "../workbenches/slides/ui/templates.js";

const uiDir = path.resolve(import.meta.dirname, "../workbenches/slides/ui");
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function makeInstance() {
  const root = await mkdtemp(path.join(os.tmpdir(), "bento-publish-"));
  roots.push(root);
  const folders = {
    dataDir: path.join(root, "data"),
    cacheDir: path.join(root, "cache"),
    stateDir: path.join(root, "state"),
  };
  const host = {
    dataPaths() {
      for (const dir of Object.values(folders)) mkdirSync(dir, { recursive: true });
      return { ...folders };
    },
    log: () => undefined,
  };
  const { api } = slides.modules.Workbench.create({
    use: { host } as never,
    effect: () => undefined,
  });
  return { root, api };
}

it("builds a static site with ui/deck.json and ui/boot.js without rewriting index.html", async () => {
  const { root, api } = await makeInstance();
  const doc = templateDeck("en", "brief", "The pilot");
  doc.slides[0].elements[0].html = "<b>keep </script> verbatim</b>";
  const created = await api.main.handle({
    method: "POST",
    path: "/decks",
    query: {},
    headers: {},
    body: { id: "pilot", text: JSON.stringify({ ...doc, collab: { room: "secret" } }) },
  });
  expect(created.status).toBe(201);
  const { id, rev } = created.body as { id: string; rev: string };

  const outDir = path.join(root, "site");
  const built = await api.siteBuilder.buildSite({
    outDir,
    uiDir,
    path: `/${id}`,
    query: { rev },
  });
  expect(built).toEqual({ title: "The pilot", entry: "ui/index.html" });

  const publishedDeck = JSON.parse(await readFile(path.join(outDir, "ui", "deck.json"), "utf8"));
  expect(publishedDeck.title).toBe("The pilot");
  expect(publishedDeck.slides[0].elements[0].html).toBe("<b>keep </script> verbatim</b>");
  expect(publishedDeck).not.toHaveProperty("collab");

  expect(await readFile(path.join(outDir, "ui", "boot.js"), "utf8")).toBe(
    'import { openPublished } from "./app.js";\nvoid openPublished("./deck.json");\n',
  );
  expect(await readFile(path.join(outDir, "ui", "index.html"), "utf8")).toBe(
    await readFile(path.join(uiDir, "index.html"), "utf8"),
  );
});

it("rejects missing decks, stale revisions, and empty decks", async () => {
  const { root, api } = await makeInstance();
  const outDir = path.join(root, "site");

  await expect(
    api.siteBuilder.buildSite({ outDir, uiDir, path: "/", query: {} }),
  ).rejects.toThrow("Open a saved presentation first.");

  await expect(
    api.siteBuilder.buildSite({ outDir, uiDir, path: "/missing", query: {} }),
  ).rejects.toThrow("Presentation not found.");

  const created = await api.main.handle({
    method: "POST",
    path: "/decks",
    query: {},
    headers: {},
    body: {
      id: "empty",
      text: JSON.stringify({ format: "bento/slides", version: 1, title: "Empty", slides: [] }),
    },
  });
  const { id, rev } = created.body as { id: string; rev: string };

  await expect(
    api.siteBuilder.buildSite({ outDir, uiDir, path: `/${id}`, query: { rev: "wrong" } }),
  ).rejects.toThrow("The presentation changed. Review the saved version first.");

  await expect(
    api.siteBuilder.buildSite({ outDir, uiDir, path: `/${id}`, query: { rev } }),
  ).rejects.toThrow("This presentation has no slides.");
});
