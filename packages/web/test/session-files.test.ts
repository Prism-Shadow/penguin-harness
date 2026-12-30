// @vitest-environment jsdom
/**
 * What is attached to an unsent message is kept in this browser (lib/draft-uploads.ts), and comes
 * back with it after a reload.
 *
 * - Given a picture, a file and an audio clip attached in a conversation, when the page is
 *   reloaded, then all are back there and nowhere else, and the file is uploaded again; what is
 *   attached on a page with a text of its own is not kept.
 * - Given an attachment that was removed or sent, or a discarded draft, it does not come back;
 *   given a sign-out, nothing does.
 * - Given two tabs with the same message, what either attached comes back, and what either
 *   removed does not.
 * - Given a picture still being prepared, the picked one comes back and is prepared again.
 * - Given a reload right after a send, before the browser deleted the files, none come back.
 * - Given no room for a file, those removed since don't come back.
 * - Given a new conversation's draft that is parked, its files go along, also when no composer has
 *   it open, and none stay for the one opened in its place.
 * - Given files a month old, or of another data root behind the same address, they are dropped.
 * - Given a deleted conversation, wherever and by whomever it was deleted, both an open composer
 *   and the browser lose its files; other conversations and one that is archived keep theirs.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerEvent, UploadLimits } from "@prismshadow/penguin-server/api";
import type { KeptDraft, KeptFile } from "../src/lib/attachment-tray/kept-files";
import {
  clearDraftUploads,
  discardDraftUploads,
  draftUploads,
  forgetDraftUploads,
  parkDraftUploads,
  sessionUploads,
  sweepKeptFiles,
} from "../src/lib/draft-uploads";
import { INSTALL_ID_KEY } from "../src/lib/install-scope";
import { applyUserEvent } from "../src/state/session-events";
import { createSessionsStore, LISTING_CHANGE_DELAY_MS } from "../src/state/sessions-store";
import { json, routeXhrToFetch, stubFetch, type FakeFetch } from "./helpers/fetch";
import { stubLocalStorage } from "./helpers/storage";

/**
 * The browser's own database, which jsdom has none of: what every tab reads and writes, one
 * transaction after the other. A page that `leaves` no longer gets anything carried out.
 */
const records = new Map<string, KeptDraft>();
let leaves = false;
let queue = Promise.resolve();
function transaction() {
  const asked: (() => void)[] = [];
  const ask = (answer: (request: { result?: unknown }) => void) => {
    const request: { result?: unknown; onsuccess?: () => void } = {};
    const step = () => {
      answer(request);
      request.onsuccess?.();
    };
    asked.push(step);
    return { request, step };
  };
  const put = (kept: KeptDraft) => {
    if (kept.files.some(({ name }) => name === "huge.csv")) throw new Error("no room");
    records.set(kept.draft, kept);
  };
  const store = {
    get: (draft: string) => ask((request) => (request.result = records.get(draft))).request,
    put: (kept: KeptDraft) => ask(() => put(kept)).request,
    delete: (draft: string) => ask(() => records.delete(draft)).request,
    openCursor: () => {
      const left = [...records.values()];
      const { request, step } = ask((cursor) => {
        const value = left.shift();
        cursor.result = value && {
          value,
          update: put,
          delete: () => records.delete(value.draft),
          continue: () => asked.push(step),
        };
      });
      return request;
    },
  };
  const all: { oncomplete?: () => void; onabort?: () => void; objectStore: () => typeof store } = {
    objectStore: () => store,
  };
  const left = leaves;
  queue = queue.then(() => {
    if (left) return;
    try {
      for (let step = asked.shift(); step; step = asked.shift()) step();
      all.oncomplete?.();
    } catch {
      all.onabort?.();
    }
  });
  return all;
}
const indexedDB = {
  open: () => {
    const request = { result: { transaction }, onsuccess: () => {} };
    queueMicrotask(() => request.onsuccess());
    return request;
  },
};

/** Pictures being prepared, which jsdom can't: each is ready when the test says so. */
const preparing: { source: Blob; quality: string; ready: (copy: string) => void }[] = [];
vi.mock("../src/lib/attachment-tray/prepare-image", () => ({
  prepareImage: (source: Blob, quality: string) =>
    new Promise((resolve) => {
      const ready = (copy: string) =>
        resolve({ blob: new Blob([copy]), thumbUrl: "blob:thumb", fullUrl: "blob:full" });
      preparing.push({ source, quality, ready });
    }),
}));

// What an older build kept has its test in a real browser: e2e/kept-files-older.spec.mjs.
vi.mock("../src/lib/attachment-tray/kept-files-older", () => ({ takeOverOlder: async () => {} }));

const PICTURE = "data:image/png;base64,AA==";
const INTAKE = {
  server: null,
  limits: { imageMaxCount: 20, attachmentMaxCount: 20, attachmentMaxMb: 100 } as UploadLimits,
  refuse: () => {},
};
let server: FakeFetch;
const settle = () => vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
/** The conversation's composer as a page opens it, with what the browser kept. */
const composer = async (sessionId: string, options: { user?: string; ownPage?: string } = {}) => {
  const { tray } = sessionUploads(options.user ?? "me", sessionId, options.ownPage);
  await settle();
  return tray;
};
/** The same for New chat, or the parked draft `id`. */
const draft = async (id?: string) => {
  const { tray } = draftUploads("me", "p", id);
  await settle();
  return tray;
};
const attach = async (...where: Parameters<typeof composer>) =>
  (await composer(...where)).restore({ images: [PICTURE], files: [] });
const addFile = async (tray: Awaited<ReturnType<typeof draft>>, name: string) => {
  tray.addFiles([new File(["abc"], name, { type: "text/csv" })], INTAKE);
  await settle();
};
const names = (tray: Awaited<ReturnType<typeof draft>>) => {
  const { images, files, audio } = tray.getSnapshot();
  return [...images, ...files, ...audio].map(({ name }) => name);
};
/** Ends every composer, as a reload does: what the browser kept stays. */
const reload = clearDraftUploads;
/** Which of the conversations have their picture after a reload. */
const kept = async (...sessionIds: string[]) => {
  reload();
  const has = await Promise.all(sessionIds.map(async (id) => !(await composer(id)).isEmpty));
  return sessionIds.filter((_, i) => has[i]);
};

const hear = async (event: ServerEvent, machine: string | null = null) => {
  applyUserEvent(createSessionsStore(), [], event, () => {}, machine);
  await settle();
};
const deleted = (sessionId: string): ServerEvent => ({
  type: "session_deleted",
  sessionId,
  projectId: "p",
});

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal("indexedDB", indexedDB);
  stubLocalStorage();
  localStorage.setItem(INSTALL_ID_KEY, "root-a");
  // jsdom has none; an audio clip plays from one.
  Object.assign(URL, { createObjectURL: () => "blob:clip", revokeObjectURL: () => {} });
  server = stubFetch(() => json({ uploadId: "up" }, 201));
  routeXhrToFetch();
  for (const session of ["s1", "s2", "s3"]) await attach(session);
});
afterEach(() => {
  reload();
  records.clear();
  vi.useRealTimers();
});

it("brings everything back after a reload, and uploads the file again", async () => {
  const tray = await composer("s1");
  await addFile(tray, "sales.csv");
  tray.addAudio(new File(["riff"], "note.wav"), "audio/wav");
  await attach("s4", { ownPage: "page-2" });
  reload();
  const uploads = () => server.requests.filter((r) => r.method === "POST").length;
  const before = uploads();
  const back = await composer("s1");
  expect(names(back)).toEqual(["image", "sales.csv", "note.wav"]);
  expect(uploads()).toBe(before + 1);
  expect(await back.fileParts(null)).toEqual([{ fileName: "sales.csv", uploadId: "up" }]);
  expect(await kept("s1", "s4")).toEqual(["s1"]);
});

it("does not bring back what was removed, sent, discarded or left at sign-out", async () => {
  const tray = await draft();
  await addFile(tray, "removed.csv");
  await addFile(tray, "sent.csv");
  tray.remove(tray.getSnapshot().files[0]!.id);
  reload();
  const again = await draft();
  expect(names(again)).toEqual(["sent.csv"]);
  again.clearSent(again.ids, null);
  reload();
  expect(names(await draft())).toEqual([]);

  await addFile(await draft(), "discarded.csv");
  forgetDraftUploads("me", "p");
  expect(names(await draft())).toEqual([]);
  discardDraftUploads();
  expect(await kept("s1", "s2", "s3")).toEqual([]);
});

it("does not bring back a removed file when there was no room for a later one", async () => {
  const tray = await draft();
  await addFile(tray, "removed.csv");
  await addFile(tray, "huge.csv");
  tray.remove(tray.getSnapshot().files[0]!.id);
  await settle();
  reload();
  expect(names(await draft())).toEqual([]);

  const next = await draft();
  await addFile(next, "removed.csv");
  next.addFiles([new File(["a"], "huge.csv")], INTAKE);
  next.remove(next.getSnapshot().files[1]!.id);
  await settle();
  reload();
  expect(names(await draft())).toEqual(["removed.csv"]);
});

it("keeps what each of two tabs attached to the same message", async () => {
  await addFile(await draft(), "a1.csv");
  vi.resetModules();
  const other = await import("../src/lib/draft-uploads");
  const { tray } = other.draftUploads("me", "p");
  await settle();
  await addFile(tray, "b1.csv");
  await addFile(await draft(), "a2.csv");
  tray.remove(tray.getSnapshot().files[0]!.id);
  await settle();
  other.clearDraftUploads();
  reload();
  expect(names(await draft())).toEqual(["b1.csv", "a2.csv"]);
});

it("keeps the picked picture until its copy to send is there", async () => {
  const photo = new File(["twelve megapixels"], "photo.jpg", { type: "image/jpeg" });
  (await draft()).addImages([photo], { ...INTAKE, quality: "normalized" });
  await settle();
  reload();
  expect(names(await draft())).toEqual(["photo.jpg"]);
  const again = preparing.at(-1)!;
  expect([again.source.size, again.quality]).toEqual([photo.size, "normalized"]);
  again.ready("copy");
  await settle();
  reload();
  expect(names(await draft())).toEqual(["photo.jpg"]);
  expect([preparing.at(-1)!.source.size, preparing.at(-1)!.quality]).toEqual([4, "original"]);
});

it("does not write a picture again that only came back, not even one sent from another tab since", async () => {
  const photo = new File(["photo"], "photo.jpg", { type: "image/jpeg" });
  (await draft()).addImages([photo], { ...INTAKE, quality: "normalized" });
  preparing.at(-1)!.ready("copy");
  await settle();
  reload();
  await draft();
  records.clear();
  preparing.at(-1)!.ready("copy");
  await settle();
  expect([...records.keys()]).toEqual([]);
});

it("opens a message that has a file without an id beside its others", async () => {
  await addFile(await draft(), "known.csv");
  reload();
  const [key, kept] = [...records][0]!;
  const { id: _, ...unnamed } = kept.files[0]!;
  records.set(key, { ...kept, files: [unnamed as KeptFile, ...kept.files] });
  sweepKeptFiles();
  await addFile(await draft(), "later.csv");
  reload();
  expect(names(await draft())).toEqual(["known.csv", "later.csv"]);
});

it("does not bring back a sent file whose deletion the reload cut off", async () => {
  const tray = await draft();
  await addFile(tray, "sent.csv");
  leaves = true;
  tray.clearSent(tray.ids, null);
  await settle();
  reload();
  leaves = false;
  sweepKeptFiles();
  expect(names(await draft())).toEqual([]);
});

it.each([
  ["open", () => {}],
  ["open nowhere", reload],
])("moves the files of a parked draft that is %s along", async (_, before) => {
  await addFile(await draft(), "waiting.csv");
  before();
  parkDraftUploads("me", "p", "draft-1");
  expect(names(await draft())).toEqual([]);
  await addFile(await draft("draft-1"), "more.csv");
  reload();
  expect(names(await draft())).toEqual([]);
  expect(names(await draft("draft-1"))).toEqual(["waiting.csv", "more.csv"]);
});

it("drops what is a month old, and what belongs to another data root", async () => {
  vi.setSystemTime(Date.now() + 20 * 24 * 60 * 60 * 1000);
  await attach("s1");
  vi.setSystemTime(Date.now() + 20 * 24 * 60 * 60 * 1000);
  sweepKeptFiles();
  expect(await kept("s1", "s2")).toEqual(["s1"]);
  localStorage.setItem(INSTALL_ID_KEY, "root-b");
  sweepKeptFiles();
  expect(await kept("s1")).toEqual([]);
});

it("forgets the files of an archived conversation deleted on its own page", async () => {
  await attach("s1", { user: "someone else" });
  reload();
  await hear(deleted("s1"));
  expect(await kept("s1", "s2", "s3")).toEqual(["s2", "s3"]);
  expect((await composer("s1", { user: "someone else" })).isEmpty).toBe(true);
});

it("takes them from a composer that still has them", async () => {
  const open = await composer("s1");
  await hear(deleted("s1"));
  expect(open.isEmpty).toBe(true);
  expect(await kept("s1")).toEqual([]);
});

it("forgets the files of one deleted on a machine, and keeps those of one archived", async () => {
  reload();
  await hear(deleted("s3"), "m1");
  await hear({
    type: "session_archived",
    sessionId: "s2",
    projectId: "p",
    agentId: "a",
    archived: true,
  });
  expect(await kept("s1", "s2", "s3")).toEqual(["s1", "s2"]);
});
