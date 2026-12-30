// @vitest-environment jsdom
/**
 * What is attached to an unsent message is kept in this browser (lib/draft-uploads.ts), and comes
 * back with it after a reload.
 *
 * - Given a picture, a file and an audio clip attached in a conversation, when the page is
 *   reloaded, then all are back there and nowhere else, and the file is uploaded again.
 * - Given an attachment that was removed or sent, or a discarded draft, it does not come back;
 *   given a sign-out, nothing does.
 * - Given no room for the files as they are now, none come back, rather than those of before.
 * - Given a new conversation's draft that is parked, its files go along, also when no composer has
 *   it open, and none stay for the one opened in its place.
 * - Given files a month old, or of another data root behind the same address, they are dropped.
 * - Given a deleted conversation, wherever and by whomever it was deleted, both an open composer
 *   and the browser lose its files; other conversations and one that is archived keep theirs.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerEvent, UploadLimits } from "@prismshadow/penguin-server/api";
import { AttachmentTray } from "../src/lib/attachment-tray";
import type { KeptDraft, KeptFile } from "../src/lib/attachment-tray/kept-files";
import {
  clearDraftUploads,
  discardDraftUploads,
  draftUploads,
  forgetDraftUploads,
  keepFiles,
  parkDraftUploads,
  sessionFilesDraft,
  sweepKeptFiles,
} from "../src/lib/draft-uploads";
import { INSTALL_ID_KEY } from "../src/lib/install-scope";
import { applyUserEvent } from "../src/state/session-events";
import { createSessionsStore, LISTING_CHANGE_DELAY_MS } from "../src/state/sessions-store";
import { json, routeXhrToFetch, stubFetch, type FakeFetch } from "./helpers/fetch";
import { stubLocalStorage } from "./helpers/storage";

const records = vi.hoisted(() => new Map<string, KeptDraft>());
// The browser's own storage, which jsdom has none of.
vi.mock("../src/lib/attachment-tray/kept-files", () => ({
  readKept: async (draft: string) => records.get(draft),
  putKept: async (kept: KeptDraft) => {
    if (kept.files.some(({ name }) => name === "huge.csv")) throw new Error("no room");
    records.set(kept.draft, kept);
  },
  moveKept: async (from: string, to: string) => {
    const kept = records.get(from);
    if (kept && records.delete(from)) records.set(to, { ...kept, draft: to });
  },
  dropKept: async (gone: (kept: KeptDraft, file: KeptFile) => boolean) => {
    for (const kept of [...records.values()]) {
      const files = kept.files.filter((file) => !gone(kept, file));
      if (files.length > 0) records.set(kept.draft, { ...kept, files });
      else records.delete(kept.draft);
    }
  },
}));

const PICTURE = "data:image/png;base64,AA==";
const INTAKE = {
  server: null,
  limits: { imageMaxCount: 20, attachmentMaxCount: 20, attachmentMaxMb: 100 } as UploadLimits,
  refuse: () => {},
};
let server: FakeFetch;
const settle = () => vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
/** The conversation's composer as a page opens it, with what the browser kept. */
const composers: AttachmentTray[] = [];
const composer = async (sessionId: string, user = "me") => {
  const tray = new AttachmentTray();
  composers.push(tray);
  keepFiles(tray, sessionFilesDraft(user, sessionId));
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
const reload = () => {
  clearDraftUploads();
  for (const tray of composers.splice(0)) tray.dispose();
};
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
  reload();
  const uploads = () => server.requests.filter((r) => r.method === "POST").length;
  const before = uploads();
  const back = await composer("s1");
  expect(names(back)).toEqual(["image", "sales.csv", "note.wav"]);
  expect(uploads()).toBe(before + 1);
  expect(await back.fileParts(null)).toEqual([{ fileName: "sales.csv", uploadId: "up" }]);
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

it("does not bring back files of before when there is no room for the new ones", async () => {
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
  await attach("s1", "someone else");
  reload();
  await hear(deleted("s1"));
  expect(await kept("s1", "s2", "s3")).toEqual(["s2", "s3"]);
  expect((await composer("s1", "someone else")).isEmpty).toBe(true);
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
