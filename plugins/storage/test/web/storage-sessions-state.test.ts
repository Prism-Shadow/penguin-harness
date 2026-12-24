/**
 * The conversation list behind Clean up old chats and Manage chats
 * (plugins/storage/src/web/storage-sessions-state.ts), driven through the real endpoint wrappers
 * against the fetch fake, which answers as the storage list and the archive batch delete do.
 *
 * - Given the filters, every one rides on the list request, and none that is unset does.
 * - Given a list that opens with everything chosen, every row is chosen but a running one; and a
 *   running row cannot be chosen by hand either.
 * - Given chosen conversations deleted, exactly those ids go to the one batch delete with the time
 *   the ticked rows were read, they leave the list at once, and the list is read again; the rows
 *   not chosen stay.
 * - A tick is about the row as it was then: a chat used after it is kept, whatever was read
 *   meanwhile (another order, another number of days, the list after a delete that broke off), and
 *   the list that shows the row changed shows it unticked. One that didn't change stays ticked, and
 *   goes. Ticked on two lists, each goes with the time of its own.
 * - A server that doesn't say when it read the list is asked to delete nothing.
 * - Given a delete the server refuses, the rows stay and the failure is reported; one without an
 *   answer is reported as one that may still go on.
 */
// The face's host first: the page calls the app's `apiFetch` and toasts through it.
import "@prismshadow/penguin-web/test/plugin-host";
import { afterEach, describe, expect, it } from "vitest";
import type { StorageSessionRow } from "../../src/types";
import {
  ALL_SESSIONS,
  OLD_SESSIONS,
  createSessionsStore,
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
/** The delete gets no answer. */
let breaks = false;
const AS_OF = "2026-10-05T12:00:00.000Z";
/** The server's clock, in minutes after AS_OF. */
let clock = 0;
const at = (minutes: number) => new Date(Date.parse(AS_OF) + minutes * 60_000).toISOString();
/** The server is older than `asOf`. */
let old = false;
let fetch: FakeFetch;

function serve() {
  fetch = stubFetch((request) => {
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
      if (refuse) return apiError(403, "forbidden");
      if (breaks) throw new TypeError("Failed to fetch");
      const { sessionIds, until } = request.body as { sessionIds: string[]; until: string };
      const goes = (r: StorageSessionRow) =>
        sessionIds.includes(r.sessionId) && r.lastActiveAt <= until;
      const kept = rows.filter((r) => sessionIds.includes(r.sessionId) && !goes(r));
      rows = rows.filter((r) => !goes(r));
      return json({
        done: sessionIds.length - kept.length,
        missing: [],
        ...(kept.length > 0 ? { kept: kept.map((r) => r.sessionId) } : {}),
      });
    }
    return apiError(404, "not_found");
  });
}

afterEach(() => {
  refuse = false;
  breaks = false;
  clock = 0;
  old = false;
});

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

  it("never chooses a running conversation, opened with everything chosen or by hand", async () => {
    rows = [row("idle-1"), row("busy", true), row("idle-2")];
    serve();
    const store = createSessionsStore();
    await store.getState().load(OLD_SESSIONS, { chooseAll: true });
    expect([...store.getState().selected].sort()).toEqual(["idle-1", "idle-2"]);
    store.getState().setSelected(new Set(["busy", "idle-1"]));
    expect([...store.getState().selected]).toEqual(["idle-1"]);
  });

  it("deletes exactly the chosen ids through the batch delete, and drops them from the list", async () => {
    rows = [row("keep"), row("go-1"), row("go-2")];
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["go-1", "go-2"]));
    expect(await store.getState().remove()).toEqual({ deleted: 2, kept: 0 });
    const deletes = fetch.requests.filter((r) => r.path === "/api/me/archived-sessions/delete");
    expect(deletes.map((r) => r.body)).toEqual([{ sessionIds: ["go-1", "go-2"], until: AS_OF }]);
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["keep"]);
    expect(store.getState().selected.size).toBe(0);
    // Read again after the delete.
    expect(fetch.requests.filter((r) => r.path === "/api/me/storage/sessions")).toHaveLength(2);
  });

  it("keeps the rows and reports the failure when the server refuses the delete", async () => {
    rows = [row("a"), row("b")];
    serve();
    refuse = true;
    const errors: boolean[] = [];
    const store = createSessionsStore((_message, _err, mayGoOn) => errors.push(mayGoOn));
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["a"]));
    expect(await store.getState().remove()).toBeNull();
    expect(errors).toEqual([false]);
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["a", "b"]);
    expect([...store.getState().selected]).toEqual(["a"]);
  });

  describe("a chat used after it was ticked", () => {
    /** `quiet` and `used` ticked as Clean up old chats opens; `used` has a new message, and time goes on. */
    async function tickedThenUsed(onError?: Parameters<typeof createSessionsStore>[0]) {
      rows = [row("quiet"), row("used")];
      serve();
      const store = createSessionsStore(onError);
      await store.getState().load(OLD_SESSIONS, { chooseAll: true });
      expect(store.getState().selected.size).toBe(2);
      rows = rows.map((r) => (r.sessionId === "used" ? { ...r, lastActiveAt: at(5) } : r));
      clock = 10;
      return store;
    }
    const left = () => rows.map((r) => r.sessionId);

    for (const [name, filters] of [
      ["the order", { ...OLD_SESSIONS, sort: "age" }],
      ["the number of days", { ...OLD_SESSIONS, olderThanDays: 60 }],
    ] as const) {
      it(`is unticked when ${name} changes, and stays`, async () => {
        const store = await tickedThenUsed();
        await store.getState().load(filters);
        expect([...store.getState().selected]).toEqual(["quiet"]);
        expect(await store.getState().remove()).toEqual({ deleted: 1, kept: 0 });
        expect(left()).toEqual(["used"]);
      });
    }

    it("stays when nothing was read again", async () => {
      const store = await tickedThenUsed();
      expect(await store.getState().remove()).toEqual({ deleted: 1, kept: 1 });
      expect(left()).toEqual(["used"]);
    });

    it("stays when the first delete broke off and Delete is pressed again", async () => {
      const mayGoOn: boolean[] = [];
      const store = await tickedThenUsed((_message, _err, may) => mayGoOn.push(may));
      breaks = true;
      expect(await store.getState().remove()).toBeNull();
      expect(mayGoOn).toEqual([true]);
      breaks = false;
      expect([...store.getState().selected]).toEqual(["quiet"]);
      await store.getState().remove();
      expect(left()).toEqual(["used"]);
    });

    it("goes when it is ticked again as it is now, each with the time of its own tick", async () => {
      const store = await tickedThenUsed();
      await store.getState().load(OLD_SESSIONS);
      store.getState().setSelected(new Set(["quiet", "used"]));
      await store.getState().remove();
      expect(left()).toEqual([]);
      const sent = fetch.requests.filter((r) => r.path === "/api/me/archived-sessions/delete");
      expect(sent.map((r) => r.body)).toEqual([
        { sessionIds: ["quiet"], until: AS_OF },
        { sessionIds: ["used"], until: at(10) },
      ]);
    });
  });

  it("asks a server that doesn't say when it read the list to delete nothing", async () => {
    rows = [row("a")];
    old = true;
    serve();
    const store = createSessionsStore();
    await store.getState().load(OLD_SESSIONS, { chooseAll: true });
    expect(await store.getState().remove()).toBeNull();
    expect(fetch.requests.map((r) => r.path)).toEqual(["/api/me/storage/sessions"]);
  });
});
