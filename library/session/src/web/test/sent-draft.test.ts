/**
 * What becomes of a draft whose message is on its way (sent-draft.ts), and how a page that never
 * heard the answer tells whether it arrived. The reload itself is in
 * packages/web/e2e/home-send-reload.spec.mjs.
 *
 * - Given a draft parked while its message was on its way, and a new one that begins with the same
 *   words, the message leaves the parked one; the new one stays whole.
 * - Given another window has written the new-chat slot since, nothing in it changes.
 * - Given text written after the message, it stays, unless it goes along to the conversation.
 * - Given a message sent into a conversation, it has arrived when the transcript holds its words
 *   and is newer than what was there when it was sent, or when they wait for the run; the same
 *   words said before do not count.
 */
import { beforeEach, describe, expect, it } from "vitest";
import type { ChatItem } from "@prismshadow/penguin-web/internal";
import {
  draftKey,
  loadDraft,
  saveDraft,
  type DraftStorage,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  findDraftSession,
  parkActiveDraft,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import {
  arrivedHere,
  newestSent,
  sendingMark,
  takeSentFromDraft,
  whereUnsent,
} from "@prismshadow/penguin-library-session/web/chat/sent-draft";

const PROJECT = "proj";
const sent = { sentAt: "2026-12-22T10:00:00.000Z", text: "fix", skills: [] };
/** A user of its own for every case: the parked drafts are kept in memory by user and Project. */
let user = 0;
let USER = "";
let storage: DraftStorage;
const slot = () => loadDraft(draftKey(USER, PROJECT), storage);
const write = (text: string, sending = false) =>
  saveDraft(
    draftKey(USER, PROJECT),
    { text, ...(sending ? { sending: sendingMark(sent) } : {}) },
    storage,
  );
const parked = () => findDraftSession(USER, PROJECT, () => true, storage);
const take = (all = false) => takeSentFromDraft(USER, PROJECT, undefined, sent, { all, storage });

beforeEach(() => {
  USER = `u${(user += 1)}`;
  const kept = new Map<string, string>();
  storage = {
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => void kept.set(key, value),
    removeItem: (key) => void kept.delete(key),
  };
});

describe("the draft a message is leaving", () => {
  it("is the one parked meanwhile, not a new one that begins with the same words", () => {
    write("fix", true);
    parkActiveDraft(USER, PROJECT, storage);
    write("fix the tests too");
    expect(whereUnsent(USER, PROJECT, undefined, sent, storage)).toBe("drafts");
    expect(take()).toBe(true);
    expect(slot().text).toBe("fix the tests too");
    expect(parked()).toBeNull();
  });

  it("is none once another window has written over it", () => {
    write("fix", true);
    write("fix it from window two");
    expect(take(true)).toBe(false);
    expect(slot().text).toBe("fix it from window two");
  });

  it("keeps what was written after the message, unless that goes along", () => {
    write("fix and more", true);
    expect(take()).toBe(true);
    expect(slot()).toEqual({ text: "and more" });

    write("fix and more", true);
    expect(take(true)).toBe(true);
    expect(slot()).toEqual({});
  });
});

describe("a message sent into a conversation, its answer never heard", () => {
  let id = 0;
  const said = (text: string, atMs: number, kind = "user_text") =>
    ({ kind, id: (id += 1), text, atMs }) as ChatItem;
  const before = [said("yes", 1_000), said("go on", 2_000)];
  const mark = sendingMark(sent, { body: "yes", after: newestSent(before) });

  it.each([
    ["is not there while only an older message says the same", before, [], false],
    ["has arrived once a newer one does", [...before, said("yes", 3_000)], [], true],
    ["has arrived as a steer", [...before, said("yes", 3_000, "user_steering")], [], true],
    ["is not there because of a newer one that says more", [said("yes, but", 3_000)], [], false],
    ["has arrived when it waits for the run", before, [{ text: "yes" }], true],
  ])("%s", (_, items, waiting, arrived) => {
    expect(arrivedHere(mark, items, waiting)).toBe(arrived);
  });

  it("counts the first message of a conversation with nothing in it", () => {
    const first = sendingMark(sent, { body: "yes", after: newestSent([]) });
    expect(arrivedHere(first, [said("yes", 10)], [])).toBe(true);
    // Never posted here: there is nothing to look for.
    expect(arrivedHere(sendingMark(sent), [said("fix", 10)], [])).toBe(false);
  });
});
