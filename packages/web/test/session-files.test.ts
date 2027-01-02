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
 * - Given a picture still being prepared, the picked one comes back and is prepared again. One that
 *   was prepared comes back as it is, and is not stored a second time.
 * - Given a new conversation's draft that is parked, its files go along, also when no composer has
 *   it open, and none stay for the one opened in its place.
 * - Given files a month old, or of another data root behind the same address, they are dropped.
 * - Given a conversation deleted here, elsewhere or on a machine, both an open composer and the
 *   browser lose its files, and the server its upload; others and an archived one keep theirs.
 * - Given an upload that is still running in one conversation, another one's does not wait.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import type { KeptFile } from "../src/lib/attachment-tray/kept-files";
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
import {
  applyUserEvent,
  createSessionsStore,
  LISTING_CHANGE_DELAY_MS,
} from "../src/state/sessions";
import { json, routeXhrToFetch, stubFetch, type FakeFetch } from "./helpers/fetch";
import { stubLocalStorage } from "./helpers/storage";

/** The browser's own database, which jsdom has none of: what every tab reads and writes. */
const records = new Map<string, KeptFile>();
function transaction() {
  const store = {
    index: () => ({
      getAll: (draft: string) => ({
        // Read as the transaction completes: after what was asked for before it.
        get result() {
          const files = [...records.values()].filter((file) => file.draft === draft);
          return files.sort((a, b) => (a.id < b.id ? -1 : 1));
        },
      }),
    }),
    put: (file: KeptFile) => void records.set(file.id, file),
    delete: (id: string) => void records.delete(id),
    openCursor: () => {
      const left = [...records.values()];
      const each: { result?: unknown; onsuccess?: () => void } = {};
      const next = () => {
        const value = left.shift();
        const itself = { value, update: store.put, delete: () => records.delete(value!.id) };
        each.result = value && { ...itself, continue: next };
        each.onsuccess?.();
      };
      queueMicrotask(next);
      return each;
    },
  };
  const all = { objectStore: () => store, commit: () => {}, oncomplete: () => {} };
  setTimeout(() => all.oncomplete(), 0);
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

const PICTURE = "data:image/png;base64,AA==";
const INTAKE = {
  server: null,
  limits: {
    attachmentMaxMb: 100,
    attachmentTotalMb: 120,
    attachmentMaxCount: 20,
    imageMaxMb: 20,
    imageMaxCount: 20,
    attachmentLimitMinMb: 1,
    attachmentLimitMaxMb: 200,
  },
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
type Tray = Awaited<ReturnType<typeof draft>>;
const attach = async (...where: Parameters<typeof composer>) =>
  (await composer(...where)).restore({ images: [PICTURE], files: [] });
const addFile = async (tray: Tray, name: string) => {
  tray.addFiles([new File(["abc"], name, { type: "text/csv" })], INTAKE);
  await settle();
};
const names = (tray: Tray) => {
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
  await addFile(tray, "costs.csv");
  await attach("s4", { ownPage: "page-2" });
  reload();
  const uploads = () => server.requests.filter((r) => r.method === "POST").length;
  const before = uploads();
  const back = await composer("s1");
  expect(names(back)).toEqual(["image", "sales.csv", "costs.csv", "note.wav"]);
  expect(uploads()).toBe(before + 2);
  expect((await back.fileParts(null))[0]).toEqual({ fileName: "sales.csv", uploadId: "up" });
  expect((await composer("s1", { user: "someone else" })).isEmpty).toBe(true);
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
  again.clear({ consumedOn: null });
  await settle();
  reload();
  expect(names(await draft())).toEqual([]);

  await addFile(await draft(), "discarded.csv");
  forgetDraftUploads("me", "p");
  expect(names(await draft())).toEqual([]);
  discardDraftUploads();
  expect(await kept("s1", "s2", "s3")).toEqual([]);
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

it("keeps the picked picture until its copy to send is there, and stores that copy once", async () => {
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
  expect(preparing.at(-1)!.source.size).toBe("copy".length);
  // Sent from another tab since.
  records.clear();
  preparing.at(-1)!.ready("a copy of the copy");
  await settle();
  expect(records.size).toBe(0);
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
  await attach("s4");
  vi.setSystemTime(Date.now() + 20 * 24 * 60 * 60 * 1000);
  sweepKeptFiles();
  expect(await kept("s1", "s4")).toEqual(["s4"]);
  localStorage.setItem(INSTALL_ID_KEY, "root-b");
  sweepKeptFiles();
  expect(await kept("s4")).toEqual([]);
});

it("forgets the files of a deleted conversation, and keeps those of an archived one", async () => {
  const hear = (event: ServerEvent, machine: string | null = null) =>
    applyUserEvent(createSessionsStore(), [], event, () => {}, machine);
  const deleted = (sessionId: string) =>
    ({ type: "session_deleted", sessionId, projectId: "p" }) as const;
  for (const session of ["s4", "s5"]) await attach(session);
  const open = await composer("s1");
  await addFile(open, "waiting.csv");
  hear(deleted("s1"));
  hear(deleted("s2"), "m1");
  createSessionsStore().getState().remove("s3");
  hear({
    type: "session_archived",
    sessionId: "s4",
    projectId: "p",
    agentId: "a",
    archived: true,
  });
  await settle();
  expect(open.isEmpty).toBe(true);
  expect(server.requests.at(-1)).toMatchObject({ method: "DELETE", path: "/api/me/uploads/up" });
  expect(await kept("s1", "s2", "s3", "s4", "s5")).toEqual(["s4", "s5"]);
});

it("uploads in one conversation while another one's upload is still running", async () => {
  let started = 0;
  server.answer(() => (++started === 1 ? new Promise(() => {}) : json({ uploadId: "up" }, 201)));
  const first = await composer("s1");
  await addFile(first, "large.csv");
  await addFile(first, "next.csv");
  const second = await composer("s2");
  await addFile(second, "small.csv");
  expect([first.busy, second.busy, started]).toEqual([2, 0, 2]);
});
