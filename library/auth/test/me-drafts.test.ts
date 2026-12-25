/**
 * GET|PATCH /api/me/drafts: a user's unsent drafts, kept on the server so they follow the account.
 *
 * Mounted standalone (standalone-app.ts): the /api/me group over the real user_drafts repo,
 * with the workspace domain's real parser and bounds injected as the server injects them.
 * The deletion-cascade case (drafts dropped when the Session or Project that owns them is
 * deleted) stays with the server suite's me-drafts.test.ts — it needs the sessions/projects
 * routes. Migrated from packages/server/test/me-drafts.test.ts unchanged in its assertions.
 *
 * - Given two users, when one writes and removes drafts, then GET reads back exactly what that
 *   user wrote and the other user sees none of it.
 * - Given a patch with one bad entry (an unknown kind, a value over the cap, too many entries),
 *   when it is sent, then it is refused whole and nothing in it is stored.
 * - Given an account at its draft bound, when a patch writes one more, then the least recently
 *   written draft outside that patch goes and the new one stays.
 * - Given a database in which another version kept a row for each emptied draft, when the account is
 *   read and written, then those rows are no drafts and cost none its place.
 *
 * Who may write over what (account-drafts.ts), by pages that name the state they have seen:
 *
 * - Given a page that has seen the stored state, its save is taken; one that has not is handed what is
 *   stored, and nothing changes. The same save again, for want of an answer, counts once.
 * - Given a message that was accepted, its words leave the draft, once: also when others wrote in it
 *   meanwhile, when its save comes late, when another window of its browser saves, and when it is
 *   sent again. What stays has a new id, and a second message out of it goes with that. Another
 *   draft in its place is not touched.
 * - Given two parked drafts, each is saved, sent and deleted by itself.
 * - Given a page of an earlier version, its save wins and begins a new chain; its list of parked
 *   drafts adds and changes, and removes none. Given a server of an earlier version, it finds the
 *   parked drafts as its list, and what it did with that list counts afterwards.
 * - Given a row that can't be read, the others are read and written, and a new save gets in.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DRAFT_VALUE_MAX_CHARS,
  DRAFTS_PATCH_MAX_ENTRIES,
  type DraftAt,
  type DraftSaved,
  type DraftSend,
  type DraftsPatchResponse,
  type DraftsResponse,
} from "@prismshadow/penguin-library-workspace/drafts";
import { accountDrafts } from "@prismshadow/penguin-library-workspace/account-drafts";
import { DRAFTS_MAX_COUNT } from "@prismshadow/penguin-library-workspace/user-drafts";
import { apiClient, provisionUser } from "./helpers.js";
import { createAuthTestApp } from "./standalone-app.js";
import type { AuthTestApp } from "./standalone-app.js";

type Client = ReturnType<typeof apiClient>;

async function draftsOf(api: Client): Promise<Record<string, unknown>> {
  const res = await api.get("/api/me/drafts");
  expect(res.status).toBe(200);
  return ((await res.json()) as DraftsResponse).drafts;
}

describe("/api/me/drafts", () => {
  let t: AuthTestApp;
  let ann: Client;
  let ben: Client;

  beforeEach(async () => {
    t = await createAuthTestApp();
    ann = apiClient(t.app, (await provisionUser(t.app, "ann")).cookie);
    ben = apiClient(t.app, (await provisionUser(t.app, "ben")).cookie);
  });
  afterEach(async () => {
    await t.cleanup();
  });

  it("stores and removes one user's drafts, out of every other user's sight", async () => {
    const written = await ann.patch("/api/me/drafts", {
      drafts: {
        "chat:ann-default_project": {
          text: "half a sentence",
          modelRef: { provider: "a", modelId: "m" },
        },
        "session:session-1": { text: "reply" },
        "parked:ann-default_project": [{ id: "draft-0000aaaa", savedAt: "", draft: { text: "x" } }],
      },
    });
    expect(written.status).toBe(204);
    expect(
      (await ann.patch("/api/me/drafts", { drafts: { "session:session-1": null } })).status,
    ).toBe(204);

    expect(await draftsOf(ann)).toEqual({
      "chat:ann-default_project": {
        text: "half a sentence",
        modelRef: { provider: "a", modelId: "m" },
      },
      "parked:ann-default_project": [{ id: "draft-0000aaaa", savedAt: "", draft: { text: "x" } }],
    });
    expect(await draftsOf(ben)).toEqual({});
  });

  it("refuses a patch with one bad entry whole, storing none of it", async () => {
    const fine = { "chat:ann-default_project": { text: "kept out" } };
    for (const bad of [
      { "notes:anything": { text: "an unknown kind" } },
      { "session:": { text: "no id" } },
      { "session:session-1": { text: "x".repeat(DRAFT_VALUE_MAX_CHARS) } },
    ]) {
      const res = await ann.patch("/api/me/drafts", { drafts: { ...fine, ...bad } });
      expect(res.status).toBe(400);
    }
    const tooMany = Object.fromEntries(
      Array.from({ length: DRAFTS_PATCH_MAX_ENTRIES + 1 }, (_, i) => [
        `session:s-${i}`,
        { text: "" },
      ]),
    );
    expect((await ann.patch("/api/me/drafts", { drafts: tooMany })).status).toBe(400);
    expect((await ann.patch("/api/me/drafts", { drafts: [] })).status).toBe(400);
    expect(await draftsOf(ann)).toEqual({});
  });

  it("keeps an account within its bound by dropping its least recently written drafts", async () => {
    const key = (i: number) => `session:s-${String(i).padStart(4, "0")}`;
    for (let start = 0; start < DRAFTS_MAX_COUNT; start += DRAFTS_PATCH_MAX_ENTRIES) {
      const batch = Array.from({ length: DRAFTS_PATCH_MAX_ENTRIES }, (_, i) => [
        key(start + i),
        { text: "t" },
      ]);
      expect(
        (await ann.patch("/api/me/drafts", { drafts: Object.fromEntries(batch) })).status,
      ).toBe(204);
    }
    await ann.patch("/api/me/drafts", { drafts: { [key(DRAFTS_MAX_COUNT)]: { text: "newest" } } });

    const kept = await draftsOf(ann);
    expect(Object.keys(kept)).toHaveLength(DRAFTS_MAX_COUNT);
    expect(kept[key(0)]).toBeUndefined();
    expect(kept[key(1)]).toEqual({ text: "t" });
    expect(kept[key(DRAFTS_MAX_COUNT)]).toEqual({ text: "newest" });
  });

  it("takes the rows another version kept for emptied drafts for none", async () => {
    const insert = t.db.prepare(
      `INSERT INTO user_drafts (user_id, draft_key, session_id, project_id, value_json, updated_at)
       VALUES (?, ?, NULL, NULL, ?, ?)`,
    );
    insert.run("ann", "session:kept", JSON.stringify({ text: "old words" }), "2026-01-01");
    for (let i = 0; i < DRAFTS_MAX_COUNT; i += 1) {
      insert.run("ann", `session:gone-${i}`, "null", "2026-01-02");
    }

    expect(await draftsOf(ann)).toEqual({ "session:kept": { text: "old words" } });
    await ann.patch("/api/me/drafts", { drafts: { "session:new": { text: "new" } } });
    expect(await draftsOf(ann)).toEqual({
      "session:kept": { text: "old words" },
      "session:new": { text: "new" },
    });
  });
});

describe("who may write over what", () => {
  let t: AuthTestApp;
  let ann: Client;
  let n = 0;
  const CHAT = "chat:p";
  const [A, B] = ["parked:p:draft-0000000a", "parked:p:draft-0000000b"];

  beforeEach(async () => {
    t = await createAuthTestApp();
    ann = apiClient(t.app, (await provisionUser(t.app, "ann")).cookie);
  });
  afterEach(() => t.cleanup());

  const read = async (browser = "laptop") =>
    (await (await ann.get(`/api/me/drafts?browser=${browser}`)).json()) as DraftsResponse;
  const old = async () =>
    ((await (await ann.get("/api/me/drafts")).json()) as DraftsResponse).drafts;
  const save = async (
    key: string,
    draft: unknown,
    at: DraftAt | null = null,
    { browser = "laptop", name = `t${(n += 1)}`, message = undefined as string | undefined } = {},
  ): Promise<DraftSaved> => {
    const saves = [{ key, draft, at, try: name, message }];
    const res = await ann.patch("/api/me/drafts", { browser, saves });
    expect(res.status).toBe(200);
    return ((await res.json()) as DraftsPatchResponse).saved[key]!;
  };
  /** What the step in front of the message routes does once a message was accepted. */
  const sent = (send: DraftSend) => accountDrafts(t.drafts, () => {}).sent("ann", send);
  const box = (text: string, more: object = {}) => ({ id: "one", text, ...more });
  const row = (sql: string, ...values: string[]) => t.db.prepare(sql).run(...values);
  const ofServer = (key: string, json: string) =>
    row(
      `INSERT OR REPLACE INTO user_drafts (user_id, draft_key, project_id, value_json, updated_at)
       VALUES ('ann', ?, 'p', ?, '2026-01-01')`,
      key,
      json,
    );

  it("takes a save that knows the stored state, and hands that back to one that doesn't", async () => {
    const first = await save(CHAT, box("hello"));
    expect(first).toMatchObject({ isTaken: true, state: { number: 1 } });
    const phone = await save(CHAT, box("hello phone"), first.state, { browser: "phone" });
    expect(phone).toMatchObject({ isTaken: true, state: { number: 2 } });

    const late = await save(CHAT, box("hello laptop"), first.state);
    expect(late).toMatchObject({ isTaken: false, draft: box("hello phone"), state: { number: 2 } });
    expect((await read()).drafts[CHAT]).toEqual(box("hello phone"));
    const joined = await save(CHAT, box("hello phone laptop"), late.state);
    expect(joined).toMatchObject({ isTaken: true, state: { number: 3 } });
  });

  it("does not let words in again behind an emptied draft that looks as it did before", async () => {
    const empty = await save(CHAT, null);
    // It got in, and its answer was lost.
    const lost = await save(CHAT, box("hello"), empty.state, { name: "lost" });
    await save(CHAT, null, lost.state, { browser: "phone" });
    const again = await save(CHAT, box("hello"), empty.state, { name: "lost" });
    expect(again).toMatchObject({ isTaken: false, draft: null });
    expect(again.state.mine).toEqual({ try: "lost", number: 2 });
    expect((await read()).drafts).toEqual({});
    expect((await read()).states[CHAT]).toMatchObject({ number: 3 });
  });

  it("takes an accepted message out of its draft once, and leaves New chat its model", async () => {
    const modelRef = { provider: "a", modelId: "m" };
    const { state } = await save(CHAT, box("hello wor", { modelRef }));
    await save(CHAT, box("hello world", { modelRef, goal: true }), state, {
      name: "m1",
      message: "hello world",
    });
    const send = { key: CHAT, browser: "laptop", try: "m1" };
    sent(send);
    expect((await read()).drafts[CHAT]).toEqual({ modelRef });

    // Something new by the time the same message comes again.
    const { states } = await read();
    await save(CHAT, box("hello again"), states[CHAT]!, { browser: "phone" });
    sent(send);
    expect((await read()).drafts[CHAT]).toEqual(box("hello again"));
  });

  it("keeps what others wrote into the draft while its message was on its way", async () => {
    const mine = await save("session:s", box("hello world"), null, {
      name: "m1",
      message: "hello world",
    });
    await save("session:s", box("hello world\nand more"), mine.state, { browser: "phone" });
    sent({ key: "session:s", browser: "laptop", try: "m1" });
    const { drafts } = await read();
    expect(drafts["session:s"]).toMatchObject({ text: "and more" });
    // The same words, sent once more, are another message.
    expect((drafts["session:s"] as { id: string }).id).not.toBe("one");
  });

  it("knows a message behind a later save, and leaves the next draft alone", async () => {
    const mine = await save(CHAT, box("fix the bug"), null, { name: "m1", message: "fix the bug" });
    const window = await save(CHAT, box("fix the bug now"), mine.state, { name: "w" });
    sent({ key: CHAT, browser: "laptop", try: "m1" });
    expect((await read()).drafts[CHAT]).toMatchObject({ text: "now" });
    expect(window.state.mine).toMatchObject({ try: "w" });

    const { states } = await read();
    const again = await save(CHAT, box("fix the bug"), states[CHAT]!, {
      name: "m2",
      message: "fix the bug",
    });
    const next = { ...box("fix the tests"), id: "next" };
    await save(CHAT, next, again.state, { name: "w2" });
    sent({ key: CHAT, browser: "laptop", try: "m2" });
    expect((await read()).drafts[CHAT]).toEqual(next);
  });

  it("takes out two messages that were on their way at once", async () => {
    const one = await save("session:s", box("hello"), null, { name: "m1", message: "hello" });
    await save("session:s", box("hello world"), one.state, {
      browser: "phone",
      name: "m2",
      message: "hello world",
    });
    sent({ key: "session:s", browser: "laptop", try: "m1" });
    expect((await read()).drafts["session:s"]).toMatchObject({ text: "world" });
    sent({ key: "session:s", browser: "phone", try: "m2" });
    expect((await read()).drafts).toEqual({});
  });

  it("takes an accepted message out of the draft that another device parked meanwhile", async () => {
    const parked = (draft: object) => ({ savedAt: "2026-12-01", draft });
    const message = { name: "m1", message: "hello" };
    const send = { key: CHAT, browser: "laptop", try: "m1" };
    const mine = await save(CHAT, box("hello"), null, message);
    // New chat on the phone: the same draft, by its id, and one of its own with the same words.
    await save(A, parked(box("hello")), null, { browser: "phone" });
    await save(B, parked({ ...box("hello"), id: "two" }), null, { browser: "phone" });
    await save(CHAT, null, mine.state, { browser: "phone" });
    sent(send);
    expect((await read()).drafts).toEqual({ [B]: parked({ ...box("hello"), id: "two" }) });
    expect((await old())["parked:p"]).toHaveLength(1);

    // It is parked again by hand, and the message comes a second time: it left once.
    const { states } = await read();
    await save(A, parked(box("hello")), states[A]!, { browser: "phone" });
    sent(send);
    expect((await read()).drafts[A]).toEqual(parked(box("hello")));
  });

  it("leaves in a parked draft what was written after its message", async () => {
    const mine = await save(CHAT, box("hello"), null, { name: "m1", message: "hello" });
    await save(A, { savedAt: "2026-12-01", draft: box("hello world") }, null, { browser: "phone" });
    await save(CHAT, null, mine.state, { browser: "phone" });
    sent({ key: CHAT, browser: "laptop", try: "m1" });
    const { drafts } = await read();
    expect(drafts).toMatchObject({ [A]: { savedAt: "2026-12-01", draft: { text: "world" } } });
    expect((drafts[A] as { draft: { id: string } }).draft.id).not.toBe("one");
  });

  it("does not park a draft that another device has sent or parked already", async () => {
    const parked = (draft: object) => ({ savedAt: "2026-12-01", draft });
    const phone = { browser: "phone" };
    await save(CHAT, box("hello"), null, { name: "m1", message: "hello" });
    sent({ key: CHAT, browser: "laptop", try: "m1" });
    const late = await save(A, parked(box("hello")), null, phone);
    expect(late).toMatchObject({ isTaken: true, state: { number: 1 } });
    // The phone hears of the next state, as of any that another device made.
    expect((await read()).states[A]).toMatchObject({ number: 2 });
    expect((await read()).drafts).toEqual({});

    // The same words in a draft of their own, and that one from two devices.
    const own = parked({ ...box("hello"), id: "two" });
    await save(B, own, null, phone);
    await save("parked:p:draft-0000000c", own, null);
    // More was written into it on the other one.
    const more = parked({ ...box("hello world"), id: "two" });
    await save("parked:p:draft-0000000d", more, null);
    expect((await read()).drafts).toEqual({ [B]: own, "parked:p:draft-0000000d": more });

    // What was typed after the message stays, and a word that only begins like it does, too.
    await save("parked:p:draft-0000000e", parked(box("hello there")), null, phone);
    await save("parked:p:draft-0000000f", parked(box("hellos")), null, phone);
    expect((await read()).drafts).toMatchObject({
      "parked:p:draft-0000000e": { draft: { text: "there" } },
      "parked:p:draft-0000000f": { draft: { text: "hellos" } },
    });
  });

  it("does not take the words of a message in that come after it", async () => {
    const { state } = await save("session:s", box("hello"));
    sent({ key: "session:s", browser: "laptop", try: "m1" });
    const late = await save("session:s", box("hello world"), state, {
      name: "m1",
      message: "hello world",
    });
    expect(late).toMatchObject({ isTaken: false, draft: box("hello") });
    // The page must learn that they were sent, or it would save them under another name.
    expect(late.state.mine).toMatchObject({ sent: ["m1"] });
  });

  it("keeps each parked draft by itself, and the list of them for earlier versions", async () => {
    const parked = (text: string, savedAt: string) => ({ savedAt, draft: box(text) });
    const a = await save(A, parked("first", "2026-12-01"));
    await save(B, parked("second", "2026-12-02"));
    expect((await old())["parked:p"]).toEqual([
      { id: "draft-0000000b", ...parked("second", "2026-12-02") },
      { id: "draft-0000000a", ...parked("first", "2026-12-01") },
    ]);
    await save(A, null, a.state);
    expect((await read()).drafts).toEqual({ [B]: parked("second", "2026-12-02") });
    expect((await old())["parked:p"]).toHaveLength(1);
    const { states } = await read();
    await save(B, parked("second", "2026-12-02"), states[B]!, { name: "m1", message: "second" });
    sent({ key: B, browser: "laptop", try: "m1" });
    expect((await read()).drafts).toEqual({});
    expect(await old()).toEqual({});
  });

  it("begins a new chain where a page of an earlier version wrote", async () => {
    const { state } = await save(CHAT, box("from the laptop"));
    expect((await ann.patch("/api/me/drafts", { drafts: { [CHAT]: box("old") } })).status).toBe(
      204,
    );
    const after = (await read()).states[CHAT]!;
    expect(after).toMatchObject({ number: 1, over: state.chain });
    expect(after.chain).not.toBe(state.chain);
    expect(await save(CHAT, box("more"), state)).toMatchObject({ isTaken: false });
  });

  it("lets such a page's list add and change parked drafts, and remove none", async () => {
    const entry = (id: string, text: string) => ({ id, savedAt: "2026-12-01", draft: { text } });
    const list = (...entries: object[]) =>
      ann.patch("/api/me/drafts", { drafts: { "parked:p": entries } });
    await list(entry("draft-0000000a", "first"), entry("draft-0000000b", "second"));
    const { states } = await read();
    await save(B, null, states[B]!);
    // It has not heard that the second was deleted, nor of the words added to the first.
    await save(A, { savedAt: "2026-12-01", draft: { text: "first and more" } }, states[A]!);
    await list(entry("draft-0000000a", "first"), entry("draft-0000000b", "second"));
    expect((await read()).drafts).toEqual({
      [A]: { savedAt: "2026-12-01", draft: { text: "first and more" } },
    });
    await list();
    expect(Object.keys((await read()).drafts)).toEqual([A]);
  });

  it("takes over what a server of an earlier version did with the list", async () => {
    const entry = (id: string, text: string) => ({ id, savedAt: "2026-12-01", draft: { text } });
    // Today's row, from before the drafts had rows of their own; one entry can't be read.
    ofServer(
      "parked:p",
      JSON.stringify([entry("draft-0000000a", "first"), entry("draft-0000000b", "second"), 7]),
    );
    const before = await read();
    expect(Object.keys(before.drafts)).toEqual([A, B]);
    await save(A, { savedAt: "2026-12-01", draft: { text: "first, on" } }, before.states[A]!);
    const copy = (await old())["parked:p"] as object[];
    expect(copy).toEqual([
      entry("draft-0000000a", "first, on"),
      entry("draft-0000000b", "second"),
      7,
    ]);

    // Back on the earlier version: one deleted, one typed on, one new.
    ofServer(
      "parked:p",
      JSON.stringify([
        entry("draft-0000000c", "third"),
        entry("draft-0000000a", "first, on and on"),
      ]),
    );
    const { drafts } = await read();
    expect(Object.values(drafts).map((value) => (value as { draft: object }).draft)).toEqual([
      { text: "first, on and on" },
      { text: "third" },
    ]);
    row("DELETE FROM user_drafts WHERE draft_key = 'parked:p'");
    expect((await read()).drafts).toEqual({});
  });

  it("keeps the parked drafts that an earlier version has no room for", async () => {
    const key = (i: number) => `parked:p:draft-${String(i).padStart(8, "0")}`;
    const at = (i: number) => `2026-12-01T00:00:${String(59 - i).padStart(2, "0")}`;
    for (let i = 0; i < 55; i += 1)
      await save(key(i), { savedAt: at(i), draft: box(`draft ${i}`) });
    const list = (await old())["parked:p"] as object[];
    expect(list).toHaveLength(55);
    ofServer("parked:p", JSON.stringify(list.slice(1, 50)));
    const { drafts } = await read();
    expect(Object.keys(drafts)).toHaveLength(54);
    expect(drafts[key(0)]).toBeUndefined();
  });

  it("is not stopped by a row that can't be read", async () => {
    await save("session:s", box("fine"));
    ofServer(CHAT, "{broken");
    ofServer("parked:q", "{broken");
    expect((await read()).drafts).toEqual({ "session:s": box("fine") });
    row("UPDATE user_draft_states SET tries_json = '{broken' WHERE draft_key = 'session:s'");
    const { states } = await read();
    const both = await ann.patch("/api/me/drafts", {
      browser: "laptop",
      saves: [
        { key: "session:s", draft: box("fine still"), at: states["session:s"], try: "a" },
        { key: CHAT, draft: box("written anew"), at: null, try: "b" },
      ],
    });
    expect(both.status).toBe(200);
    expect((await read()).drafts).toEqual({
      "session:s": box("fine still"),
      [CHAT]: box("written anew"),
    });
  });

  it("goes on after a server of an earlier version wrote a draft or dropped it", async () => {
    const { state } = await save(CHAT, box("ours"));
    ofServer(CHAT, JSON.stringify(box("theirs")));
    expect(await save(CHAT, box("ours, on"), state)).toMatchObject({ draft: box("theirs") });
    row("DELETE FROM user_drafts WHERE draft_key = ?", CHAT);
    expect((await read()).states[CHAT]).toBeUndefined();
    expect(await save(CHAT, box("ours, on"), state)).toMatchObject({ isTaken: true });
  });
});
