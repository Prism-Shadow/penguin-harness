/**
 * The archive page's state (features/settings/archived-sessions-state.ts), driven through the
 * real endpoint wrappers against the fetch fake, which answers as the four routes do.
 *
 * - Given archived Sessions in several groups, the groups load first, then each shown group's
 *   first ten rows; twenty groups show, and "more groups" loads the next ones' rows.
 * - Given a group of more than ten, the next page is read below the last row of the page shown,
 *   and a page already read turns with no request.
 * - Given the next page on its way, the page shown stays and the pager waits until it lands; a
 *   second press meanwhile reads nothing more.
 * - Given a page turned while the group reads itself again, the turn waits for that read and
 *   continues below what it brought; the read itself changes nothing shown until it lands.
 * - Given a group turned past what one request may ask for, reading it again reaches its page
 *   in more than one request, none above the route's cap.
 * - Given a new query or filter, the page starts over (no rows, every group on its first page,
 *   no choice), and the filters ride on every request.
 * - Given rows chosen across groups, unarchiving them takes them off the page at once, then
 *   reads the counts and every shown group again, keeping each group's page.
 * - Given rows chosen on two pages of a group, they stay chosen through page turns and a read
 *   again, and one action takes both.
 * - Given an action that empties the page shown, the group falls back at once to the last page
 *   that has rows, before the page reads itself again, and its page count follows its count.
 * - Given Select all on a group, every Session of it is chosen, loaded or not, and the action
 *   names the group through a filter carrying the current query and the time its count was read
 *   at — the time of the Select all, even when the page has read itself again since.
 * - Given an action on a whole group, the page waits for its answer far longer than for any other
 *   call: the server goes through the group one by one, and giving up would report a failure while
 *   it goes on.
 * - Given a row picked and used after that, a delete leaves it, whatever the page has read since:
 *   it goes out with the time its row was read, a read that shows it changed unticks it, and what
 *   the server kept is reported and stays on the page. A delete without an answer is reported as
 *   one that may still go on; one the server refused is not.
 * - Given a question about the selection, and rows used, unarchived or deleted elsewhere while it is
 *   open, the delete leaves them alone, unticked, and says what became of each one it asked about.
 * - Given a row unticked after Select all, the rest stay chosen and the action leaves that row
 *   out; Deselect all shows once every Session of the group is chosen, picked one by one or not.
 * - Given a row's own button acting on a row of a group chosen whole, the selection counts that
 *   row out.
 * - Given many Sessions to delete, one by one or a group whole, they go a few per request, so each
 *   is answered in time.
 * - Given an action the server refuses, the rows stay and the failure is reported.
 * - Given a burst of user-channel events about the archive, the page reads itself again once;
 *   an event about something else does nothing.
 * - Given a run starting or settling on a row the page holds, the row's run state changes where
 *   it stands, with nothing read again.
 * - Given a machine's groups beside this server's, each group's rows are read from the server it
 *   is on, and a machine that could not be read is named. This server's groups are read first and
 *   are on the page while the machines' answer is still out; the machines' join when it lands.
 * - Given rows on a machine, a row's own button, a selection spanning both servers and a whole
 *   group each act on the server the rows are on — the whole group pinned to the machine's own
 *   count time — and never on the other.
 * - Given a machine's own archive event or run state, relayed by this server, the page reads
 *   itself again or redraws the row, as for this server's.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ArchivedSessionGroup,
  ServerEvent,
  SessionInfo,
} from "@prismshadow/penguin-server/api";
import {
  ARCHIVE_GROUP_PAGE,
  ARCHIVE_REFRESH_DELAY_MS,
  DELETE_BATCH,
  createArchiveStore,
  groupKey,
  rowTime,
  isChosen,
  runningPicks,
  selectedCount,
  shownGroups,
  shownRows,
  wholeGroupChosen,
  type ArchiveFilters,
} from "@prismshadow/penguin-library-setting/web/archived-sessions-state";
import { sessionWork } from "@prismshadow/penguin-web/internal";
import { pageCountOf } from "@prismshadow/penguin-library-setting/web/archived-sessions-paging";
import { apiSocket } from "@prismshadow/penguin-web/test/socket-stand-in";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
  type FetchRequest,
} from "@prismshadow/penguin-web/test-helpers/fetch";

const ALL: ArchiveFilters = { q: "", source: null, projectId: null };

/** The server's archived rows. */
let rows: SessionInfo[];
/** Rows that live on a machine, by session id → machine id; the rest are this server's. */
let onMachine: Map<string, string>;
/** The machines the fake server could not read, by alias. */
let unreachable: string[];
/** The time the machine says it took its counts at. */
const MACHINE_AS_OF = "2026-10-11T09:59:30.000Z";
const MACHINE = "QS7J4YVgSovi-Z2c";
let fetch: FakeFetch;
/** An action the server refuses, when set. */
let refuse = false;
/** The time the fake server says it took the counts at (the groups' `asOf`). */
let asOf = "2026-10-11T10:00:00.000Z";

function row(sessionId: string, workspace: string, minute: number, title = sessionId): SessionInfo {
  const at = new Date(Date.UTC(2026, 9, 11, 9, minute)).toISOString();
  return {
    sessionId,
    projectId: "p",
    agentId: "a1",
    provider: "anthropic",
    modelId: "claude-sonnet-4",
    workspace,
    approvalMode: "allow-all",
    sandbox: { mode: "danger-full-access", network: "open" },
    title,
    source: "cli",
    createdAt: at,
    lastActiveAt: at,
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: true,
  };
}

/** The routes' activity order: last activity first, ties by id, both by code point. */
const newestFirst = (
  a: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
  b: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
) =>
  a.lastActiveAt !== b.lastActiveAt
    ? a.lastActiveAt > b.lastActiveAt
      ? -1
      : 1
    : a.sessionId > b.sessionId
      ? -1
      : a.sessionId < b.sessionId
        ? 1
        : 0;

/** The rows a query (or a batch's filter) matches on one server (`machine` null: this one), newest first. */
function matching(
  params: { get(name: string): string | null },
  machine: string | null = null,
): SessionInfo[] {
  const q = (params.get("q") ?? "").toLowerCase();
  const workspace = params.get("workspace");
  return rows
    .filter((s) => (onMachine.get(s.sessionId) ?? null) === machine)
    .filter((s) => q === "" || (s.title ?? "").toLowerCase().includes(q))
    .filter((s) => workspace === null || s.workspace === workspace)
    .sort(newestFirst);
}

function serve(request: FetchRequest): Response {
  if (request.path === "/api/me/archived-sessions/groups") {
    const servers = request.query.get("servers");
    const groups = new Map<string, ArchivedSessionGroup>();
    const asked =
      servers === "here" ? [null] : servers === "machines" ? [MACHINE] : [null, MACHINE];
    for (const machine of asked) {
      for (const s of matching(request.query, machine)) {
        const key = `${machine}:${s.workspace}`;
        const g = groups.get(key);
        if (g) g.count += 1;
        else {
          groups.set(key, {
            projectId: "p",
            projectName: "Project",
            workspace: s.workspace,
            count: 1,
            latest: s.lastActiveAt,
            ...(machine === null
              ? {}
              : { machineId: machine, machineAlias: "box", asOf: MACHINE_AS_OF }),
          });
        }
      }
    }
    const list = [...groups.values()];
    return json({
      groups: list,
      total: list.reduce((n, g) => n + g.count, 0),
      asOf,
      ...(unreachable.length > 0 && servers !== "here"
        ? { unreachable: unreachable.map((alias) => ({ machineId: `id-${alias}`, alias })) }
        : {}),
    });
  }
  if (request.path === "/api/me/archived-sessions") {
    const before = request.query.get("before");
    let list = matching(request.query, request.query.get("machineId"));
    if (before !== null) {
      const comma = before.indexOf(",");
      const cursor = { lastActiveAt: before.slice(0, comma), sessionId: before.slice(comma + 1) };
      list = list.filter((s) => newestFirst(s, cursor) > 0);
    }
    const limit = Number(request.query.get("limit"));
    return json({ sessions: list.slice(0, limit), hasMore: list.length > limit });
  }
  if (request.path.startsWith("/api/me/archived-sessions/")) {
    if (refuse) return apiError(500, "internal");
    const body = request.body as {
      sessionIds?: string[];
      filter?: Record<string, unknown>;
      machineId?: string;
      until?: string;
    };
    const machine = body.machineId ?? null;
    // The filter's query part matches as the listing does; its rows left out stay.
    const exclude = (body.filter?.exclude as string[] | undefined) ?? [];
    const query = new URLSearchParams();
    for (const name of ["q", "source", "projectId", "workspace"]) {
      const value = body.filter?.[name];
      if (typeof value === "string") query.set(name, value);
    }
    // A batch acts on the server it names, and on nothing of another's.
    const ids = (
      body.sessionIds ??
      matching(query, machine)
        .map((s) => s.sessionId)
        .filter((id) => !exclude.includes(id))
    ).filter((id) => (onMachine.get(id) ?? null) === machine);
    const { until } = body;
    const kept = rows
      .filter((s) => ids.includes(s.sessionId) && until !== undefined && s.lastActiveAt > until)
      .map((s) => s.sessionId);
    // A whole group's delete stops at its limit and says that more is left.
    const limit = (body.filter?.limit as number | undefined) ?? Infinity;
    const held = new Set(rows.map((s) => s.sessionId));
    const free = ids.filter((id) => held.has(id) && !kept.includes(id));
    const went = free.slice(0, limit);
    rows = rows.filter((s) => !went.includes(s.sessionId));
    return json({
      done: went.length,
      missing: ids.filter((id) => !held.has(id)),
      ...(free.length > went.length ? { more: true } : {}),
      ...(kept.length > 0 ? { kept } : {}),
    });
  }
  return apiError(404, "not_found");
}

beforeEach(() => {
  rows = [];
  onMachine = new Map();
  unreachable = [];
  refuse = false;
  asOf = "2026-10-11T10:00:00.000Z";
  fetch = stubFetch(serve);
});
afterEach(() => vi.useRealTimers());

/** `n` rows in `workspace`, newest first by their index. */
const run = (prefix: string, workspace: string, n: number, from = 0) =>
  Array.from({ length: n }, (_, i) =>
    row(`${prefix}-${String(i).padStart(2, "0")}`, workspace, from + n - i),
  );

const shownIds = (
  store: ReturnType<typeof createArchiveStore>,
  workspace: string,
  machineId?: string,
) =>
  shownRows(
    store
      .getState()
      .rows.get(groupKey({ projectId: "p", workspace, ...(machineId ? { machineId } : {}) })),
  ).map((s) => s.sessionId);

/** `n` rows in `workspace` on the machine, newest first by their index. */
const machineRun = (prefix: string, workspace: string, n: number, from = 0) =>
  run(prefix, workspace, n, from).map((s) => {
    onMachine.set(s.sessionId, MACHINE);
    return s;
  });

const ids = (list: SessionInfo[]) => list.map((s) => s.sessionId);
/** The group pages this server's listing was asked for, oldest first. */
const rowReads = () => fetch.requests.filter((r) => r.path === "/api/me/archived-sessions");
/** A gate a fake answer waits on, and the call that opens it. */
const gate = () => {
  let open!: () => void;
  const shut = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { shut, open };
};

const paths = () => fetch.requests.map((r) => r.path);
/** Which side each read of the groups asked: this server's (`here`) or the machines'. */
const groupReads = () =>
  fetch.requests.filter((r) => r.path.endsWith("/groups")).map((r) => r.query.get("servers"));

describe("the archive page", () => {
  it("reads the groups first, then each shown group's first ten rows", async () => {
    rows = [...run("a", "/a", 12, 100), ...run("b", "/b", 3)];
    const store = createArchiveStore();
    await store.getState().load(ALL);
    // This server's groups, then their rows; the machines' groups after those.
    expect(fetch.requests.map((r) => r.query.get("servers") ?? r.path)).toEqual([
      "here",
      "/api/me/archived-sessions",
      "/api/me/archived-sessions",
      "machines",
    ]);
    expect(shownGroups(store.getState()).map((g) => g.workspace)).toEqual(["/a", "/b"]);
    expect(shownIds(store, "/a")).toEqual(rows.slice(0, 10).map((s) => s.sessionId));
    expect(shownIds(store, "/b")).toHaveLength(3);
  });

  it("reads the next page below the last row of the page shown, and turns to a page read before with no request", async () => {
    rows = run("a", "/a", 25);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const key = groupKey({ projectId: "p", workspace: "/a" });
    fetch.requests.length = 0;
    await store.getState().turnPage(key, 1);
    // The next page continues below the tenth row.
    expect(fetch.requests).toHaveLength(1);
    const tenth = rows[9]!;
    expect(fetch.requests[0]!.query.get("before")).toBe(`${tenth.lastActiveAt},${tenth.sessionId}`);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(10, 20)));
    // Back, and forward again: both pages are held.
    fetch.requests.length = 0;
    await store.getState().turnPage(key, 0);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(0, 10)));
    await store.getState().turnPage(key, 1);
    expect(fetch.requests).toEqual([]);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(10, 20)));
    // The last page holds what is left.
    await store.getState().turnPage(key, 2);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(20)));
  });

  it("keeps the page shown, with the pager waiting, until the next page lands", async () => {
    rows = run("a", "/a", 15);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const key = groupKey({ projectId: "p", workspace: "/a" });
    const next = gate();
    fetch.answer(async (request) => {
      if (request.query.has("before")) await next.shut;
      return serve(request);
    });
    fetch.requests.length = 0;
    const turned = store.getState().turnPage(key, 1);
    await vi.waitFor(() => expect(rowReads()).toHaveLength(1));
    expect(store.getState().rows.get(key)!.turning).toBe(true);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(0, 10)));
    // A second press while it waits reads nothing more.
    await store.getState().turnPage(key, 1);
    expect(rowReads()).toHaveLength(1);

    next.open();
    await turned;
    expect(store.getState().rows.get(key)!.turning).toBe(false);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(10)));
  });

  it("turns a page only once the group's read in flight lands, continuing below what it brought", async () => {
    rows = run("a", "/a", 25);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const key = groupKey({ projectId: "p", workspace: "/a" });
    const before = ids(rows.slice(0, 10));
    const top = gate();
    fetch.answer(async (request) => {
      if (request.path === "/api/me/archived-sessions" && !request.query.has("before")) {
        await top.shut;
      }
      return serve(request);
    });
    // Elsewhere, the group's newest Session leaves the archive; the page reads itself again.
    rows = rows.slice(1);
    fetch.requests.length = 0;
    const refreshed = store.getState().refresh();
    await vi.waitFor(() => expect(rowReads()).toHaveLength(1));
    // While it reads, nothing shown changes and the pager stays open.
    expect(shownIds(store, "/a")).toEqual(before);
    expect(store.getState().rows.get(key)!.turning).toBe(false);

    const turned = store.getState().turnPage(key, 1);
    top.open();
    await Promise.all([refreshed, turned]);
    // The second page starts right below the first as read again: nothing skipped, nothing twice.
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(10, 20)));
  });

  it("reads a group turned past one request's reach again as far as its page, in requests the route accepts", async () => {
    rows = run("a", "/a", 115);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const key = groupKey({ projectId: "p", workspace: "/a" });
    for (let page = 1; page <= 11; page++) await store.getState().turnPage(key, page);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(110)));
    rows = rows.slice(1);
    fetch.requests.length = 0;
    await store.getState().refresh();
    expect(rowReads().length).toBeGreaterThan(1);
    for (const read of rowReads()) expect(Number(read.query.get("limit"))).toBeLessThanOrEqual(100);
    expect(store.getState().rows.get(key)!.page).toBe(11);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(110)));
  });

  it("shows twenty groups, and loads the next ones' rows when more groups are shown", async () => {
    rows = Array.from({ length: ARCHIVE_GROUP_PAGE + 3 }, (_, i) =>
      row(`s-${i}`, `/w${String(i).padStart(2, "0")}`, i),
    );
    const store = createArchiveStore();
    await store.getState().load(ALL);
    expect(shownGroups(store.getState())).toHaveLength(ARCHIVE_GROUP_PAGE);
    expect(store.getState().rows.size).toBe(ARCHIVE_GROUP_PAGE);
    await store.getState().showMoreGroups();
    expect(shownGroups(store.getState())).toHaveLength(ARCHIVE_GROUP_PAGE + 3);
    expect(store.getState().rows.size).toBe(ARCHIVE_GROUP_PAGE + 3);
  });

  it("starts over on a new query, every group on its first page, carrying the filters on every request", async () => {
    rows = [...run("a", "/a", 12, 100), row("deploy-docs", "/b", 1, "Deploy the docs")];
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const key = groupKey({ projectId: "p", workspace: "/a" });
    store.getState().toggle(key, "a-00");
    await store.getState().turnPage(key, 1);
    fetch.requests.length = 0;
    await store.getState().load({ q: "a-", source: "cli", projectId: "p" });
    expect(selectedCount(store.getState())).toBe(0);
    expect(shownGroups(store.getState()).map((g) => g.workspace)).toEqual(["/a"]);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(0, 10)));
    for (const request of fetch.requests) {
      expect(request.query.get("q")).toBe("a-");
      expect(request.query.get("source")).toBe("cli");
      expect(request.query.get("projectId")).toBe("p");
    }
  });

  it("takes unarchived rows off at once, then reads the counts and the groups again, keeping each group's page", async () => {
    rows = [...run("a", "/a", 25, 100), ...run("b", "/b", 2)];
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const a = groupKey({ projectId: "p", workspace: "/a" });
    store.getState().toggle(a, "a-00");
    store.getState().toggle(groupKey({ projectId: "p", workspace: "/b" }), "b-01");
    await store.getState().turnPage(a, 1);
    fetch.requests.length = 0;
    const ok = await store.getState().unarchive({ kind: "selection" });
    expect(ok).toBe(true);
    expect(fetch.requests[0]!.body).toEqual({ sessionIds: ["a-00", "b-01"] });
    expect(selectedCount(store.getState())).toBe(0);
    // Read again: the counts, then each group on the page it stood on.
    expect(store.getState().groups?.map((g) => [g.workspace, g.count])).toEqual([
      ["/a", 24],
      ["/b", 1],
    ]);
    expect(shownIds(store, "/a")).toEqual(
      ids(rows.filter((s) => s.workspace === "/a").slice(10, 20)),
    );
    expect(shownIds(store, "/b")).toEqual(["b-00"]);
  });

  it("keeps rows chosen on two pages of a group through page turns and a read again, and acts on both", async () => {
    rows = run("a", "/a", 15);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const a = groupKey({ projectId: "p", workspace: "/a" });
    store.getState().toggle(a, "a-02");
    await store.getState().turnPage(a, 1);
    store.getState().toggle(a, "a-12");
    await store.getState().turnPage(a, 0);
    await store.getState().refresh();
    expect(isChosen(store.getState(), a, "a-02")).toBe(true);
    expect(isChosen(store.getState(), a, "a-12")).toBe(true);
    expect(selectedCount(store.getState())).toBe(2);
    fetch.requests.length = 0;
    await store.getState().unarchive({ kind: "selection" });
    expect(fetch.requests[0]!.body).toEqual({ sessionIds: ["a-02", "a-12"] });
    expect(rows).toHaveLength(13);
  });

  it("falls back to the last page with rows once an action empties the page shown, its page count following its count", async () => {
    rows = run("a", "/a", 21);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const a = groupKey({ projectId: "p", workspace: "/a" });
    const pages = () => {
      const group = store.getState().groups!.find((g) => groupKey(g) === a)!;
      return pageCountOf(group.count, store.getState().rows.get(a)!.page);
    };
    await store.getState().turnPage(a, 1);
    await store.getState().turnPage(a, 2);
    expect(shownIds(store, "/a")).toEqual(["a-20"]);
    expect(pages()).toBe(3);
    const top = gate();
    fetch.answer(async (request) => {
      if (request.path === "/api/me/archived-sessions" && !request.query.has("before")) {
        await top.shut;
      }
      return serve(request);
    });
    fetch.requests.length = 0;
    const removed = store.getState().remove({ kind: "ids", ids: ["a-20"] });
    // At once, before the page has read itself again: the page before, from the rows held.
    await vi.waitFor(() => expect(rowReads()).toHaveLength(1));
    expect(store.getState().rows.get(a)!.page).toBe(1);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(10, 20)));
    top.open();
    await removed;
    expect(store.getState().rows.get(a)!.page).toBe(1);
    expect(shownIds(store, "/a")).toEqual(ids(rows.slice(10, 20)));
    expect(pages()).toBe(2);
  });

  it("chooses every Session of a group with Select all, loaded or not, and acts on it through a filter", async () => {
    rows = [...run("a", "/a", 13, 100), ...run("b", "/b", 2)];
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const a = groupKey({ projectId: "p", workspace: "/a" });
    const group = () => store.getState().groups!.find((g) => groupKey(g) === a)!;
    store.getState().toggleGroup(a);
    // Thirteen chosen, three of them not loaded yet; every row on screen is ticked.
    expect(selectedCount(store.getState())).toBe(13);
    expect(shownIds(store, "/a").every((id) => isChosen(store.getState(), a, id))).toBe(true);
    expect(wholeGroupChosen(store.getState(), group())).toBe(true);
    fetch.requests.length = 0;
    await store.getState().remove({ kind: "selection" });
    expect(fetch.requests[0]!.path).toBe("/api/me/archived-sessions/delete");
    expect(fetch.requests[0]!.body).toEqual({
      filter: { projectId: "p", workspace: "/a", until: asOf, limit: DELETE_BATCH },
    });
    expect(rows.map((s) => s.sessionId)).toEqual(["b-00", "b-01"]);
    expect(selectedCount(store.getState())).toBe(0);
  });

  it("waits for the answer to an action on a whole group, however many it holds", async () => {
    const call = vi.spyOn(apiSocket, "call");
    for (const act of ["remove", "unarchive"] as const) {
      rows = run("a", "/a", 13, 100);
      const store = createArchiveStore();
      await store.getState().load(ALL);
      store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/a" }));
      call.mockClear();
      expect(await store.getState()[act]({ kind: "selection" })).toBe(true);
      expect(call.mock.calls[0]![2]).toMatchObject({ answerTimeoutMs: 30 * 60_000 });
    }
    call.mockRestore();
  });

  it("carries the current query when a group is chosen whole", async () => {
    rows = [...run("a", "/a", 3, 100), row("a-x", "/a", 1, "Deploy"), ...run("b", "/b", 2)];
    const store = createArchiveStore();
    await store.getState().load({ ...ALL, q: "deploy" });
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/a" }));
    fetch.requests.length = 0;
    await store.getState().remove({ kind: "selection" });
    expect(fetch.requests[0]!.body).toEqual({
      filter: { q: "deploy", projectId: "p", workspace: "/a", until: asOf, limit: DELETE_BATCH },
    });
    // Only what the query matched went; the rest of the group is still archived.
    expect(rows.map((s) => s.sessionId).sort()).toEqual(["a-00", "a-01", "a-02", "b-00", "b-01"]);
  });

  it("keeps the rest chosen when a row is unticked after Select all, and leaves that row out", async () => {
    rows = run("a", "/a", 13);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const a = groupKey({ projectId: "p", workspace: "/a" });
    const group = () => store.getState().groups!.find((g) => groupKey(g) === a)!;
    store.getState().toggleGroup(a);
    store.getState().toggle(a, "a-03");
    expect(isChosen(store.getState(), a, "a-03")).toBe(false);
    expect(isChosen(store.getState(), a, "a-04")).toBe(true);
    expect(selectedCount(store.getState())).toBe(12);
    // Not everything is chosen any more: the button offers Select all again.
    expect(wholeGroupChosen(store.getState(), group())).toBe(false);
    fetch.requests.length = 0;
    await store.getState().unarchive({ kind: "selection" });
    expect(fetch.requests[0]!.body).toEqual({
      filter: { projectId: "p", workspace: "/a", until: asOf, exclude: ["a-03"] },
    });
    expect(rows.map((s) => s.sessionId)).toEqual(["a-03"]);
  });

  it("counts a row out of a group chosen whole once the row's own button acts on it", async () => {
    rows = run("a", "/a", 13);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const a = groupKey({ projectId: "p", workspace: "/a" });
    const group = () => store.getState().groups!.find((g) => groupKey(g) === a)!;
    store.getState().toggleGroup(a);
    store.getState().toggle(a, "a-03");
    // A chosen row's own Unarchive: one fewer chosen.
    await store.getState().unarchive({ kind: "ids", ids: ["a-01"] });
    expect(selectedCount(store.getState())).toBe(11);
    // The unticked row's own delete: as many chosen, and nothing of the group left unticked.
    await store.getState().remove({ kind: "ids", ids: ["a-03"] });
    expect(selectedCount(store.getState())).toBe(11);
    expect(wholeGroupChosen(store.getState(), group())).toBe(true);
    fetch.requests.length = 0;
    await store.getState().remove({ kind: "selection" });
    expect(fetch.requests[0]!.body).toEqual({
      filter: { projectId: "p", workspace: "/a", until: asOf, limit: DELETE_BATCH },
    });
    expect(rows).toEqual([]);
  });

  it("offers Deselect all once every Session of a group is chosen, picked one by one or whole", async () => {
    rows = run("a", "/a", 3);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const a = groupKey({ projectId: "p", workspace: "/a" });
    const group = () => store.getState().groups!.find((g) => groupKey(g) === a)!;
    for (const id of ["a-00", "a-01"]) store.getState().toggle(a, id);
    expect(wholeGroupChosen(store.getState(), group())).toBe(false);
    store.getState().toggle(a, "a-02");
    expect(wholeGroupChosen(store.getState(), group())).toBe(true);
    // Deselect all.
    store.getState().toggleGroup(a);
    expect(selectedCount(store.getState())).toBe(0);
    // Select all, then Deselect all.
    store.getState().toggleGroup(a);
    expect(selectedCount(store.getState())).toBe(3);
    store.getState().toggleGroup(a);
    expect(selectedCount(store.getState())).toBe(0);
  });

  it("acts on a group chosen whole as its count saw it, after the page read itself again", async () => {
    rows = run("a", "/a", 3);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/a" }));
    const counted = asOf;
    asOf = "2026-10-11T10:05:00.000Z";
    await store.getState().refresh();
    fetch.requests.length = 0;
    await store.getState().remove({ kind: "selection" });
    expect(fetch.requests[0]!.body).toEqual({
      filter: { projectId: "p", workspace: "/a", until: counted, limit: DELETE_BATCH },
    });
  });

  it("deletes many a few at a time, chosen one by one or as a whole group", async () => {
    rows = [...run("a", "/a", 25), ...run("b", "/b", 25)];
    const store = createArchiveStore();
    await store.getState().load(ALL);
    fetch.requests.length = 0;
    const deletes = () => fetch.requests.filter((r) => r.path.endsWith("/delete"));
    const ids = rows.filter((s) => s.workspace === "/a").map((s) => s.sessionId);
    await store.getState().remove({ kind: "ids", ids });
    const sent = deletes().map((r) => (r.body as { sessionIds: string[] }).sessionIds);
    expect(sent.map((part) => part.length)).toEqual([DELETE_BATCH, DELETE_BATCH, 5]);
    expect(sent.flat()).toEqual(ids);
    fetch.requests.length = 0;
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/b" }));
    await store.getState().remove({ kind: "selection" });
    expect(deletes()).toHaveLength(3);
    expect(rows).toEqual([]);
  });

  it("keeps only what is left chosen when a group's delete stops on the way, and says how far it came", async () => {
    rows = run("a", "/a", 45);
    const broke: unknown[] = [];
    const store = createArchiveStore((_reason, _err, how) => broke.push(how));
    await store.getState().load(ALL);
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/a" }));
    const until = asOf;
    asOf = "2026-10-11T10:09:00.000Z";
    let answered = 0;
    fetch = stubFetch((request) =>
      request.path.endsWith("/delete") && ++answered > 2
        ? apiError(500, "internal")
        : serve(request),
    );
    expect(await store.getState().remove({ kind: "selection" })).toBe(false);
    expect(broke).toEqual([{ action: "delete", mayGoOn: true, done: 20, left: 25 }]);
    expect(selectedCount(store.getState())).toBe(25);
    // The rest goes by the time of the first press, whatever was read since.
    fetch = stubFetch(serve);
    await store.getState().remove({ kind: "selection" });
    const sent = fetch.requests.filter((r) => r.path.endsWith("/delete"));
    expect(sent).toHaveLength(3);
    for (const { body } of sent) expect(body).toMatchObject({ filter: { until } });
    expect(rows).toEqual([]);
  });

  it("counts a long delete, and stops it after the request on its way", async () => {
    rows = run("a", "/a", 45);
    const left: unknown[] = [];
    const store = createArchiveStore(undefined, (what) => left.push(what));
    await store.getState().load(ALL);
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/a" }));
    const counted: number[] = [];
    store.subscribe(({ run: now }) => {
      if (now === null || counted.at(-1) === now.done) return;
      counted.push(now.done);
      if (now.done === 20) store.getState().stop();
    });
    expect(await store.getState().remove({ kind: "selection" })).toBe(true);
    expect(counted).toEqual([0, 10, 20]);
    expect(left).toEqual([{ kept: 0, failed: 0, gone: 0, stopped: { done: 20, left: 25 } }]);
    expect(rows).toHaveLength(25);
    expect(selectedCount(store.getState())).toBe(25);
    expect(store.getState().run).toBeNull();
  });

  it("counts a chat its group's delete kept once, and leaves it on the page unticked", async () => {
    rows = run("a", "/a", 45);
    const left: unknown[] = [];
    const store = createArchiveStore(undefined, (what) => left.push(what));
    await store.getState().load(ALL);
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/a" }));
    const until = asOf;
    // Every answer names the kept one again.
    fetch = stubFetch(async (request) => {
      if (!request.path.endsWith("/delete")) return serve(request);
      const spared = rows.find((s) => s.sessionId === "a-01")!;
      rows = rows.filter((s) => s !== spared);
      const answer = (await (await serve(request)).json()) as object;
      rows = [spared, ...rows];
      return json({ ...answer, kept: ["a-01"] });
    });
    expect(await store.getState().remove({ kind: "selection" })).toBe(true);
    const sent = fetch.requests.filter((r) => r.path.endsWith("/delete"));
    expect(sent).toHaveLength(5);
    for (const { body } of sent) expect(body).toMatchObject({ filter: { until } });
    expect(left).toEqual([{ kept: 1, failed: 0, gone: 0 }]);
    expect(shownIds(store, "/a")).toEqual(["a-01"]);
    expect(selectedCount(store.getState())).toBe(0);
  });

  it("says that a chat of the group left the archive meanwhile, which no answer names", async () => {
    rows = run("a", "/a", 25);
    const left: unknown[] = [];
    const store = createArchiveStore(undefined, (what) => left.push(what));
    await store.getState().load(ALL);
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/a" }));
    // Restored after Select all.
    rows = rows.filter((s) => s.sessionId !== "a-20");
    expect(await store.getState().remove({ kind: "selection" })).toBe(true);
    expect(left).toEqual([{ kept: 0, failed: 0, gone: 1 }]);
    expect(rows).toEqual([]);
  });

  describe("a chat used after it was picked", () => {
    /** `a-00` and `a-01` picked; then a run in `a-01`. */
    async function pickedThenUsed(...hooks: Parameters<typeof createArchiveStore>) {
      rows = run("a", "/a", 3);
      const store = createArchiveStore(...hooks);
      await store.getState().load(ALL);
      for (const id of ["a-00", "a-01"]) {
        store.getState().toggle(groupKey({ projectId: "p", workspace: "/a" }), id);
      }
      const until = asOf;
      rows = rows.map((s) =>
        s.sessionId === "a-01" ? { ...s, lastActiveAt: "2026-10-11T10:02:00.000Z" } : s,
      );
      asOf = "2026-10-11T10:05:00.000Z";
      fetch.requests.length = 0;
      return { store, until };
    }

    it("stays, is reported, and is still on the page", async () => {
      const stayed: unknown[] = [];
      const { store, until } = await pickedThenUsed(undefined, (counts) => stayed.push(counts));
      expect(await store.getState().remove({ kind: "selection" })).toBe(true);
      expect(fetch.requests[0]!.body).toEqual({ sessionIds: ["a-00", "a-01"], until });
      expect(ids(rows).sort()).toEqual(["a-01", "a-02"]);
      expect(stayed).toEqual([{ kept: 1, failed: 0, gone: 0 }]);
      expect(shownIds(store, "/a")).toEqual(["a-01", "a-02"]);
      expect(selectedCount(store.getState())).toBe(0);
    });

    it("is unticked by a read that shows it changed; the others go as they were picked", async () => {
      const { store, until } = await pickedThenUsed();
      await store.getState().refresh();
      expect(selectedCount(store.getState())).toBe(1);
      fetch.requests.length = 0;
      await store.getState().remove({ kind: "selection" });
      expect(fetch.requests[0]!.body).toEqual({ sessionIds: ["a-00"], until });
    });

    it("is accounted for as the question counted it, whatever was read while it was open", async () => {
      const stayed: unknown[] = [];
      const { store, until } = await pickedThenUsed(undefined, (counts) => stayed.push(counts));
      store.getState().toggle(groupKey({ projectId: "p", workspace: "/a" }), "a-02");
      const asked = store.getState().selection;
      rows = rows.filter((s) => s.sessionId !== "a-02");
      await store.getState().refresh();
      expect(selectedCount(store.getState())).toBe(1);
      fetch.requests.length = 0;
      expect(await store.getState().remove({ kind: "selection", asked })).toBe(true);
      expect(fetch.requests[0]!.body).toEqual({ sessionIds: ["a-00"], until });
      expect(ids(rows)).toEqual(["a-01"]);
      expect(stayed).toEqual([{ kept: 1, failed: 0, gone: 1 }]);
    });

    it("is stopped only if something ran in it when it was picked and still does", async () => {
      rows = run("a", "/a", 5).map((s, i) =>
        i < 3 ? { ...s, backgroundTasks: { processes: 1, subagents: 0 } } : s,
      );
      rows[2] = { ...rows[2]!, backgroundTasks: undefined, status: "running" } as SessionInfo;
      const store = createArchiveStore();
      await store.getState().load(ALL);
      const [server, ended, running, quiet, started] = rows.map((s) => s.sessionId);
      for (const s of rows) {
        store.getState().toggle(groupKey({ projectId: "p", workspace: "/a" }), s.sessionId);
      }
      const background = (sessionId: string, processes: number) =>
        store
          .getState()
          .noteEvent({ type: "session_background", sessionId, processes, subagents: 0 });
      background(ended!, 0);
      background(started!, 1);
      expect([...runningPicks(store.getState())]).toEqual([server, running]);
      const until = asOf;
      fetch.requests.length = 0;
      await store.getState().remove({ kind: "selection" });
      expect(fetch.requests.slice(0, 2).map((r) => r.body)).toEqual([
        { sessionIds: [server, running], until, stopRunning: true },
        { sessionIds: [ended, quiet, started], until },
      ]);
    });

    it("goes a few at a time, never with one ticked at another time", async () => {
      rows = run("a", "/a", 8);
      const store = createArchiveStore();
      await store.getState().load(ALL);
      const key = groupKey({ projectId: "p", workspace: "/a" });
      const first = asOf;
      for (const id of ["a-00", "a-01", "a-02"]) store.getState().toggle(key, id);
      rows = [...rows, ...run("b", "/b", 10), ...run("c", "/c", 10)];
      asOf = "2026-10-11T10:05:00.000Z";
      await store.getState().refresh();
      for (const [name, n] of [
        ["b", 10],
        ["c", 2],
      ] as const) {
        const group = groupKey({ projectId: "p", workspace: `/${name}` });
        for (const s of run(name, `/${name}`, n)) store.getState().toggle(group, s.sessionId);
      }
      fetch.requests.length = 0;
      await store.getState().remove({ kind: "selection" });
      const sent = fetch.requests
        .filter((r) => r.path.endsWith("/delete"))
        .map((r) => r.body as { sessionIds: string[]; until: string });
      expect(sent.map((b) => [b.sessionIds.length, b.until])).toEqual([
        [3, first],
        [DELETE_BATCH, asOf],
        [2, asOf],
      ]);
      expect(sent[0]!.sessionIds).toEqual(["a-00", "a-01", "a-02"]);
    });

    it("stays when its row's own Delete was pressed on the row as it was", async () => {
      const { store, until } = await pickedThenUsed();
      const rowsHeld = store.getState().rows.get(groupKey({ projectId: "p", workspace: "/a" }))!;
      const shown = rowsHeld.sessions.find((s) => s.sessionId === "a-01")!;
      expect(rowTime(rowsHeld, shown)).toBe(until);
      // The page reads itself again while the question stands open.
      await store.getState().refresh();
      fetch.requests.length = 0;
      await store.getState().remove({ kind: "ids", ids: ["a-01"], until });
      expect(fetch.requests[0]!.body).toEqual({ sessionIds: ["a-01"], until });
      expect(ids(rows)).toContain("a-01");
      // One shown running goes with its time too, and says that it may be stopped.
      const running = { kind: "ids", ids: ["a-02"], until, evenInUse: true } as const;
      fetch.requests.length = 0;
      await store.getState().remove({ ...running, ids: ["a-02"] });
      expect(fetch.requests[0]!.body).toEqual({ sessionIds: ["a-02"], until, evenInUse: true });
      // Unarchiving loses nothing, and takes no time.
      await store.getState().unarchive({ kind: "ids", ids: ["a-01"], until });
      expect(ids(rows)).not.toContain("a-01");
    });

    // The counts are read before the rows: until those land, or when they fail, the rows shown are old.
    for (const [name, rowsAnswer] of [
      ["were not read again", () => apiError(503, "unavailable")],
      ["are still on their way", () => new Promise<Response>(() => {})],
    ] as const) {
      it(`stays when it was picked, or its group chosen, from rows that ${name}`, async () => {
        for (const whole of [false, true]) {
          asOf = "2026-10-11T10:00:00.000Z";
          fetch = stubFetch(serve);
          const { store, until } = await pickedThenUsed();
          store.getState().clearSelection();
          fetch = stubFetch((request) =>
            request.path === "/api/me/archived-sessions" ? rowsAnswer() : serve(request),
          );
          void store.getState().refresh();
          await vi.waitFor(() => expect(store.getState().asOf).toBe(asOf));
          const key = groupKey({ projectId: "p", workspace: "/a" });
          if (whole) store.getState().toggleGroup(key);
          else store.getState().toggle(key, "a-01");
          void store.getState().remove({ kind: "selection" });
          const sent = () => fetch.requests.find((r) => r.path.endsWith("/delete"));
          await vi.waitFor(() => expect(sent()).toBeDefined());
          expect(sent()!.body).toMatchObject(whole ? { filter: { until } } : { until });
        }
      });
    }

    it("says that a delete without an answer may go on, and not so of one that was refused", async () => {
      const said: Array<boolean | undefined> = [];
      const { store } = await pickedThenUsed((_reason, _err, how) => said.push(how?.mayGoOn));
      refuse = true;
      await store.getState().remove({ kind: "selection" });
      await store.getState().unarchive({ kind: "selection" });
      fetch = stubFetch(() => apiError(403, "forbidden"));
      await store.getState().remove({ kind: "selection" });
      expect(said).toEqual([true, false, false]);
    });
  });

  it("keeps the rows and reports the failure when the server refuses an action", async () => {
    rows = run("a", "/a", 2);
    const errors: string[] = [];
    const store = createArchiveStore((message) => errors.push(message));
    await store.getState().load(ALL);
    refuse = true;
    const ok = await store.getState().remove({ kind: "ids", ids: ["a-00"] });
    expect(ok).toBe(false);
    expect(errors).toHaveLength(1);
    expect(shownIds(store, "/a")).toEqual(["a-00", "a-01"]);
    expect(store.getState().busy).toBe(false);
  });

  it("reads itself again once for a burst of archive events, and not for anything else", async () => {
    vi.useFakeTimers();
    rows = run("a", "/a", 2);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    fetch.requests.length = 0;
    const events: ServerEvent[] = [
      { type: "session_archived", sessionId: "x", projectId: "p", agentId: "a1", archived: true },
      { type: "session_deleted", sessionId: "y", projectId: "p" },
      {
        type: "session_created",
        sessionId: "z",
        projectId: "p",
        agentId: "a1",
        source: "schedule",
      },
    ];
    for (const ev of events) store.getState().noteEvent(ev);
    await vi.advanceTimersByTimeAsync(ARCHIVE_REFRESH_DELAY_MS);
    await vi.runAllTimersAsync();
    expect(groupReads()).toEqual(["here", "machines"]);

    fetch.requests.length = 0;
    store.getState().noteEvent({
      type: "session_created",
      sessionId: "c",
      projectId: "p",
      agentId: "a1",
      source: "user",
    });
    store.getState().noteEvent({ type: "session_title", sessionId: "a-00", title: "Renamed" });
    await vi.advanceTimersByTimeAsync(ARCHIVE_REFRESH_DELAY_MS);
    expect(fetch.requests).toEqual([]);
  });

  it("redraws a held row's run state where it stands, reading nothing again", async () => {
    vi.useFakeTimers();
    rows = run("a", "/a", 2);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    fetch.requests.length = 0;
    const state = (status: "running" | "idle") =>
      store.getState().noteEvent({
        type: "session_state",
        sessionId: "a-01",
        projectId: "p",
        state: status,
        lastActiveAt: new Date(Date.UTC(2026, 9, 11, 10, 0)).toISOString(),
        hasTrace: true,
      });
    const held = () =>
      shownRows(store.getState().rows.get(groupKey({ projectId: "p", workspace: "/a" })));

    state("running");
    expect(held().map((s) => [s.sessionId, s.status])).toEqual([
      ["a-00", "idle"],
      ["a-01", "running"],
    ]);
    // Archiving stops nothing: what the work asks for shows here too.
    const { noteEvent } = store.getState();
    noteEvent({ type: "session_approvals", sessionId: "a-01", count: 2 });
    noteEvent({ type: "session_background", sessionId: "a-00", processes: 1, subagents: 0 });
    expect(held().map((s) => sessionWork(s))).toEqual([
      { kind: "background", count: 1 },
      { kind: "approvals", count: 2 },
    ]);
    state("idle");
    expect(held().map((s) => s.status)).toEqual(["idle", "idle"]);
    await vi.advanceTimersByTimeAsync(ARCHIVE_REFRESH_DELAY_MS);
    expect(fetch.requests).toEqual([]);
  });

  it("reads each group's rows from the server it is on, and names a machine it could not read", async () => {
    rows = [...run("l", "/a", 2, 100), ...machineRun("m", "/a", 3)];
    unreachable = ["nas"];
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const groups = shownGroups(store.getState());
    expect(groups.map((g) => [g.workspace, g.machineId ?? null, g.count])).toEqual([
      ["/a", null, 2],
      ["/a", MACHINE, 3],
    ]);
    // The same path on two servers is two groups, each read from its own.
    expect(shownIds(store, "/a")).toEqual(["l-00", "l-01"]);
    expect(shownIds(store, "/a", MACHINE)).toEqual(["m-00", "m-01", "m-02"]);
    const pages = fetch.requests.filter((r) => r.path === "/api/me/archived-sessions");
    expect(pages.map((r) => r.query.get("machineId")).sort()).toEqual([MACHINE, null]);
    expect(store.getState().unreachable).toEqual(["nas"]);
  });

  it("lists this server's groups while the machines' answer is out, and adds theirs when it lands", async () => {
    rows = [...run("l", "/a", 2, 100), ...machineRun("m", "/m", 3, 200)];
    let release!: () => void;
    const machinesAnswered = new Promise<void>((resolve) => {
      release = resolve;
    });
    fetch.answer(async (request) => {
      if (request.query.get("servers") === "machines") await machinesAnswered;
      return serve(request);
    });
    const store = createArchiveStore();
    const loaded = store.getState().load(ALL);
    await vi.waitFor(() => expect(shownIds(store, "/a")).toEqual(["l-00", "l-01"]));
    expect(shownGroups(store.getState()).map((g) => g.machineId ?? null)).toEqual([null]);

    release();
    await loaded;
    expect(shownGroups(store.getState()).map((g) => [g.workspace, g.machineId ?? null])).toEqual([
      ["/m", MACHINE],
      ["/a", null],
    ]);
    expect(shownIds(store, "/m", MACHINE)).toEqual(["m-00", "m-01", "m-02"]);
    expect(store.getState().total).toBe(5);
  });

  it("acts on a machine's rows on that machine: a row's own button, a mixed selection, a whole group", async () => {
    rows = [...run("l", "/a", 2, 100), ...machineRun("m", "/a", 3), ...machineRun("n", "/n", 2)];
    const store = createArchiveStore();
    await store.getState().load(ALL);
    const local = groupKey({ projectId: "p", workspace: "/a" });
    const remote = groupKey({ projectId: "p", workspace: "/a", machineId: MACHINE });
    const batches = () => fetch.requests.filter((r) => r.method === "POST");

    fetch.requests.length = 0;
    await store.getState().unarchive({ kind: "ids", ids: ["m-00"], machineId: MACHINE });
    expect(batches().map((r) => r.body)).toEqual([{ sessionIds: ["m-00"], machineId: MACHINE }]);

    fetch.requests.length = 0;
    store.getState().toggle(local, "l-00");
    store.getState().toggle(remote, "m-01");
    await store.getState().unarchive({ kind: "selection" });
    expect(batches().map((r) => r.body)).toEqual([
      { sessionIds: ["l-00"] },
      { sessionIds: ["m-01"], machineId: MACHINE },
    ]);
    expect(rows.map((s) => s.sessionId).sort()).toEqual(["l-01", "m-02", "n-00", "n-01"]);

    // The machine counted the group by its own clock; the batch is pinned to that time.
    fetch.requests.length = 0;
    store.getState().toggleGroup(groupKey({ projectId: "p", workspace: "/n", machineId: MACHINE }));
    await store.getState().remove({ kind: "selection" });
    expect(batches().map((r) => r.body)).toEqual([
      {
        filter: { projectId: "p", workspace: "/n", until: MACHINE_AS_OF, limit: DELETE_BATCH },
        machineId: MACHINE,
      },
    ]);
    expect(rows.map((s) => s.sessionId).sort()).toEqual(["l-01", "m-02"]);
  });

  it("reads itself again for a machine's archive event, and redraws a machine row's run state", async () => {
    vi.useFakeTimers();
    rows = machineRun("m", "/a", 2);
    const store = createArchiveStore();
    await store.getState().load(ALL);
    fetch.requests.length = 0;
    const relayed = (event: ServerEvent): ServerEvent => ({
      type: "machine_event",
      machineId: MACHINE,
      event,
    });
    store.getState().noteEvent(
      relayed({
        type: "session_state",
        sessionId: "m-01",
        projectId: "p",
        state: "running",
        lastActiveAt: new Date(Date.UTC(2026, 9, 11, 10, 0)).toISOString(),
        hasTrace: true,
      }),
    );
    expect(
      shownRows(
        store
          .getState()
          .rows.get(groupKey({ projectId: "p", workspace: "/a", machineId: MACHINE })),
      ).map((s) => s.status),
    ).toEqual(["idle", "running"]);
    await vi.advanceTimersByTimeAsync(ARCHIVE_REFRESH_DELAY_MS);
    expect(fetch.requests).toEqual([]);

    store
      .getState()
      .noteEvent(relayed({ type: "session_deleted", sessionId: "m-00", projectId: "p" }));
    await vi.advanceTimersByTimeAsync(ARCHIVE_REFRESH_DELAY_MS);
    await vi.runAllTimersAsync();
    expect(groupReads()).toEqual(["here", "machines"]);
  });
});
