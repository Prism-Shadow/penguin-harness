/**
 * The attachments of an unsent message go with their conversation, wherever it is deleted
 * (state/sessions.tsx, applyUserEvent). The server tells every page of the person about each
 * conversation it deletes.
 *
 * - Given an archived conversation deleted on its own page, its files leave this browser, whoever
 *   is signed in, and no other conversation's do.
 * - Given a group of archived conversations deleted in Settings, some of them never shown there,
 *   the files of each leave this browser.
 * - Given a conversation deleted on a machine, its files leave this browser too; given one that is
 *   archived, they stay.
 */
import { beforeEach, expect, it, vi } from "vitest";
import type { ServerEvent } from "@prismshadow/penguin-server/api";
import { sessionFilesDraft, type KeptFile } from "../src/lib/attachment-tray/kept-files";
import { applyUserEvent } from "../src/state/session-events";
import { createSessionsStore } from "../src/state/sessions-store";

const rows = vi.hoisted(() => new Map<string, KeptFile>());
// The browser's own storage, which Node has none of.
vi.mock("../src/lib/attachment-tray/kept-files-idb", () => ({
  idbKeptStore: () => ({
    all: async () => [...rows.values()],
    remove: async (ids: string[]) => ids.forEach((id) => rows.delete(id)),
  }),
}));

const keep = (name: string, draft: string) => rows.set(name, { id: name, draft } as KeptFile);
const kept = () => [...rows.keys()];
const hear = (event: ServerEvent, machine: string | null = null) =>
  applyUserEvent(createSessionsStore(), [], event, () => {}, machine);
const deleted = (sessionId: string): ServerEvent => ({
  type: "session_deleted",
  sessionId,
  projectId: "p",
});

beforeEach(() => {
  rows.clear();
  for (const session of ["s1", "s2", "s3"])
    keep(`${session}.csv`, sessionFilesDraft("me", session));
  keep("new.csv", JSON.stringify(["me", "p", "a"]));
});

it("forgets the files of an archived conversation deleted on its own page", async () => {
  keep("theirs.csv", sessionFilesDraft("someone else", "s1"));
  hear(deleted("s1"));
  await vi.waitFor(() => expect(kept()).toEqual(["s2.csv", "s3.csv", "new.csv"]));
});

it("forgets the files of every conversation of a group deleted in Settings", async () => {
  for (const session of ["s1", "s2"]) hear(deleted(session));
  await vi.waitFor(() => expect(kept()).toEqual(["s3.csv", "new.csv"]));
});

it("forgets the files of one deleted on a machine, and keeps those of one archived", async () => {
  hear(deleted("s3"), "m1");
  hear({
    type: "session_archived",
    sessionId: "s2",
    projectId: "p",
    agentId: "a",
    archived: true,
  });
  await vi.waitFor(() => expect(kept()).toEqual(["s1.csv", "s2.csv", "new.csv"]));
});
