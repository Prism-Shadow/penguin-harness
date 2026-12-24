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
 *   words said before do not count. Nobody can say while the loaded part of the transcript starts
 *   after the message was sent.
 * - Given the same words were sent just before, and wait for the run or are not to be seen yet, the
 *   message has arrived only when they are there once more than that.
 * - Given New chat opened again while its message is on its way, it learns where the message went,
 *   and the page that sent it knows that there is one to go on there; once left, there is none.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { BoxDraft, type ChatItem } from "@prismshadow/penguin-web/internal";
import {
  draftKey,
  loadDraft,
  saveDraft,
  type DraftCache,
  type DraftStorage,
} from "@prismshadow/penguin-library-session/web/chat/draft-cache";
import {
  findDraftSession,
  getDraftSession,
  parkActiveDraft,
  saveDraftSession,
} from "@prismshadow/penguin-library-session/web/chat/draft-sessions";
import {
  arrivedHere,
  before as foundThere,
  followSend,
  isUnderWay,
  latestMark,
  newestSent,
  noteEdit,
  notePosted,
  reachesBack,
  sendUnderWay,
  sendingMark,
  takeSentFromDraft,
  textAfterSend,
  whereArrived,
  whereUnsent,
} from "@prismshadow/penguin-library-session/web/chat/sent-draft";

const PROJECT = "proj";
const sent = { sentAt: "2026-12-22T10:00:00.000Z", text: "fix", skills: [], attachments: [] };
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
/** The message has gone; `held` is what its box held beside it by then, and went along. */
const take = (held?: string) =>
  takeSentFromDraft(USER, PROJECT, undefined, sent, {
    ...(held === undefined ? {} : { box: { held, rest: "" } }),
    storage,
  });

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
    expect(take("fix")).toBe(false);
    expect(slot().text).toBe("fix it from window two");
  });

  it("keeps what was written after the message, unless that goes along", () => {
    write("fix and more", true);
    expect(take()).toBe(true);
    expect(slot()).toEqual({ text: "and more" });

    write("fix and more", true);
    expect(take("fix and more")).toBe(true);
    expect(slot()).toEqual({});
  });

  it("keeps what another window wrote in it, also when the rest goes along", () => {
    write("other words fix and more", true);
    expect(take("fix and more")).toBe(true);
    expect(slot()).toEqual({ text: "other words" });

    write("fix", true);
    const id = parkActiveDraft(USER, PROJECT, storage)!;
    const { draft } = getDraftSession(USER, PROJECT, id, storage)!;
    saveDraftSession(USER, PROJECT, id, { ...draft, text: "fix by the other window" }, storage);
    expect(take("fix")).toBe(true);
    expect(parked()?.draft.text).toBe("by the other window");
  });

  it("leaves no word behind when the next ones follow it without a space, not stored yet", () => {
    for (const [text, more, before] of [
      ["the first message", "for the first", ""],
      ["hello there", "a", ""],
      ["hello there", "a", "from window two\n"],
    ] as const) {
      const own = { ...sent, sentAt: `2026-12-24T10:00:00.${100 + user}Z`, text };
      user += 1;
      saveDraft(
        draftKey(USER, PROJECT),
        { text: before + text, sending: sendingMark(own) },
        storage,
      );
      const rest = textAfterSend(text + more, own);
      expect(rest).toBe(more);
      const box = { held: text, rest };
      expect(takeSentFromDraft(USER, PROJECT, undefined, own, { box, storage })).toBe(true);
      expect(slot().text).toBe(before + more);
    }
  });

  it("is out of New chat for good, however much is typed, stored or not, while it goes", () => {
    const numbers = (at: number) => () => (
      (at = (at * 48_271) % 2_147_483_647),
      at / 2_147_483_647
    );
    const faults: string[] = [];
    for (let seed = 1; seed <= 200; seed += 1) {
      USER = `n${seed}`;
      const next = numbers(seed);
      const key = draftKey(USER, PROJECT);
      const box = new BoxDraft<DraftCache>(
        { read: () => storage.getItem(key), write: (draft) => saveDraft(key, draft, storage) },
        {},
      );
      let text = "";
      const type = (isStored: number) => {
        const word = ["yes", "the message", "no"][Math.floor(next() * 3)]!;
        text += `${next() < 0.5 && text !== "" ? " " : ""}${word}`;
        if (next() < isStored) box.save({ text, ...mark }, () => true);
      };
      let mark: Pick<DraftCache, "sending"> = {};
      for (let i = 0; i < 25; i += 1) {
        for (let n = next() * 3; n > 0; n -= 1) type(0.5);
        const own = { ...sent, sentAt: `${USER} ${i}`, text };
        mark = { sending: sendingMark(own) };
        box.save({ text, ...mark }, () => true);
        for (let n = next() * 3; n > 1; n -= 1) type(0.3);
        const rest = textAfterSend(text, own);
        const taken = { held: box.seenText, rest };
        takeSentFromDraft(USER, PROJECT, undefined, own, { box: taken, storage });
        mark = {};
        if (text !== own.text + rest && text !== `${own.text} ${rest}`) faults.push(`left ${rest}`);
        text = rest;
        const now = slot().text ?? "";
        if (now !== text) faults.push(`${seed}: "${own.text}" left "${now}", not "${text}"`);
        // What a box opened next shows.
        box.save({ text }, () => true);
      }
    }
    expect(faults.slice(0, 5)).toEqual([]);
  });

  it("goes out of words that came in before it, also when more is typed behind", () => {
    const own = { ...sent, sentAt: "2026-12-22T12:00:00.000Z" };
    noteEdit(own, "from the phone\nfix");
    noteEdit(own, "from the phone\nfix and more", "from the phone\nfix".length);
    expect(textAfterSend("from the phone\nfix and more", own)).toBe("from the phone\nand more");
    // Written over, it is another message.
    noteEdit(own, "from the phone\nfixed", "from the phone\n".length);
    expect(textAfterSend("from the phone\nfixed", own)).toBe("from the phone\nfixed");
  });

  it("is listed again for words that another box holds beyond it", () => {
    write("fix", true);
    const id = parkActiveDraft(USER, PROJECT, storage)!;
    expect(take("fix")).toBe(true);
    saveDraftSession(USER, PROJECT, id, { text: "typed since" }, storage);
    expect(parked()).toBeNull();
    saveDraftSession(USER, PROJECT, id, { text: "typed since" }, storage, { anew: true });
    expect(parked()).toMatchObject({ id, draft: { text: "typed since" } });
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

  it("is a picture alone when it had no words, and no picture that came with any", () => {
    const pictures = sendingMark(sent, { body: "", after: 2_000 });
    const picture = (atMs: number): ChatItem => ({
      kind: "user_image",
      id: atMs,
      imageUrl: "/a.png",
      atMs,
    });
    expect(arrivedHere(pictures, [picture(2_000)], [])).toBe(false);
    expect(arrivedHere(pictures, [said("look", 3_000), picture(3_000), picture(3_001)], [])).toBe(
      false,
    );
    expect(arrivedHere(pictures, [picture(3_000), picture(3_001)], [])).toBe(true);
    expect(newestSent([said("look", 1_000), picture(4_000)])).toBe(4_000);
  });

  it("is not there because of the same words sent just before it", () => {
    const waiting = [{ text: "yes" }];
    const twice = (...found: Parameters<typeof foundThere>) =>
      sendingMark(sent, { body: "yes", ...foundThere(...found) });
    // The first one waits for the run, and then goes into the transcript.
    const second = twice("yes", before, waiting, null);
    expect(second).toMatchObject({ after: 2_000, already: 1 });
    expect(arrivedHere(second, before, waiting)).toBe(false);
    expect(arrivedHere(second, [...before, said("yes", 3_000)], [])).toBe(false);
    expect(arrivedHere(second, [...before, said("yes", 3_000)], waiting)).toBe(true);
    expect(arrivedHere(second, before, [...waiting, ...waiting])).toBe(true);
    // The server took the first one a moment ago, and the page has yet to see it.
    const unseen = twice("yes", before, [], mark);
    expect(arrivedHere(unseen, before, waiting)).toBe(false);
    expect(arrivedHere(unseen, before, [...waiting, ...waiting])).toBe(true);
    // Seen by now, or other words: nothing to wait for.
    expect(foundThere("yes", [...before, said("yes", 3_000)], [], mark).already).toBe(0);
    expect(foundThere("no", before, waiting, mark).already).toBe(0);
  });

  it("can lie above the loaded part, until that goes back to where it was sent", () => {
    const rounds = [said("go on with the goal", 5_000), said("go on with the goal", 6_000)];
    expect(reachesBack(mark, rounds)).toBe(false);
    expect(reachesBack(mark, [said("go on", 2_000), ...rounds])).toBe(true);
    // The first message of a conversation: only its very beginning is far enough.
    expect(reachesBack(sendingMark(sent, { body: "yes", after: 0 }), rounds)).toBe(false);
  });
});

describe("New chat opened again while its message is on its way", () => {
  it("goes on with the message, unless it was left again", async () => {
    write("fix and more", true);
    const mark = slot().sending!;
    expect(isUnderWay(mark)).toBe(false);
    const sending = sendUnderWay(sent);
    expect(isUnderWay(mark)).toBe(true);
    expect(sending.followed()).toBe(false);
    const release = followSend(mark);
    expect(sending.followed()).toBe(true);
    const where = whereArrived(mark);

    // Posted meanwhile: what this page writes from its older mark must not forget where.
    const posted = sendingMark(sent, { to: "session-1" });
    notePosted(USER, PROJECT, undefined, posted, storage);
    expect(latestMark(mark)).toEqual(posted);

    const landed = { sessionId: "session-1", attachments: ["tray-1"] };
    sending.end(landed);
    expect(await where).toEqual(landed);
    expect(isUnderWay(mark)).toBe(false);
    release();
    expect(sending.followed()).toBe(false);
  });

  it("keeps the text when the message was never created", async () => {
    const never = { ...sent, sentAt: "2026-12-22T11:00:00.000Z" };
    const sending = sendUnderWay(never);
    const where = whereArrived(sendingMark(never));
    sending.end(null);
    expect(await where).toBe("not-taken");
  });
});
