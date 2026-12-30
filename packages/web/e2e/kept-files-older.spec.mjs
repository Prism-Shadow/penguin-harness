/**
 * Files of unsent messages that an older build kept in this browser are there after an update
 * (packages/web/src/lib/attachment-tray/kept-files-older.ts). The older rows are written by that
 * build's own store (fixtures/kept-files-idb.ts), in a real browser; no server is needed.
 *
 * - Given files, a picture, an audio clip and a recalled address, when the new build reads their
 *   messages, then each comes back with its bytes and in its order, and the older database is gone.
 * - Given a row with only a name left, or one of another data root in the same message, it is left
 *   out.
 * - Given files that the new build kept for a message already, they stay behind the older ones, and
 *   none is there twice, also when the take-over was cut short and runs again.
 * - Given no room for the files, then the older database keeps them, and the next start tries again.
 * - Given another window of the older build that is still open, the files are taken over once.
 * - Given a browser with nothing kept, no older database is made.
 */
import { expect, test } from "@playwright/test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

const ORIGIN = "http://kept-files.localhost";
const at = (file) => fileURLToPath(new URL(file, import.meta.url));
const bundle = async (file, globalName) =>
  (
    await build({
      entryPoints: [at(file)],
      bundle: true,
      write: false,
      format: "iife",
      globalName,
    })
  ).outputFiles[0].text;

let older;
let newer;
test.beforeAll(async () => {
  older = await bundle("./fixtures/kept-files-idb.ts", "older");
  newer = await bundle("../src/lib/attachment-tray/kept-files.ts", "newer");
});

/** A start of one of the builds: a fresh page of the same browser. */
async function start(context, ...scripts) {
  const page = await context.newPage();
  await page.route(`${ORIGIN}/**`, (route) =>
    route.fulfill({ contentType: "text/html", body: "<!doctype html><title>kept files</title>" }),
  );
  await page.goto(ORIGIN);
  for (const content of scripts) await page.addScriptTag({ content });
  return page;
}

/** Rows as the older build wrote them; `bytes` becomes the file itself. */
const row = (id, draft, more = {}) => ({
  id,
  draft,
  install: "root-a",
  keptAt: 1000,
  order: 0,
  kind: "file",
  name: `${id}.txt`,
  size: 3,
  type: "text/plain",
  server: null,
  bytes: `the bytes of ${id}`,
  url: null,
  upload: { uploadId: `up-${id}`, at: 1000 },
  ...more,
});
const keepOlder = (page, rows) =>
  page.evaluate(async (all) => {
    const store = globalThis.older.idbKeptStore();
    for (const { bytes, ...rest } of all) {
      const blob = bytes === null ? null : new Blob([bytes], { type: rest.type });
      await store.put({ ...rest, blob });
    }
  }, rows);
/** What the new build has of a message, its files' bytes read back. */
const readNew = (page, draft) =>
  page.evaluate(async (name) => {
    const kept = await globalThis.newer.readKept(name);
    if (!kept) return null;
    const files = [];
    for (const { id, kind, name: file, server, content } of kept.files) {
      const text = typeof content === "string" ? content : await content.text();
      files.push({ id, kind, file, server, text, type: content.type });
    }
    return { install: kept.install, keptAt: kept.keptAt, files };
  }, draft);
const databases = (page) =>
  page.evaluate(async () => (await indexedDB.databases()).map(({ name }) => name).sort());

const TALK = JSON.stringify(["me", "session", "s1"]);
const NEW_CHAT = JSON.stringify(["me", "p", "new"]);

test("every file comes back with its bytes, in its order", async ({ context }) => {
  const before = await start(context, older);
  await keepOlder(before, [
    row("second", TALK, { keptAt: 1000, order: 1 }),
    row("later", TALK, { keptAt: 2000, order: 0, server: "m1" }),
    row("first", TALK, { keptAt: 1000, order: 0, kind: "image", type: "image/png" }),
    row("clip", TALK, { keptAt: 2000, order: 1, clip: true, type: "audio/wav" }),
    row("sound", TALK, { keptAt: 2000, order: 2, kind: "audio", type: "audio/wav" }),
    row("name-only", TALK, { keptAt: 2000, order: 3, bytes: null }),
    row("recalled", NEW_CHAT, { bytes: null, url: "data:text/plain,hello" }),
  ]);
  await before.close();

  const page = await start(context, newer);
  const talk = await readNew(page, TALK);
  expect(talk).toMatchObject({ install: "root-a", keptAt: 2000 });
  expect(talk.files.map(({ id, kind }) => [id, kind])).toEqual([
    ["first", "image"],
    ["second", "file"],
    ["later", "file"],
    ["clip", "audio"],
    ["sound", "audio"],
  ]);
  expect(talk.files[0]).toMatchObject({ text: "the bytes of first", type: "image/png" });
  expect(talk.files[2]).toMatchObject({ file: "later.txt", server: "m1" });
  expect((await readNew(page, NEW_CHAT)).files).toMatchObject([
    { id: "recalled", text: "data:text/plain,hello" },
  ]);
  await expect.poll(() => databases(page)).toEqual(["penguin.draftFiles"]);
});

test("a message has the files of one data root only", async ({ context }) => {
  const before = await start(context, older);
  await keepOlder(before, [
    row("elsewhere", TALK, { install: "root-b" }),
    row("here", TALK, { keptAt: 2000 }),
  ]);
  await before.close();
  const page = await start(context, newer);
  const kept = await readNew(page, TALK);
  expect([kept.install, kept.files.map(({ id }) => id)]).toEqual(["root-a", ["here"]]);
});

test("they join what is kept already, and none twice, however often it runs", async ({
  context,
}) => {
  const first = await start(context, newer);
  await first.evaluate(async (draft) => {
    const file = (id) => ({ id, kind: "file", name: id, server: null, content: new Blob([id]) });
    await globalThis.newer.putKept({
      draft,
      install: "root-a",
      keptAt: 9000,
      files: [file("moved"), file("own")],
    });
  }, TALK);
  await first.close();
  // As after a start that was cut short: one of the two older files is there already.
  const before = await start(context, older);
  await keepOlder(before, [row("left", TALK), row("moved", TALK, { order: 1 })]);
  await before.close();
  for (let round = 0; round < 2; round++) {
    const page = await start(context, newer);
    const kept = await readNew(page, TALK);
    expect(kept.keptAt).toBe(9000);
    expect(kept.files.map(({ id }) => id)).toEqual(["left", "moved", "own"]);
    await page.close();
  }
});

test("without room the older files stay, and the next start takes them", async ({ context }) => {
  const before = await start(context, older);
  await keepOlder(before, [row("first", TALK), row("second", NEW_CHAT)]);
  await before.close();

  const full = await start(context, newer);
  await full.evaluate(() => {
    // The disk is full at the second message.
    const { put } = IDBObjectStore.prototype;
    let puts = 0;
    IDBObjectStore.prototype.put = function (...args) {
      const request = put.apply(this, args);
      if (++puts === 2) this.transaction.abort();
      return request;
    };
  });
  expect(await readNew(full, TALK)).toBeNull();
  expect(await databases(full)).toEqual(["penguin.draftFiles", "penguin.keptFiles"]);
  await full.close();

  const page = await start(context, newer);
  expect((await readNew(page, TALK)).files.map(({ id }) => id)).toEqual(["first"]);
  expect((await readNew(page, NEW_CHAT)).files.map(({ id }) => id)).toEqual(["second"]);
});

test("a window of the older build that is still open holds nothing up", async ({ context }) => {
  const before = await start(context, older);
  await keepOlder(before, [row("sent", TALK)]);
  const page = await start(context, newer);
  expect((await readNew(page, TALK)).files).toHaveLength(1);
  // Sent, and so dropped: the next start does not bring it back.
  await page.evaluate(() => globalThis.newer.dropKept(() => true));
  await page.close();
  const next = await start(context, newer);
  expect(await readNew(next, TALK)).toBeNull();
});

test("a browser with nothing kept gets no older database", async ({ context }) => {
  const page = await start(context, newer);
  expect(await readNew(page, TALK)).toBeNull();
  expect(await databases(page)).toEqual(["penguin.draftFiles"]);
});
