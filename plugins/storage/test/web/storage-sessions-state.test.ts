/**
 * The conversation list behind Clean up old chats and Manage chats
 * (plugins/storage/src/web/storage-sessions-state.ts), driven through the real endpoint wrappers
 * against the fetch fake, which answers as the storage list and the archive batch delete do.
 *
 * - Given the filters, every one rides on the list request, and none that is unset does.
 * - Given a list just read, nothing in it is chosen, and a running row cannot be chosen by hand.
 * - Given chosen conversations deleted, exactly those ids go to the one batch delete, they leave
 *   the list at once, and the list is read again; the rows not chosen stay.
 * - The delete says when the list was read; one answer adds up what went, what was kept because it
 *   was used since, and what was gone already, over every batch it took.
 * - Given a delete the server refuses, the rows stay and the outcome says why, with what an earlier
 *   batch did.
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
/** How many batch deletes the fake server takes before it refuses. */
let takes = Infinity;
/** Used since the list was read: the fake server keeps them. */
let used: string[] = [];
const AS_OF = "2026-10-05T12:00:00.000Z";
let fetch: FakeFetch;

function serve() {
  fetch = stubFetch((request) => {
    if (request.path === "/api/me/storage/sessions") {
      return json({
        sessions: rows,
        total: rows.length,
        totalBytes: 0,
        truncated: false,
        asOf: AS_OF,
      });
    }
    if (request.path === "/api/me/archived-sessions/delete") {
      if (refuse || takes-- <= 0) return apiError(403, "forbidden");
      const { sessionIds } = request.body as { sessionIds: string[] };
      const kept = sessionIds.filter((id) => used.includes(id));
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
  takes = Infinity;
  used = [];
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
    expect(await store.getState().remove()).toEqual({ deleted: 2, kept: 0, gone: 0 });
    const deletes = fetch.requests.filter((r) => r.path === "/api/me/archived-sessions/delete");
    expect(deletes.map((r) => r.body)).toEqual([{ sessionIds: ["go-1", "go-2"], until: AS_OF }]);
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
    expect(await store.getState().remove()).toEqual({ deleted: 1, kept: 1, gone: 1 });
    // The one kept is listed again, and no longer chosen.
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["b"]);
    expect(store.getState().selected.size).toBe(0);
  });

  it("says what an earlier batch deleted when a later one fails", async () => {
    rows = Array.from({ length: 501 }, (_, i) => row(`s${i}`));
    serve();
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(rows.map((r) => r.sessionId)));
    takes = 1;
    const outcome = await store.getState().remove();
    expect(outcome).toMatchObject({ kept: 0, gone: 0, failure: { reason: expect.any(String) } });
    expect(outcome!.deleted).toBeGreaterThan(0);
    expect(outcome!.deleted).toBe(501 - rows.length);
  });

  it("keeps the rows and says why when the server refuses the delete", async () => {
    rows = [row("a"), row("b")];
    serve();
    refuse = true;
    const store = createSessionsStore();
    await store.getState().load(ALL_SESSIONS);
    store.getState().setSelected(new Set(["a"]));
    expect(await store.getState().remove()).toMatchObject({
      deleted: 0,
      failure: { reason: expect.any(String) },
    });
    expect(store.getState().list?.sessions.map((r) => r.sessionId)).toEqual(["a", "b"]);
    expect([...store.getState().selected]).toEqual(["a"]);
  });
});
