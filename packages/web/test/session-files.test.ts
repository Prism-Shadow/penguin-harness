/**
 * What is attached to a conversation's unsent message is kept in this browser with the
 * conversation (lib/draft-uploads.ts over attachment-tray/kept-files.ts), and goes with it wherever
 * it is deleted: the server tells every page of the person about each conversation it deletes.
 *
 * - Given a picture attached in a conversation, when the page is reloaded, then it is back there;
 *   one attached on a page with a text of its own is not kept.
 * - Given an archived conversation deleted on its own page, its files leave this browser, whoever
 *   is signed in, and no other conversation's do.
 * - Given a conversation whose composer still has its files, when it is deleted elsewhere, then
 *   both the composer and the browser lose them.
 * - Given a group of archived conversations deleted in Settings, some of them never shown there,
 *   the files of each leave this browser.
 * - Given a conversation deleted on a machine, its files leave this browser too; given one that is
 *   archived, they stay.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import type { KeptFile } from "../src/lib/attachment-tray/kept-files";
import { clearDraftUploads, sessionUploads } from "../src/lib/draft-uploads";
import { applyUserEvent } from "../src/state/session-events";
import { createSessionsStore, LISTING_CHANGE_DELAY_MS } from "../src/state/sessions-store";

const rows = vi.hoisted(() => new Map<string, KeptFile>());
// The browser's own storage, which Node has none of.
vi.mock("../src/lib/attachment-tray/kept-files-idb", () => ({
  idbKeptStore: () => ({
    all: async () => [...rows.values()],
    ofDraft: async (draft: string) => [...rows.values()].filter((row) => row.draft === draft),
    put: async (row: KeptFile) => void rows.set(row.id, row),
    remove: async (ids: string[]) => ids.forEach((id) => rows.delete(id)),
  }),
}));

const PICTURE = "data:image/png;base64,AA==";
const settle = () => vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
/** The conversation's composer as a page opens it, with what the browser kept. */
const composer = async (sessionId: string, options: { user?: string; ownPage?: string } = {}) => {
  const { tray } = sessionUploads(options.user ?? "me", sessionId, options.ownPage);
  await settle();
  return tray;
};
const attach = async (...where: Parameters<typeof composer>) =>
  (await composer(...where)).restore({ images: [PICTURE], files: [] });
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
  for (const session of ["s1", "s2", "s3"]) await attach(session);
});
afterEach(() => {
  reload();
  rows.clear();
  vi.useRealTimers();
});

it("brings a conversation's picture back after a reload, and none of a page with its own text", async () => {
  await attach("s4", { ownPage: "page-2" });
  expect(await kept("s1", "s4")).toEqual(["s1"]);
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

it("forgets the files of every conversation of a group deleted in Settings", async () => {
  reload();
  for (const session of ["s1", "s2"]) await hear(deleted(session));
  expect(await kept("s1", "s2", "s3")).toEqual(["s3"]);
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
