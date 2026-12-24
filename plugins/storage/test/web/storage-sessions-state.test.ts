/**
 * The conversation list behind Clean up old chats and Manage chats
 * (plugins/storage/src/web/storage-sessions-state.ts), driven through the real endpoint wrappers
 * against the fetch fake, which answers as the storage list and the archive batch delete do.
 *
 * - Given the filters, every one rides on the list request, and none that is unset does.
 * - Given a list just read, nothing in it is chosen, and a running row cannot be chosen by hand.
 * - Given chosen conversations deleted, exactly those ids go to the one batch delete, they leave
 *   the list at once, and the list is read again; the rows not chosen stay.
 * - The delete says when the ticked rows were read; one answer adds up what went, what was kept because it
 *   was used since, and what was gone already, over every batch it took.
 * - A tick is about the row as it was then: a chat used after it is kept, whatever was read
 *   meanwhile (another order, another number of days, the list after a delete that broke off), and
 *   the list that shows the row changed shows it unticked. One that didn't change stays ticked, and
 *   goes. Ticked on two lists, each goes with the time of its own.
 * - A server that doesn't say when it read the list is asked to delete nothing.
 * - What is asked about stays as it was when asked, whatever is chosen or listed after; there is
 *   nothing to ask while a list is on its way.
 * - Given a delete the server refuses, the rows stay and the outcome says why, with what an earlier
 *   batch did. Given one that broke off, the outcome counts the ids nobody answered for; they are
 *   no longer chosen, while those never sent are.
 * - Many ids go a few at a time, one request after another; the run counts them, `stop` ends it
 *   after the request on its way, and what was not sent stays chosen.
 * - The outcome is there with the last answer, whatever the list read after it does.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { StorageSessionRow } from "../../src/types";
import {
  ALL_SESSIONS,
  BATCH_MAX,
  OLD_SESSIONS,
  createSessionsStore,
  type SessionsStore,
} from "../../src/web/storage-sessions-state";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
} from "@prismshadow/penguin-web/test-helpers/fetch";

function row(sessionId: string, running = false): StorageSessionRow {
  return {
    sessionId,
    projectId: "p",
    projectName: "Project",
    agentId: "a",
    agentName: "Writer",
    title: sessionId,
    createdAt: "2026-09-01T00:00:00.000Z",
    lastActiveAt: "2026-09-02T00:00:00.000Z",
    archived: true,
    running,
    traceBytes: 1000,
  };
}

/** The fake server's conversations; a delete removes them. */
let rows: StorageSessionRow[];
let refuse = false;
/** The server fails half way: this many of the ids are gone all the same. */
let breaksAfter: number | null = null;
/** How many batch deletes the fake server takes before it refuses. */
let takes = Infinity;
/** How many it answers before one goes without an answer. */
let answers = Infinity;
/** Runs before each batch delete is answered. */
let onDelete: () => void | Promise<void> = () => {};
/** Used since the list was read: the fake server keeps them. */
let used: string[] = [];
const AS_OF = "2026-10-05T12:00:00.000Z";
/** The server's clock, in minutes after AS_OF. */
let clock = 0;
const at = (minutes: number) => new Date(Date.parse(AS_OF) + minutes * 60_000).toISOString();
/** The server is older than `asOf`. */
let old = false;
let fetch: FakeFetch;

function serve() {
  fetch = stubFetch(async (request) => {
    if (request.path === "/api/me/storage/sessions") {
      return json({
        sessions: rows,
        total: rows.length,
        totalBytes: 0,
        truncated: false,
        ...(old ? {} : { asOf: at(clock) }),
      });
    }
    if (request.path === "/api/me/archived-sessions/delete") {
      await onDelete();
      if (answers-- <= 0) throw new TypeError("Failed to fetch");
      if (refuse || takes-- <= 0) return apiError(403, "forbidden");
      const { sessionIds, until } = request.body as { sessionIds: string[]; until: string };
      if (breaksAfter !== null) {
        const went = sessionIds.slice(0, breaksAfter);
        rows = rows.filter((r) => !went.includes(r.sessionId));
        return apiError(500, "internal");
      }
      const kept = sessionIds.filter(
        (id) => used.includes(id) || rows.some((r) => r.sessionId === id && r.lastActiveAt > until),
      );
      const missing = sessionIds.filter((id) => !rows.some((r) => r.sessionId === id));
      const ids = new Set(sessionIds.filter((id) => !kept.includes(id) && !missing.includes(id)));
      rows = rows.filter((r) => !ids.has(r.sessionId));
      return json({ done: ids.size, missing, ...(kept.length > 0 ? { kept } : {}) });
    }
    return apiError(404, "not_found");
  });
}

afterEach(() => {
  refuse = false;
  breaksAfter = null;
  takes = Infinity;
  answers = Infinity;
  onDelete = () => {};
  used = [];
  clock = 0;
  old = false;
});

/** The list read after a delete has landed. */
const settled = (store: SessionsStore) =>
  vi.waitFor(() => expect(store.getState().loading).toBe(false));

describe("the conversation list", () => {
  it("sends every filter that is set, and none that is not", async () => {
    rows = [];
    serve();
    const store = createSessionsStore();
    await store.getState().load({
      agent: { projectId: "p", agentId: "a" },
      listing: "archived",
      olderThanDays: 30,
      sort: "age",
    });
    await store.getState().load(ALL_SESSIONS);
    const [narrow, wide] = fetch.requests.map((r) => Object.fromEntries(r.query));
    expect(narrow).toEqual({
      projectId: "p",
      agentId: "a",
      listing: "archived",
      olderThanDays: "30",
      sort: "age",
    });
    expect(wide).toEqual({ listing: "all", sort: "size" });
  });

  it("chooses nothing by itself, and never a running conversation", async () => {
    rows = [row("idle-1"), row("busy", true), row("idle-2")];
    serve();
    const store = createSessionsStore();
    await store.getState().load(OLD_SESSIONS);
    expect(Object.fromEntries(fetch.requests[0]!.query)).toEqual({
      listing: "all",
      olderThanDays: "30",
      sort: "size",
    });
    expect([...store.getState().selected]).toEqual([]);
    store.getState().setSelected(new Set(["busy", "idle-1"]));
    expect([...store.getState().selected]).toEqual(["idle-1"]);
  });

  it("deletes exactly the chosen ids through the batch delete, and drops them from the list", async () => {
    rows = [row("keep"), row("go-1"), row("go-2")];
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["go-1", "go-2"]));
    expect(await store.getState().remove(store.getState().ask()!)).toEqual({
      deleted: 2,
      kept: 0,
      gone: 0,
      failed: 0,
      unsure: 0,
      left: 0,
    });
    const deletes = fetch.requests.filter((r) => r.path === "/api/me/archived-sessions/delete");
    expect(deletes.map((r) => r.body)).toEqual([{ sessionIds: ["go-1", "go-2"], until: AS_OF }]);
    await settled(store);
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["keep"]);
    expect(store.getState().selected.size).toBe(0);
    // Read again after the delete.
    expect(fetch.requests.filter((r) => r.path === "/api/me/storage/sessions")).toHaveLength(2);
  });

  it("says what was kept because it was used again, and what was gone already", async () => {
    rows = [row("a"), row("b"), row("c")];
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["a", "b", "c"]));
    used = ["b"];
    rows = rows.filter((r) => r.sessionId !== "c");
    expect(await store.getState().remove(store.getState().ask()!)).toEqual({
      deleted: 1,
      kept: 1,
      gone: 1,
      failed: 0,
      unsure: 0,
      left: 0,
    });
    await settled(store);
    // The one kept is listed again, and no longer chosen.
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["b"]);
    expect(store.getState().selected.size).toBe(0);
  });

  /** 500 chats listed and chosen. */
  async function choose500() {
    rows = Array.from({ length: 500 }, (_, i) => row(`s${i}`));
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(rows.map((r) => r.sessionId)));
    return store;
  }
  const deletes = () =>
    fetch.requests
      .filter((r) => r.path === "/api/me/archived-sessions/delete")
      .map((r) => (r.body as { sessionIds: string[] }).sessionIds);

  it("sends 500 chats a few at a time, and counts them on the way", async () => {
    const store = await choose500();
    const counted: number[] = [];
    let under = 0;
    onDelete = async () => {
      expect(++under).toBe(1);
      counted.push(store.getState().run!.done);
      await Promise.resolve();
      under -= 1;
    };
    const outcome = await store.getState().remove(store.getState().ask()!);
    expect(outcome).toMatchObject({ deleted: 500, unsure: 0, left: 0 });
    expect(deletes()).toHaveLength(500 / BATCH_MAX);
    expect(new Set(deletes().flat()).size).toBe(500);
    expect(counted).toEqual(deletes().map((_, i) => i * BATCH_MAX));
    expect(store.getState().run).toBeNull();
  });

  it("stops after the request on its way, and keeps the rest chosen", async () => {
    const store = await choose500();
    onDelete = () => {
      if (deletes().length === 3) store.getState().stop();
    };
    const outcome = await store.getState().remove(store.getState().ask()!);
    const went = 3 * BATCH_MAX;
    expect(outcome).toMatchObject({ deleted: went, unsure: 0, left: 500 - went });
    expect(outcome.failure).toBeUndefined();
    expect(deletes()).toHaveLength(3);
    expect(store.getState().selected.size).toBe(500 - went);
    expect(rows).toHaveLength(500 - went);
  });

  it("ends at a request without an answer, and unticks what it named", async () => {
    const store = await choose500();
    answers = 1;
    const outcome = await store.getState().remove(store.getState().ask()!);
    expect(outcome).toMatchObject({
      deleted: BATCH_MAX,
      unsure: BATCH_MAX,
      left: 500 - 2 * BATCH_MAX,
      failure: { reason: expect.any(String) },
    });
    const { selected } = store.getState();
    expect(selected.size).toBe(500 - 2 * BATCH_MAX);
    expect(deletes()[1]!.some((id) => selected.has(id))).toBe(false);
  });

  it("says what an earlier batch deleted when a later one is refused", async () => {
    const store = await choose500();
    takes = 1;
    expect(await store.getState().remove(store.getState().ask()!)).toMatchObject({
      deleted: BATCH_MAX,
      unsure: 0,
      left: 500 - BATCH_MAX,
      failure: { reason: expect.any(String) },
    });
    expect(store.getState().selected.size).toBe(500 - BATCH_MAX);
  });

  it("ends with the last answer, without waiting for the list", async () => {
    const store = await choose500();
    let ended = false;
    const removing = store
      .getState()
      .remove({ ids: ["s0"], bytes: 1000, until: new Map([["s0", AS_OF]]) })
      .then(() => (ended = store.getState().loading));
    await removing;
    expect(ended).toBe(true);
  });

  it("keeps the rows and says why when the server refuses the delete", async () => {
    rows = [row("a"), row("b")];
    serve();
    refuse = true;
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["a"]));
    expect(await store.getState().remove(store.getState().ask()!)).toMatchObject({
      deleted: 0,
      unsure: 0,
      left: 1,
      failure: { reason: expect.any(String) },
    });
    await settled(store);
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["a", "b"]);
    expect([...store.getState().selected]).toEqual(["a"]);
  });

  it("says that some may be gone when the server broke off half way", async () => {
    rows = [row("a"), row("b"), row("c")];
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["a", "b", "c"]));
    breaksAfter = 2;
    expect(await store.getState().remove(store.getState().ask()!)).toMatchObject({
      deleted: 0,
      unsure: 3,
      left: 0,
    });
    await settled(store);
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["c"]);
  });

  it("deletes what was asked about, and asks nothing while a list is on its way", async () => {
    rows = [row("a"), row("b"), row("c")];
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    expect(store.getState().ask()).toBeNull();
    store.getState().setSelected(new Set(["a", "b"]));
    const asked = store.getState().ask()!;
    expect(asked).toEqual({
      ids: ["a", "b"],
      bytes: 2000,
      until: new Map([
        ["a", AS_OF],
        ["b", AS_OF],
      ]),
    });
    const reading = store.getState().load(OLD_SESSIONS);
    expect(store.getState().ask()).toBeNull();
    await reading;
    store.getState().setSelected(new Set(["c"]));
    expect((await store.getState().remove(asked)).deleted).toBe(2);
    expect(rows.map((r) => r.sessionId)).toEqual(["c"]);
  });

  describe("a chat used after it was ticked", () => {
    /** `quiet` and `used` ticked; `used` has a new message, and time goes on. */
    async function tickedThenUsed() {
      rows = [row("quiet"), row("used")];
      serve();
      const store = createSessionsStore();
      await store.getState().load(ALL_SESSIONS);
      store.getState().setSelected(new Set(["quiet", "used"]));
      rows = rows.map((r) => (r.sessionId === "used" ? { ...r, lastActiveAt: at(5) } : r));
      clock = 10;
      return store;
    }
    const left = () => rows.map((r) => r.sessionId);

    for (const [name, filters] of [
      ["the order", { ...ALL_SESSIONS, sort: "age" }],
      ["the number of days", OLD_SESSIONS],
    ] as const) {
      it(`is unticked when ${name} changes, and stays`, async () => {
        const store = await tickedThenUsed();
        await store.getState().load(filters);
        expect([...store.getState().selected]).toEqual(["quiet"]);
        await store.getState().remove(store.getState().ask()!);
        expect(left()).toEqual(["used"]);
      });
    }

    it("stays when the first delete broke off and Delete is pressed again", async () => {
      const store = await tickedThenUsed();
      // Refused before anything was done: what was ticked is still ticked.
      takes = 0;
      const asked = store.getState().ask()!;
      expect((await store.getState().remove(asked)).left).toBe(2);
      takes = Infinity;
      await settled(store);
      await store.getState().remove(store.getState().ask()!);
      expect(left()).toEqual(["used"]);
      await settled(store);
      // The question asked before is as old as its ticks.
      await store.getState().remove(asked);
      expect(left()).toEqual(["used"]);
    });

    it("is unticked when it was archived or restored meanwhile", async () => {
      const store = await tickedThenUsed();
      rows = [row("quiet"), { ...row("used"), archived: false }];
      await store.getState().load(ALL_SESSIONS);
      expect([...store.getState().selected]).toEqual(["quiet"]);
    });

    it("goes when it is ticked again as it is now, each with the time of its own tick", async () => {
      const store = await tickedThenUsed();
      await store.getState().load(ALL_SESSIONS);
      store.getState().setSelected(new Set(["quiet", "used"]));
      await store.getState().remove(store.getState().ask()!);
      expect(left()).toEqual([]);
      const sent = fetch.requests.filter((r) => r.path === "/api/me/archived-sessions/delete");
      expect(sent.map((r) => r.body)).toEqual([
        { sessionIds: ["quiet"], until: AS_OF },
        { sessionIds: ["used"], until: at(10) },
      ]);
    });

    it("goes when the row that was ticked already told of it", async () => {
      rows = [{ ...row("busy"), lastActiveAt: at(1) }];
      serve();
      const store = createSessionsStore();
      await store.getState().load(ALL_SESSIONS);
      store.getState().setSelected(new Set(["busy"]));
      await store.getState().remove(store.getState().ask()!);
      expect(left()).toEqual([]);
    });
  });

  it("asks a server that doesn't say when it read the list to delete nothing", async () => {
    rows = [row("a")];
    old = true;
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["a"]));
    expect(store.getState().ask()).toBeNull();
  });
});
