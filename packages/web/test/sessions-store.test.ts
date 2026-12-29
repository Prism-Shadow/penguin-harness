/**
 * The sessions store's list (state/sessions.tsx), driven through the real `batchSessions`
 * wrapper against the fetch fake: each server pages its own rows, counts are summed, and a
 * source that could not answer is never read as a source that answered nothing.
 *
 * Loading:
 * - A fresh store is loading, and a reload with no Agent set does not claim to be done.
 * - A refresh over rows already on screen does not raise loading.
 * - A refresh keeps the object of each row that has not changed: only a changed row and a new one
 *   are other objects, so nothing else is drawn again.
 * - An empty list, once listed, stays listed: re-reads as a machine connects and names its own
 *   Agents never raise loading again (the sidebar's skeleton would stand in for "no Sessions yet").
 *
 * Several machines:
 * - A reload asks each server once: every Agent's first page and every open Workspace group's,
 *   in one request.
 * - Every source is merged newest first, each row remembers the machine it lives on, the
 *   counts are summed, and what a machine answered is cached for the next restart.
 * - A machine is asked about its own Agents too, and this server only about its own.
 * - One Agent this server cannot answer about keeps its rows and counts; the rest refresh.
 * - A 404 from a machine is an answer: its rows go and its cache is cleared.
 * - A machine that could not answer keeps its cached rows and its cache; counts come only
 *   from servers that answered.
 * - This server not answering abandons the reload: the rows stand and loading stays clear. With no
 *   list yet, that is said once it has lasted 2 s, stands through the reloads that follow, whatever
 *   row joins meanwhile, and goes with the first answer; over rows on screen nothing is said.
 * - A machine is asked once this server's rows are on screen, and holds nothing back: they show
 *   and loading clears as soon as this server answers; the machine keeps the rows it showed and
 *   its cache until its own answer lands, which builds the list again. Until then it stands as
 *   being asked, and a held machine that answers nothing stands as out of reach — so the chat
 *   page never takes this server's "no such Session" for a verdict while it might hold it.
 * - Two machines' counts for one path stay apart.
 * - A group's next page is asked only of the machine the group is on, by path.
 *
 * The sidebar's rows only:
 * - Every fetch, a reload or a next page, asks for active rows and leaves the organizations'
 *   rows out of the page and the totals.
 * - An organization row that enters by another door is held for its page, survives reloads,
 *   and never moves the own-only totals; an own row added the same way still counts.
 * - An archived or subagent row the chat page hands in is held for its page the same way: it
 *   is never counted, and a reload carries it over.
 * - The conversation last opened by its address stays through a reload whose pages stop above it.
 *
 * Activity order and cursors:
 * - Every list fetch asks for the activity order; a first page sends no cursor, and the next
 *   continues below the last row shown (never the overflow row).
 * - A Workspace group's first own page continues from its Agent's whole-stream cursor on that
 *   machine; when that stream is exhausted, no request is sent.
 * - The watermark over two machines is the more recent cursor with more; a machine nothing was
 *   read from bounds nothing; everything exhausted shows every row.
 *
 * Sessions that become active:
 * - A loaded row moves up without a request.
 * - A Session of this Project no page holds is fetched from the machine that announced it and
 *   shows at the top; one run's flips share one lookup and the newest flip lands on the row.
 * - Another Project's flip, an organization's Session, an archived or subagent Session, an id
 *   deleted here and an id that is gone are not listed, and none is asked about again.
 * - A reload that was already running when such a Session was fetched keeps it.
 *
 * The person's archived conversations at work:
 * - A reload holds each one its server names, on this server and on a machine, so it waits for the
 *   person with nothing opened; no list draws it and no total counts it, and a program's is left.
 * - One that starts to run later is looked up once and held; what it asks then reaches the row.
 * - One the server no longer names has settled: it waits for nobody, unless it was heard to run.
 *
 * Workspace stamps:
 * - Every Session's newest per Workspace is kept for the picker, the active ones' for the
 *   groups' order; an older server's every-Session stamp stands in for the active one.
 *
 * Archive, unarchive and delete:
 * - An archive toggle the page makes (replace) moves the row out of the sidebar and back in
 *   place, the totals in step; a row not held yet is put in.
 * - Announced elsewhere (session_archived), a held row flips the same way; a row of this Project
 *   the list does not hold, archived or unarchived, makes one reload for the whole batch (another
 *   Project's makes none), and a declined id is asked about again once it is unarchived.
 * - A Workspace group archived whole (the sidebar's delete) leaves the list at once: its loaded
 *   rows read archived and its counted share, loaded or not, leaves the active totals, so no
 *   group forms from the counts; another group, and the same path on another machine, keep their
 *   rows and counts; a reload is asked, and one already in flight cannot bring the rows back.
 * - A deleted Session (session_deleted) is dropped and tombstoned, held or not, and a batch of
 *   them is one update.
 * - A Session deleted while a reload or a next page that read it is on its way is not listed
 *   by that answer; a reload in flight is dropped and asked again, so its totals do not count
 *   the Session either.
 *
 * Property (seeded, 100 runs): after any sequence of loads, live flips and reloads, every list
 * the sidebar draws — time mode's, each Agent group's, each Workspace group's — is a prefix of
 * its true activity order; a load only appends below what was shown, and a "More" over every
 * stream with more shows at least a page more (or the rest). A list opened whole shows its every
 * row, before and after a reload, and a search holds every row its words match while moving no
 * list.
 *
 * A list opened to its end:
 * - One call reads the whole rest of a folder, past the server's largest page; a reload keeps it
 *   whole until it is folded back, and one landing in between only makes the read go on.
 * - A server that does not answer is said, and the rows already read stay.
 *
 * Many folders:
 * - Every folder's first page is asked for in one request a server, split where a batch is full,
 *   and so is a reload of them all.
 *
 * A search:
 * - Finds the matching titles no page has loaded, on this server and on machines, and shows in no
 *   list but the search's; a path or an Agent that holds the words adds nothing.
 * - Keeps what it found through a reload until the search ends; a superseded one adds nothing,
 *   and neither does a Session deleted or archived while it was asking.
 * - Names the servers it could not ask.
 *
 * Live statuses:
 * - A session_state for a Session no loaded page holds is remembered without inventing a
 *   row, the run's end included; a loaded row's own status wins over an older remembered one.
 * - A resync forgets the remembered statuses, and a held organization row does not stand in
 *   for them.
 *
 * Events from a machine:
 * - A session_created for a person's conversation in this Project joins the list wherever it
 *   happened; another Project's never, and a program's or a child's never. Without its row (an
 *   older server) it reloads the list.
 *
 * A conversation created elsewhere:
 * - Its row joins without a request, and the list and its totals are then what a read of the whole
 *   list says, with more to read below or not, and in a folder the list did not have.
 * - Said twice, after a flip or a title, for a row this window made, or for one the list has read
 *   already, it is counted once and older words overwrite nothing.
 * - Deleted or archived before the notice came, it stays out.
 * - With a read of the list under way, the list is read once more; so it is after lost events.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  ServerEvent,
  SessionBatchPageRequest,
  SessionCategoryCounts,
  SessionInfo,
  SessionSource,
  SessionsResponse,
} from "@prismshadow/penguin-server/api";
import { MACHINE_REST_MIN_MS } from "../src/state/machine-rest";
import { applyUserEvent } from "../src/state/session-events";
import { watermarkFor } from "../src/state/session-pages";
import { liveSessionStatuses } from "../src/state/sessions";
import { LISTING_CHANGE_DELAY_MS, createSessionsStore } from "../src/state/sessions-store";
import {
  SIDEBAR_PAGE_SIZE,
  aggregateWorkspaceCounts,
  compareActivityDesc,
  completeWorkspaceGroups,
  cutAtWatermark,
  isSidebarRow,
  matchesSessionQuery,
  sessionCategory,
  waitsForPerson,
  workspaceGroupKey,
} from "../src/lib/session-grouping";
import { forgetSessionMachines, machineForSession } from "../src/lib/session-machines";
import { cachedMachineSessions, rememberMachineSessions } from "../src/lib/machine-cache";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
  type FetchHandler,
  type FetchRequest,
} from "./helpers/fetch";

import { stubLocalStorage } from "./helpers/storage";
import { getSession, patchSession } from "../src/api/endpoints";

/** A server's answer for one Agent: its list, or an HTTP failure. */
type Answer = SessionsResponse | { status: number; code: string };
/** What each (machine, Agent) answers; a missing entry is a server that cannot be reached. */
const answers = new Map<string, Answer>();
/**
 * Each (machine, Agent)'s whole row set, for a server that pages it the way the real one does
 * (servedPage) — what the cursor tests read from instead of a fixed answer. Also what
 * `GET /api/sessions/:id` reads on that machine; a row in none of them is a 404.
 */
const served = new Map<string, SessionInfo[]>();
const key = (machineId: string | null, agentId: string) => `${machineId ?? ""}|${agentId}`;
let fetch: FakeFetch;

/** The servers behind `fetch`: `served` rows by id and by page, else the fixed `answers`. */
const serve: FetchHandler = (request) => {
  const one = /^\/api\/sessions\/([^/]+)$/.exec(request.path);
  if (one) {
    const sessionId = decodeURIComponent(one[1]!);
    const machine = request.machine ?? "";
    const row = [...served]
      .filter(([k]) => k.startsWith(`${machine}|`))
      .flatMap(([, rows]) => rows)
      .find((s) => s.sessionId === sessionId);
    return row ? json({ session: row }) : apiError(404, "not_found");
  }
  // The whole sidebar reload in one POST: the same per-(Agent, source) answers, one entry each.
  if (request.method === "POST" && /^\/api\/projects\/[^/]+\/sessions\/batch$/.test(request.path)) {
    const entries = (request.body as { requests?: BatchEntry[] }).requests ?? [];
    // The real route refuses more than 256 page requests in one batch.
    if (entries.length > 256) return apiError(400, "bad_request");
    const results = entries.map((entry) => {
      const k = key(request.machine, entry.agentId);
      const rows = served.get(k);
      if (rows !== undefined) {
        const page = servedBody(rows, entryQuery(entry));
        if ("error" in page) return { agentId: entry.agentId, ok: false, reason: "error" };
        return { agentId: entry.agentId, ok: true, ...page.body };
      }
      const answer = answers.get(k);
      // The transport never throws for one entry: an Agent this server does not host (404) is
      // an ANSWER, and anything else is a failure to answer — neither may become "no rows".
      if (answer === undefined) throw new TypeError("fetch failed");
      if ("status" in answer)
        return {
          agentId: entry.agentId,
          ok: false,
          reason: answer.status === 404 ? "absent" : "error",
        };
      return { agentId: entry.agentId, ok: true, ...answer };
    });
    return json({ results });
  }
  const agentId = /\/agents\/([^/]+)\/sessions$/.exec(request.path)?.[1] ?? "";
  const k = key(request.machine, decodeURIComponent(agentId));
  const rows = served.get(k);
  if (rows !== undefined) return servedPage(rows, request.query);
  const answer = answers.get(k);
  if (answer === undefined) throw new TypeError("fetch failed");
  return "status" in answer ? apiError(answer.status, answer.code) : json(answer);
};

beforeEach(() => {
  answers.clear();
  served.clear();
  stubLocalStorage();
  fetch = stubFetch(serve);
});

/** A batch entry's activity cursor in the list route's `before` param form. */
const entryCursor = (entry: BatchEntry | undefined): string | undefined =>
  entry?.before === undefined
    ? undefined
    : `${entry.before.lastActiveAt},${entry.before.sessionId}`;

/** The page requests the batch calls carried, in order (their params live in the body). */
const batchEntries = (): BatchEntry[] => fetch.requests.flatMap(batchEntriesOf);

/** The server's activity order, written out on its own (plain `<` / `>`, as the route compares). */
const serverRecent = (
  a: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
  b: Pick<SessionInfo, "lastActiveAt" | "sessionId">,
) =>
  a.lastActiveAt < b.lastActiveAt
    ? 1
    : a.lastActiveAt > b.lastActiveAt
      ? -1
      : a.sessionId < b.sessionId
        ? 1
        : a.sessionId > b.sessionId
          ? -1
          : 0;

const zeroCounts = (): SessionCategoryCounts => ({ active: 0, archived: 0 });

/** One page request as the batch endpoint carries it. */
type BatchEntry = SessionBatchPageRequest;

/** One batch entry → the query the single-Agent list route would have been asked with. */
function entryQuery(entry: BatchEntry): URLSearchParams {
  const query = new URLSearchParams();
  query.set("limit", String(entry.limit));
  if (entry.order !== undefined) query.set("order", entry.order);
  if (entry.before !== undefined) {
    query.set("before", `${entry.before.lastActiveAt},${entry.before.sessionId}`);
  }
  if (entry.category !== undefined) query.set("category", entry.category);
  if (entry.workspaceGroup !== undefined) query.set("workspaceGroup", entry.workspaceGroup);
  if (entry.withCounts === true) query.set("counts", "1");
  if (entry.excludeOrg === true) query.set("excludeOrg", "1");
  if (entry.search !== undefined) query.set("search", entry.search);
  return query;
}

/** One page of an Agent's rows as the list route answers it: order, cursor, filters, counts. */
function servedPage(rows: readonly SessionInfo[], query: URLSearchParams): Response {
  const page = servedBody(rows, query);
  return "error" in page ? apiError(400, "bad_request") : json(page.body);
}

/**
 * The page the list route answers with, computed apart from the Response so the batch
 * endpoint's per-entry answers can reuse it verbatim.
 */
function servedBody(
  rows: readonly SessionInfo[],
  query: URLSearchParams,
): { body: SessionsResponse } | { error: true } {
  const activity = query.get("order") === "activity";
  const before = query.get("before");
  if (before !== null && (!activity || query.has("offset") || !query.has("limit")))
    return { error: true };
  let list = [...rows].sort(
    activity ? serverRecent : (a, b) => (a.createdAt < b.createdAt ? 1 : -1),
  );
  const category = query.get("category");
  if (category !== null) list = list.filter((s) => sessionCategory(s) === category);
  const group = query.get("workspaceGroup");
  if (group !== null) list = list.filter((s) => s.workspace === group);
  // The real route matches the title, the id, the path and the Agent, case ignored.
  const needle = query.get("search")?.trim().toLowerCase();
  if (needle)
    list = list.filter((s) =>
      [s.title ?? "", s.sessionId, s.workspace, s.agentId].some((t) =>
        t.toLowerCase().includes(needle),
      ),
    );
  if (before !== null) {
    const comma = before.indexOf(",");
    const cursor = { lastActiveAt: before.slice(0, comma), sessionId: before.slice(comma + 1) };
    list = list.filter((s) => serverRecent(s, cursor) > 0);
  }
  const offset = Number(query.get("offset") ?? 0);
  const limit = Number(query.get("limit") ?? list.length);
  // The real route refuses a limit past 1000.
  if (limit > 1000) return { error: true };
  const body: SessionsResponse = { sessions: list.slice(offset, offset + limit) };
  if (query.get("counts") === "1") {
    const counts = zeroCounts();
    const workspaceCounts: Record<string, SessionCategoryCounts> = {};
    for (const s of rows) {
      const category = sessionCategory(s);
      if (category === null) continue;
      counts[category] += 1;
      (workspaceCounts[s.workspace] ??= zeroCounts())[category] += 1;
    }
    const archivedAtWork = rows.filter(
      (s) => s.archived && s.source === "user" && s.client !== "org" && s.status !== "idle",
    );
    Object.assign(body, { counts, workspaceCounts, archivedAtWork });
  }
  return { body };
}

afterEach(() => forgetSessionMachines());

/** What the sidebar asked, per request: the machine it went to and each page it wanted. */
const asked = () =>
  fetch.requests.flatMap((r) =>
    batchEntriesOf(r).map((e) => ({
      machineId: r.machine,
      ...(e.workspaceGroup !== undefined ? { workspaceGroup: e.workspaceGroup } : {}),
    })),
  );

/** The page requests one recorded request carried (its params live in a batch body). */
const batchEntriesOf = (request: FetchRequest): BatchEntry[] =>
  request.method === "POST" ? ((request.body as { requests?: BatchEntry[] }).requests ?? []) : [];

function session(sessionId: string, over: Partial<SessionInfo> = {}): SessionInfo {
  return {
    sessionId,
    projectId: "p",
    agentId: "a1",
    provider: "anthropic",
    modelId: "claude-sonnet-4",
    workspace: "/w",
    approvalMode: "allow-all",
    sandbox: { mode: "danger-full-access", network: "open" },
    createdAt: "2026-09-16T09:00:00.000Z",
    lastActiveAt: "2026-09-16T09:00:00.000Z",
    status: "idle",
    pendingApprovalCount: 0,
    pendingFollowUpCount: 0,
    hasTrace: true,
    archived: false,
    ...over,
  };
}

const row = (sessionId: string, createdAt: string, agentId = "a1") =>
  session(sessionId, { agentId, createdAt, lastActiveAt: createdAt });

const COUNTS = { active: 1, archived: 1 };

const page = (
  sessions: SessionInfo[],
  active: number,
  workspaceCounts?: Record<string, { active: number }>,
): SessionsResponse =>
  ({
    sessions,
    counts: { active, archived: 0 },
    ...(workspaceCounts === undefined ? {} : { workspaceCounts }),
  }) as SessionsResponse;

const booted: ReturnType<typeof createSessionsStore>[] = [];
function boot(machineIds: string[] = [], offlineMachineIds: string[] = [], agentIds = ["a1"]) {
  const store = createSessionsStore();
  store.setState({ projectId: "p", agentIds, machineIds, offlineMachineIds });
  booted.push(store);
  return store;
}
// A store goes on asking after its test (a silent server again in 2 s, a flush, a machine's rest),
// and would ask the next test's servers. Without a Project it asks for nothing.
afterEach(() => {
  for (const store of booted.splice(0)) store.setState({ projectId: null });
});

const ids = (store: ReturnType<typeof boot>) => store.getState().sessions.map((s) => s.sessionId);

describe("loading", () => {
  it("a fresh store is loading, and a reload with no Agent set does not claim to be done", async () => {
    const store = createSessionsStore();
    expect(store.getState().loading).toBe(true);
    store.setState({ projectId: "p", agentIds: [] });
    await store.getState().reload();
    // Nothing was fetched, so nothing may report "loaded": clearing here painted an empty
    // state over a list that was merely not known yet.
    expect(store.getState().loading).toBe(true);
    expect(fetch.requests).toEqual([]);
  });

  it("a refresh over rows already on screen does not raise loading", async () => {
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    const store = boot();
    await store.getState().reload();
    let raised = false;
    const unsubscribe = store.subscribe((state) => {
      if (state.loading) raised = true;
    });
    await store.getState().reload();
    unsubscribe();
    expect(raised).toBe(false);
  });

  it("a refresh keeps the object of each row that has not changed", async () => {
    // Each answer is new objects throughout: the stub turns it into JSON and the page reads it.
    const same = row("same", "2026-01-02T00:00:00Z");
    const moved = row("moved", "2026-01-01T00:00:00Z");
    answers.set(key(null, "a1"), page([same, moved], 2));
    const store = boot();
    await store.getState().reload();
    const before = new Map(store.getState().sessions.map((s) => [s.sessionId, s]));
    const later = { ...moved, lastActiveAt: "2026-01-03T00:00:00Z" };
    answers.set(key(null, "a1"), page([row("new", "2026-01-04T00:00:00Z"), later, same], 3));
    await store.getState().reload();
    expect(ids(store)).toEqual(["new", "moved", "same"]);
    const [, movedNow, sameNow] = store.getState().sessions;
    expect(sameNow).toBe(before.get("same"));
    expect(movedNow).toEqual(later);
    expect(movedNow).not.toBe(before.get("moved"));
  });

  it("an empty list once listed never raises loading again as a machine connects and names its Agents", async () => {
    answers.set(key(null, "a1"), page([], 0));
    answers.set(key("M1", "a1"), page([], 0));
    answers.set(key("M1", "trainer"), page([], 0));
    const store = boot();
    const seen = [store.getState().loading];
    const unsubscribe = store.subscribe((state) => {
      if (state.loading !== seen.at(-1)) seen.push(state.loading);
    });
    await store.getState().reload();
    // The machine connects: both servers are asked.
    store.setState({ machineIds: ["M1"] });
    await store.getState().reload();
    // It names an Agent of its own: asked again, about that one too.
    store.setState({ agentIdsByMachine: { M1: ["trainer"] } });
    await store.getState().reload();
    unsubscribe();
    expect(seen).toEqual([true, false]);
    expect(fetch.requests.some((r) => r.machine === "M1")).toBe(true);
  });
});

describe("the list across machines", () => {
  it("merges every source newest-first, records where each row lives, and sums the counts", async () => {
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    answers.set(key("M1", "a1"), page([row("there", "2026-01-03T00:00:00Z")], 2));
    const store = boot(["M1"]);
    await store.getState().reload();
    const { countsByAgent, loading } = store.getState();
    expect(ids(store)).toEqual(["there", "here"]);
    expect(machineForSession("there")).toBe("M1");
    expect(machineForSession("here")).toBeNull();
    expect(countsByAgent.get("a1")?.active).toBe(3);
    expect(loading).toBe(false);
    // What the machine answered is remembered for the next restart.
    expect(cachedMachineSessions("p", "M1").map((s) => s.sessionId)).toEqual(["there"]);
  });

  it("a reload asks each server once, carrying every Agent's first page and every open group's", async () => {
    // One request per (Agent, page) was dozens fired at once on a Project with several Agents
    // and machines, serialised behind the browser's per-host connection limit — and the open
    // conversation's own read queued behind them.
    for (const source of [null, "M1"]) {
      answers.set(key(source, "a1"), { sessions: [], counts: COUNTS });
      answers.set(key(source, "a2"), { sessions: [], counts: COUNTS });
    }
    const store = boot(["M1"], [], ["a1", "a2"]);
    await store.getState().reload();
    // A Workspace group on this server has opened its own stream.
    await store.getState().loadMoreFor(["a1"], "/w");
    fetch.requests.length = 0;
    await store.getState().reload();
    expect(fetch.requests.map((r) => r.machine)).toEqual([null, "M1"]);
    const pages = (i: number) =>
      batchEntriesOf(fetch.requests[i]!).map((e) => [e.agentId, e.workspaceGroup ?? ""]);
    expect(pages(0)).toEqual([
      ["a1", ""],
      ["a1", "/w"],
      ["a2", ""],
    ]);
    // The group is a directory on this server: the machine is asked about the whole streams only.
    expect(pages(1)).toEqual([
      ["a1", ""],
      ["a2", ""],
    ]);
    for (const entry of batchEntries()) {
      expect(entry).toMatchObject({ category: "active", order: "activity", excludeOrg: true });
    }
  });

  it("asks a machine about ITS Agents too — an Agent that exists only there", async () => {
    // A new chat started from a machine's Agent card belongs to an Agent this server has
    // never heard of: asked only about this Project's Agents, the machine answers nothing
    // about it, the row vanishes on the next reload, and with it the record of where it lives.
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    answers.set(key("M1", "a1"), { status: 404, code: "not_found" });
    answers.set(
      key("M1", "theirs"),
      page([row("over-there", "2026-01-03T00:00:00Z", "theirs")], 1),
    );
    const store = boot(["M1"]);
    store.setState({ agentIdsByMachine: { M1: ["theirs"] } });
    await store.getState().reload();
    expect(ids(store)).toEqual(["over-there", "here"]);
    expect(machineForSession("over-there")).toBe("M1");
    // And this server is never asked about an Agent that is not its own.
    expect(asked().filter((a) => a.machineId === null)).toHaveLength(1);
  });

  it("one Agent this server cannot answer about keeps its rows; the rest still refresh", async () => {
    answers.set(key(null, "a1"), page([row("a1-row", "2026-01-02T00:00:00Z")], 1));
    answers.set(key(null, "a2"), page([row("a2-row", "2026-01-01T00:00:00Z", "a2")], 1));
    const store = boot([], [], ["a1", "a2"]);
    await store.getState().reload();
    expect(ids(store)).toEqual(["a1-row", "a2-row"]);

    // a2's index is damaged and its list 500s, while a1 answers as before. Erasing a2 would
    // read as an Agent with no conversations; abandoning the whole reload would leave the
    // page on a skeleton nothing clears.
    answers.set(key(null, "a2"), { status: 500, code: "internal" });
    answers.set(
      key(null, "a1"),
      page([row("a1-row", "2026-01-02T00:00:00Z"), row("a1-new", "2026-01-04T00:00:00Z")], 2),
    );
    await store.getState().reload();
    expect(ids(store)).toEqual(["a1-new", "a1-row", "a2-row"]);
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(2);
    // Kept as last read: a total without this server's share would contradict the row below it.
    expect(store.getState().countsByAgent.get("a2")?.active).toBe(1);
    expect(store.getState().loading).toBe(false);
  });

  it("a server that has not got the Agent answered — 404 is an answer, and its cache is cleared", async () => {
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    answers.set(key("M1", "a1"), { status: 404, code: "not_found" });
    rememberMachineSessions("p", "M1", [row("stale", "2026-01-01T00:00:00Z")]);
    const store = boot(["M1"]);
    await store.getState().reload();
    expect(ids(store)).toEqual(["here"]);
    expect(cachedMachineSessions("p", "M1")).toEqual([]);
  });

  it("a machine that could not answer keeps its cached rows on screen and its cache intact", async () => {
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    // M1 is held but its server does not answer; M2 has no connection at all.
    rememberMachineSessions("p", "M1", [row("m1-cached", "2026-01-01T00:00:00Z")]);
    rememberMachineSessions("p", "M2", [row("m2-cached", "2026-01-04T00:00:00Z")]);
    const store = boot(["M1"], ["M2"]);
    await store.getState().reload();
    expect(ids(store)).toEqual(["m2-cached", "here", "m1-cached"]);
    // The held one that said nothing is out of reach for this round, as the one not held is.
    expect(store.getState().silentMachineIds).toEqual(["M1"]);
    expect(machineForSession("m2-cached")).toBe("M2");
    expect(cachedMachineSessions("p", "M1").map((s) => s.sessionId)).toEqual(["m1-cached"]);
    // Counts come only from servers that answered: the cache makes no claim about now.
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(1);
  });

  describe("this server answering nothing", () => {
    // The store asks again on a timer; fake timers keep that retry inside the case that
    // started it instead of reloading against a later case's fetch.
    beforeEach(() => {
      vi.useFakeTimers();
      vi.spyOn(console, "warn").mockImplementation(() => undefined);
    });
    afterEach(() => {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    it("abandons the reload: the rows stand and loading is left alone", async () => {
      answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
      const store = boot();
      await store.getState().reload();
      expect(ids(store)).toEqual(["here"]);
      expect(store.getState().loading).toBe(false);

      answers.delete(key(null, "a1")); // mid-swap: nothing answers here
      await store.getState().reload();
      expect(ids(store)).toEqual(["here"]);
      expect(store.getState().loading).toBe(false);
    });

    it("says that a missing list could not be read, until it is there", async () => {
      const store = boot();
      await store.getState().reload();
      expect(store.getState().failure).toBeNull();
      store.getState().add(row("opened", "2026-01-01T00:00:00Z")); // the page's own lookup found it
      await vi.advanceTimersByTimeAsync(2_000);
      expect(store.getState()).toMatchObject({ loading: true, failure: {} });
      await vi.advanceTimersByTimeAsync(4_000);
      expect(store.getState().failure).not.toBeNull();

      answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
      await vi.advanceTimersByTimeAsync(8_000);
      expect(store.getState()).toMatchObject({ loading: false, failure: null });
      expect(ids(store)).toContain("here");

      answers.delete(key(null, "a1"));
      await store.getState().reload();
      await vi.advanceTimersByTimeAsync(10_000);
      expect(store.getState()).toMatchObject({ loading: false, failure: null });
      expect(ids(store)).toContain("here");
    });

    it("asks again on a doubling backoff, and starts over once it answers", async () => {
      const warn = vi.mocked(console.warn);
      const retryIn = () => /asked again in (\d+) ms/.exec(String(warn.mock.lastCall?.[0]))?.[1];
      const store = boot();

      await store.getState().reload(); // nothing answers
      const perReload = fetch.requests.length;
      expect(retryIn()).toBe("2000");

      await vi.advanceTimersByTimeAsync(1_999);
      expect(fetch.requests).toHaveLength(perReload);
      await vi.advanceTimersByTimeAsync(1); // the retry, still unanswered
      expect(fetch.requests).toHaveLength(2 * perReload);
      expect(retryIn()).toBe("4000");

      answers.set(key(null, "a1"), page([row("back", "2026-01-03T00:00:00Z")], 1));
      await vi.advanceTimersByTimeAsync(4_000);
      expect(fetch.requests).toHaveLength(3 * perReload);
      expect(ids(store)).toEqual(["back"]);

      answers.delete(key(null, "a1"));
      await store.getState().reload();
      expect(retryIn()).toBe("2000");
    });
  });

  it("keeps two machines' counts for one path apart — a badge is about a directory, not a string", async () => {
    // `/w` on this server and `/w` on M1 are two different directories, and each folder's
    // badge has to match the rows under it.
    answers.set(
      key(null, "a1"),
      page([row("here", "2026-01-02T00:00:00Z")], 1, { "/w": { active: 2 } }),
    );
    answers.set(
      key("M1", "a1"),
      page([row("there", "2026-01-03T00:00:00Z")], 1, { "/w": { active: 5 } }),
    );
    const store = boot(["M1"]);
    await store.getState().reload();
    const byGroup = store.getState().workspaceCountsByAgent.get("a1");
    expect(byGroup?.["/w"]?.active).toBe(2);
    expect(byGroup?.[`M1\u0000/w`]?.active).toBe(5);
  });

  it("a group's page is asked only of the machine that group is on, by path", async () => {
    // Both hold more than a page, so a group's own stream has something left to ask for.
    served.set(key(null, "a1"), activeRun("here", 12));
    served.set(key("M1", "a1"), activeRun("there", 12));
    const store = boot(["M1"]);
    await store.getState().reload();

    fetch.requests.length = 0;
    await store.getState().loadMoreFor(["a1"], `M1\u0000/w`);
    // `/w` exists on this server too: asking it would page another directory's rows into
    // this group. The machine half never travels in the query.
    expect(asked()).toEqual([{ machineId: "M1", workspaceGroup: "/w" }]);

    fetch.requests.length = 0;
    await store.getState().loadMoreFor(["a1"], "/w");
    expect(asked()).toEqual([{ machineId: null, workspaceGroup: "/w" }]);
  });
});

/** Requests to the named sources (null: this server) wait until released; the rest are served at once. */
function hold(...sources: (string | null)[]) {
  const waiting = new Map<string | null, Array<() => void>>(sources.map((s) => [s, []]));
  fetch.answer((request) => {
    const queue = waiting.get(request.machine);
    if (queue === undefined) return serve(request);
    return new Promise<Response>((resolve, reject) =>
      queue.push(() => {
        try {
          resolve(serve(request));
        } catch (err) {
          reject(err);
        }
      }),
    );
  });
  return {
    waiting: (source: string | null) => waiting.get(source)?.length ?? 0,
    release: (source: string | null) => {
      const queue = waiting.get(source) ?? [];
      waiting.delete(source);
      for (const go of queue) go();
    },
  };
}

describe("a machine still being asked", () => {
  it("is asked once this server's rows are on screen, and its rows join when it answers", async () => {
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    answers.set(key("M1", "a1"), page([row("there", "2026-01-03T00:00:00Z")], 1));
    const held = hold(null, "M1");
    const store = boot(["M1"]);
    const done = store.getState().reload();
    await vi.waitFor(() => expect(held.waiting(null)).toBe(1));
    expect(held.waiting("M1")).toBe(0);

    held.release(null);
    await vi.waitFor(() => expect(store.getState().loading).toBe(false));
    expect(ids(store)).toEqual(["here"]);
    await vi.waitFor(() => expect(held.waiting("M1")).toBe(1));

    held.release("M1");
    await done;
    expect(ids(store)).toEqual(["there", "here"]);
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(2);
  });

  it("stands as being asked until its answer lands", async () => {
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    answers.set(key("M1", "a1"), page([row("there", "2026-01-03T00:00:00Z")], 1));
    const held = hold("M1");
    const store = boot(["M1"]);
    const done = store.getState().reload();
    await vi.waitFor(() => expect(store.getState().loading).toBe(false));
    expect(store.getState()).toMatchObject({ askingMachineIds: ["M1"], silentMachineIds: [] });

    held.release("M1");
    await done;
    expect(store.getState()).toMatchObject({ askingMachineIds: [], silentMachineIds: [] });
  });

  it("once silent, stays out of reach while it is probed again, until it answers", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
      const store = boot(["M1"]);
      await store.getState().reload(); // M1 answers nothing: out of reach, and resting
      expect(store.getState()).toMatchObject({ askingMachineIds: [], silentMachineIds: ["M1"] });

      answers.set(key("M1", "a1"), page([row("there", "2026-01-03T00:00:00Z")], 1));
      const held = hold("M1");
      await vi.advanceTimersByTimeAsync(MACHINE_REST_MIN_MS); // the rest ends: one question
      expect(held.waiting("M1")).toBe(1);
      // A page that said the machine is out of reach does not flip to "still asking" on a retry.
      expect(store.getState()).toMatchObject({ askingMachineIds: [], silentMachineIds: ["M1"] });

      held.release("M1");
      await vi.advanceTimersByTimeAsync(0);
      await vi.runOnlyPendingTimersAsync();
      expect(store.getState().silentMachineIds).toEqual([]);
    } finally {
      vi.clearAllTimers();
      vi.useRealTimers();
      vi.restoreAllMocks();
    }
  });

  it("keeps the rows it showed, and its cache, until its own answer lands", async () => {
    answers.set(key(null, "a1"), page([row("here", "2026-01-02T00:00:00Z")], 1));
    answers.set(key("M1", "a1"), page([row("there", "2026-01-03T00:00:00Z")], 1));
    const store = boot(["M1"]);
    await store.getState().reload();

    // Over there the Session was deleted meanwhile, and this server has a new one.
    answers.set(key("M1", "a1"), page([], 0));
    answers.set(
      key(null, "a1"),
      page([row("here", "2026-01-02T00:00:00Z"), row("here-new", "2026-01-04T00:00:00Z")], 2),
    );
    const held = hold("M1");
    const done = store.getState().reload();
    await vi.waitFor(() => expect(ids(store)).toContain("here-new"));
    expect(ids(store)).toEqual(["here-new", "there", "here"]);
    expect(cachedMachineSessions("p", "M1").map((s) => s.sessionId)).toEqual(["there"]);

    held.release("M1");
    await done;
    expect(ids(store)).toEqual(["here-new", "here"]);
    expect(cachedMachineSessions("p", "M1")).toEqual([]);
  });
});

describe("the list fetches the user's own rows only", () => {
  it("reload() asks the server to leave the organizations' rows out of the page and the totals", async () => {
    answers.set(key(null, "default_agent"), { sessions: [], counts: COUNTS });
    answers.set(key(null, "acme_dev"), { sessions: [], counts: COUNTS });
    await boot([], [], ["default_agent", "acme_dev"]).getState().reload();
    // One request for the whole reload, carrying both Agents' first pages.
    expect(fetch.requests.map((r) => r.path)).toEqual(["/api/projects/p/sessions/batch"]);
    expect(batchEntries().map((e) => e.agentId)).toEqual(["default_agent", "acme_dev"]);
    for (const entry of batchEntries()) {
      expect(entry.category).toBe("active");
      expect(entry.withCounts).toBe(true);
      expect(entry.excludeOrg).toBe(true);
    }
  });

  it("loadMoreFor() pages the same stream of active, own rows", async () => {
    served.set(key(null, "a1"), activeRun("r", 12));
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    await store.getState().loadMoreFor(["a1"]);
    expect(fetch.requests).toHaveLength(1);
    expect(batchEntries()[0]).toMatchObject({ category: "active", excludeOrg: true });
  });
});

describe("an organization row that enters by another door", () => {
  /** A store whose one loaded pair is complete, so an added own row would count. */
  async function loadedStore() {
    answers.set(key(null, "a1"), {
      sessions: [session("own")],
      counts: COUNTS,
      workspaceCounts: { "/w": COUNTS },
      workspaceLatest: { "/w": "2026-09-16T09:00:00.000Z" },
    });
    const store = boot();
    await store.getState().reload();
    return store;
  }

  it("is held for the page that asked for it but never moves the server's own-only totals", async () => {
    const store = await loadedStore();
    store.getState().add(session("s-desk", { client: "org", orgId: "acme" }));
    expect(ids(store)).toEqual(["s-desk", "own"]);
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(1);
    expect(store.getState().workspaceCountsByAgent.get("a1")?.["/w"]?.active).toBe(1);
    store.getState().remove("s-desk");
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(1);
  });

  it("an own row added under the same conditions still counts (the rule is about organization rows)", async () => {
    const store = await loadedStore();
    store.getState().add(session("own-2"));
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(2);
  });

  it("keeps the conversation last added through a reload that does not serve it, and no other", async () => {
    const store = await loadedStore();
    store.getState().add(session("opened-1"));
    store.getState().add(session("opened-2"));
    await store.getState().reload();
    expect(ids(store)).toEqual(["own", "opened-2"]);
    store.getState().remove("opened-2");
    await store.getState().reload();
    expect(ids(store)).toEqual(["own"]);
  });

  it("survives a reload, which can never fetch it back for the page showing it", async () => {
    const store = await loadedStore();
    store.getState().add(session("s-desk", { client: "org", orgId: "acme" }));
    await store.getState().reload();
    expect(ids(store)).toEqual(["own", "s-desk"]);
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(1);
  });

  it.each([
    ["an archived row", { archived: true }],
    ["a subagent", { source: "subagent" as const }],
  ])(
    "holds %s for its page without counting it, and a reload carries it over",
    async (_what, over) => {
      const store = await loadedStore();
      store.getState().add(session("held", over));
      expect(store.getState().countsByAgent.get("a1")).toEqual(COUNTS);
      await store.getState().reload();
      expect(ids(store)).toEqual(["own", "held"]);
      expect(store.getState().countsByAgent.get("a1")).toEqual(COUNTS);
    },
  );
});

/** A minute-spaced run of `n` rows, most recently active first; created in the REVERSE order, so creation order and activity order disagree on every pair. */
function activeRun(
  prefix: string,
  n: number,
  { day = 20, over = (_i: number): Partial<SessionInfo> => ({}) } = {},
): SessionInfo[] {
  const top = Date.parse(`2026-09-${day}T12:00:00.000Z`);
  return Array.from({ length: n }, (_, i) =>
    session(`${prefix}-${String(i).padStart(2, "0")}`, {
      lastActiveAt: new Date(top - i * 60_000).toISOString(),
      createdAt: new Date(Date.parse("2026-01-01T00:00:00.000Z") + i * 60_000).toISOString(),
      ...over(i),
    }),
  );
}

const cursorOf = (row: SessionInfo) => `${row.lastActiveAt},${row.sessionId}`;

/** The rows a sidebar list shows: the pool's rows of the sidebar it holds, cut at its watermark. */
function shown(
  store: ReturnType<typeof boot>,
  agentIds: string[],
  workspaceGroup?: string,
  holds: (s: SessionInfo) => boolean = () => true,
): string[] {
  const state = store.getState();
  const rows = state.sessions.filter((s) => isSidebarRow(s) && holds(s));
  return cutAtWatermark(rows, watermarkFor(state, agentIds, workspaceGroup)).map(
    (s) => s.sessionId,
  );
}

const sessionState = (
  sessionId: string,
  lastActiveAt: string,
  state: "running" | "idle" = "running",
  projectId = "p",
): ServerEvent => ({
  type: "session_state",
  sessionId,
  projectId,
  state,
  lastActiveAt,
  hasTrace: true,
});

/**
 * Waits for the lookup a session_state started: adoptLiveSession joins one in flight rather
 * than starting another. It would start one if none were running, so every test asserts the
 * EVENT issued its lookup (the request is sent synchronously) before waiting on it here.
 */
const adopted = (
  store: ReturnType<typeof boot>,
  sessionId: string,
  source: string | null,
  lastActiveAt: string,
  state: "running" | "idle" = "running",
) => store.getState().adoptLiveSession(sessionId, source, state, { lastActiveAt, hasTrace: true });

const sessionLookups = () => fetch.requests.filter((r) => r.path.startsWith("/api/sessions/"));

describe("the list pages in activity order, under a cursor", () => {
  it("asks for the activity order; the next page continues below the last row shown", async () => {
    const rows = activeRun("r", 25);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    const first = batchEntries()[0]!;
    expect(first.order).toBe("activity");
    expect(first.before).toBeUndefined();
    expect(first.offset).toBeUndefined();
    // The conversations used last lead, though they were created first.
    expect(ids(store)).toEqual(rows.slice(0, 10).map((s) => s.sessionId));

    fetch.requests.length = 0;
    await store.getState().loadMoreFor(["a1"]);
    const next = batchEntries()[0]!;
    expect(next.order).toBe("activity");
    // The tenth row, the last one shown — not the overflow row that only said "more".
    expect(entryCursor(next)).toBe(cursorOf(rows[9]!));
    expect(next.offset).toBeUndefined();
    expect(ids(store)).toEqual(rows.slice(0, 20).map((s) => s.sessionId));
  });

  it("a Workspace group's first own page continues from its Agent's cursor on that machine", async () => {
    const rows = activeRun("r", 15, { over: (i) => ({ workspace: i % 2 === 0 ? "/w" : "/x" }) });
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    await store.getState().loadMoreFor(["a1"], "/w");
    expect(fetch.requests).toHaveLength(1);
    expect(batchEntries()[0]!.workspaceGroup).toBe("/w");
    expect(entryCursor(batchEntries()[0]!)).toBe(cursorOf(rows[9]!));
    // Nothing re-read, nothing skipped: the group holds its every row, in order.
    const inW = (s: SessionInfo) => s.workspace === "/w";
    expect(shown(store, ["a1"], "/w", inW)).toEqual(rows.filter(inW).map((s) => s.sessionId));
  });

  it("a Workspace group whose Agent's stream is exhausted asks nothing: the pool holds it all", async () => {
    served.set(
      key(null, "a1"),
      activeRun("r", 5, { over: (i) => ({ workspace: i % 2 === 0 ? "/w" : "/x" }) }),
    );
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    await store.getState().loadMoreFor(["a1"], "/w");
    await store.getState().loadMoreFor(["a1"], "/w");
    expect(fetch.requests).toEqual([]);
    expect(watermarkFor(store.getState(), ["a1"], "/w")).toBeNull();
  });

  it("the watermark over two machines is the more recent cursor with more", async () => {
    const here = activeRun("here", 12, { day: 20 });
    const there = activeRun("there", 25, { day: 10 });
    served.set(key(null, "a1"), here);
    served.set(key("M1", "a1"), there);
    // M3 is held but its server does not answer: nothing was read from it, so it bounds
    // nothing, and the rows it left in the cache keep showing.
    rememberMachineSessions("p", "M3", [
      session("cached", { lastActiveAt: "2026-09-25T00:00:00.000Z" }),
    ]);
    const store = boot(["M1", "M3"]);
    await store.getState().reload();
    expect(watermarkFor(store.getState(), ["a1"])).toEqual({
      lastActiveAt: here[9]!.lastActiveAt,
      sessionId: here[9]!.sessionId,
    });
    // The older machine's first page waits below the line: M1's rows are all older than
    // this server's tenth, and this server still has more above them.
    expect(shown(store, ["a1"])).toEqual(["cached", ...here.slice(0, 10).map((s) => s.sessionId)]);

    // This server runs out; M1's cursor is the line now.
    await store.getState().loadMoreFor(["a1"]);
    expect(watermarkFor(store.getState(), ["a1"])?.sessionId).toBe(there[19]!.sessionId);
    expect(shown(store, ["a1"])).toEqual([
      "cached",
      ...here.map((s) => s.sessionId),
      ...there.slice(0, 20).map((s) => s.sessionId),
    ]);

    // Everything read: every row shows.
    await store.getState().loadMoreFor(["a1"]);
    expect(watermarkFor(store.getState(), ["a1"])).toBeNull();
    expect(shown(store, ["a1"])).toHaveLength(1 + 12 + 25);
  });
});

describe("a list opened to its end", () => {
  const inW = (s: SessionInfo) => s.workspace === "/w";

  it("reads the whole rest of a folder at one call, not a page of it", async () => {
    const rows = activeRun("r", 137, { over: (i) => ({ workspace: i % 9 === 8 ? "/x" : "/w" }) });
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    expect(await store.getState().loadRestFor(["a1"], "/w")).toBe(true);
    expect(fetch.requests).toHaveLength(1);
    expect(shown(store, ["a1"], "/w", inW)).toEqual(rows.filter(inW).map((s) => s.sessionId));
    expect(watermarkFor(store.getState(), ["a1"], "/w")).toBeNull();
    // The other folder's rows are its own to ask for.
    expect(
      ids(store).filter((id) => rows.find((r) => r.sessionId === id)?.workspace === "/x"),
    ).toHaveLength(1);
  });

  it("reads on past the server's largest page", async () => {
    const rows = activeRun("r", 2300);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    expect(await store.getState().loadRestFor(["a1"])).toBe(true);
    expect(shown(store, ["a1"])).toEqual(rows.map((s) => s.sessionId));
  });

  it("stays whole through a reload, until it is folded back", async () => {
    const rows = activeRun("r", 60, { over: () => ({ workspace: "/w" }) });
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    await store.getState().loadRestFor(["a1"], "/w");
    await store.getState().reload();
    expect(shown(store, ["a1"], "/w", inW)).toHaveLength(60);
    store.getState().releaseRest(["a1"], "/w");
    await store.getState().reload();
    expect(shown(store, ["a1"], "/w", inW)).toHaveLength(10);
  });

  it("says so when a server did not answer, and keeps what it has", async () => {
    served.set(key(null, "a1"), activeRun("here", 30, { day: 20 }));
    served.set(key("M1", "a1"), activeRun("there", 30, { day: 10 }));
    const store = boot(["M1"]);
    await store.getState().reload();
    served.delete(key("M1", "a1"));
    expect(await store.getState().loadRestFor(["a1"])).toBe(false);
    expect(ids(store).filter((id) => id.startsWith("here"))).toHaveLength(30);
    expect(ids(store).filter((id) => id.startsWith("there"))).toHaveLength(10);
  });

  it("goes on when a reload lands between its pages", async () => {
    const rows = activeRun("r", 40);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    const rest = store.getState().loadRestFor(["a1"]);
    await store.getState().reload();
    expect(await rest).toBe(true);
    expect(shown(store, ["a1"])).toHaveLength(40);
  });
});

describe("many folders at once", () => {
  it("asks for every folder's first page in one request a server, and never more than a batch holds", async () => {
    const rows = activeRun("r", 900, { over: (i) => ({ workspace: `/w${i % 300}` }) });
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    const folders = Array.from({ length: 300 }, (_, i) => `/w${i}`);
    await store
      .getState()
      .loadGroups(folders.map((workspaceGroup) => ({ agentIds: ["a1"], workspaceGroup })));
    expect(fetch.requests).toHaveLength(2);
    for (const folder of folders) {
      expect(
        shown(store, ["a1"], folder, (s) => s.workspace === folder),
        folder,
      ).toHaveLength(3);
    }
    // And a reload refreshes them all, in batches the server takes.
    await store.getState().reload();
    expect(ids(store)).toHaveLength(900);
  });
});

describe("a search over every conversation", () => {
  const titled = (n: number) =>
    activeRun("r", n, {
      over: (i) => ({ title: i % 10 === 7 ? `Plot the harbour route ${i}` : `Row ${i}` }),
    });
  const matches = (store: ReturnType<typeof boot>, q: string) =>
    store
      .getState()
      .sessions.filter((s) => matchesSessionQuery(s, q))
      .map((s) => s.sessionId);

  it("finds what no page has loaded, on this server and on a machine", async () => {
    served.set(key(null, "a1"), titled(110));
    served.set(key("M1", "a1"), [
      session("far", { title: "HARBOUR at night", lastActiveAt: "2020-01-01T00:00:00.000Z" }),
      ...activeRun("m", 40, { day: 25 }),
    ]);
    const store = boot(["M1"]);
    await store.getState().reload();
    expect(matches(store, "harbour")).toHaveLength(1);
    expect(await store.getState().searchFor("harbour")).toEqual({ missing: [] });
    expect(matches(store, "harbour")).toHaveLength(12);
    expect(machineForSession("far")).toBe("M1");
  });

  it("leaves every list's prefix as it was: a found row shows in no list but the search's", async () => {
    served.set(key(null, "a1"), titled(110));
    const store = boot();
    await store.getState().reload();
    const before = shown(store, ["a1"]);
    await store.getState().searchFor("harbour");
    expect(shown(store, ["a1"])).toEqual(before);
  });

  it("holds only titles that match: a folder's path that holds the words adds none of its rows", async () => {
    served.set(
      key(null, "a1"),
      activeRun("r", 60, { over: () => ({ workspace: "/harbour", title: "Something else" }) }),
    );
    const store = boot();
    await store.getState().reload();
    await store.getState().searchFor("harbour");
    expect(ids(store)).toHaveLength(10);
  });

  it("keeps what it found through a reload while it is open, and lets it go after", async () => {
    served.set(key(null, "a1"), titled(110));
    const store = boot();
    await store.getState().reload();
    await store.getState().searchFor("harbour");
    await store.getState().reload();
    expect(matches(store, "harbour")).toHaveLength(11);
    store.getState().endSearch();
    await store.getState().reload();
    expect(matches(store, "harbour")).toHaveLength(1);
  });

  it("names the servers it could not ask", async () => {
    served.set(key(null, "a1"), titled(110));
    const store = boot(["M1"], ["M2"]);
    await store.getState().reload();
    const { missing } = await store.getState().searchFor("harbour");
    expect([...missing].sort()).toEqual(["M1", "M2"]);
    expect(matches(store, "harbour")).toHaveLength(11);
    served.delete(key(null, "a1"));
    expect((await store.getState().searchFor("route")).missing).toContain(null);
  });

  it("adds nothing once it was superseded", async () => {
    served.set(key(null, "a1"), titled(110));
    const store = boot();
    await store.getState().reload();
    const stop = new AbortController();
    const asked = store.getState().searchFor("harbour", stop.signal);
    stop.abort();
    await asked;
    expect(matches(store, "harbour")).toHaveLength(1);
  });

  it("does not bring back a conversation deleted or archived while it was asking", async () => {
    const rows = titled(110);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    const asked = store.getState().searchFor("harbour");
    const found = rows.filter((s) => s.title?.includes("harbour")).map((s) => s.sessionId);
    store.getState().remove(found[5]!);
    store.getState().noteListingChange({ kind: "archived", sessionId: found[6]!, projectId: "p" });
    await asked;
    expect(matches(store, "harbour")).not.toContain(found[5]);
    expect(matches(store, "harbour")).not.toContain(found[6]);
    // The announced change lands on its own timer: let it, and the reload it asks for.
    fetch.requests.length = 0;
    await vi.waitFor(() => expect(fetch.requests).not.toHaveLength(0));
  });
});

/** Holds the next sidebar fetch's answer — read from the server now, delivered on release. */
function holdNextBatch(): { release: () => void } {
  let release = () => {};
  let held = false;
  fetch.answer((request) => {
    if (held || !request.path.endsWith("/sessions/batch")) return serve(request);
    held = true;
    const answer = serve(request);
    return new Promise<Response>((resolve) => {
      release = () => resolve(answer);
    });
  });
  return { release: () => release() };
}

describe("news of a Session while an answer read before it is on its way", () => {
  const NOW = "2026-09-30T08:00:00.000Z";
  const news = (sessionId: string): ServerEvent[] => [
    { type: "session_title", sessionId, title: "Renamed" },
    sessionState(sessionId, NOW),
    { type: "session_background", sessionId, processes: 1, subagents: 0 },
    { type: "session_approvals", sessionId, count: 2 },
  ];
  const told = {
    title: "Renamed",
    status: "running",
    lastActiveAt: NOW,
    hasTrace: true,
    backgroundTasks: { processes: 1, subagents: 0 },
    pendingApprovalCount: 2,
  };
  const rowOf = (store: ReturnType<typeof boot>, id: string) =>
    store.getState().sessions.find((s) => s.sessionId === id);
  /** A list of `n`, its rows titled and at rest. */
  async function listed(n: number) {
    const rows = activeRun("r", n, { over: () => ({ title: "Before" }) });
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    return { store, rows };
  }

  it("stands against a reload, for a row held or not, until a later answer", async () => {
    const { store, rows } = await listed(3);
    rows.push(session("fresh", { lastActiveAt: "2026-09-29T00:00:00.000Z" }));
    const hold = holdNextBatch();
    const reload = store.getState().reload();
    // The title alone: a run's start would have the row looked up by itself.
    applyUserEvent(store, [], news("fresh")[0]!, () => undefined);
    for (const event of news("r-01")) applyUserEvent(store, [], event, () => undefined);
    hold.release();
    await reload;
    expect(rowOf(store, "r-01")).toMatchObject(told);
    expect(rowOf(store, "fresh")?.title).toBe("Renamed");

    await store.getState().reload();
    expect(rowOf(store, "r-01")).toMatchObject({ title: "Before", status: "idle" });
  });

  it("stands against a next page", async () => {
    const { store, rows } = await listed(15);
    const below = rows[12]!.sessionId;
    const hold = holdNextBatch();
    const more = store.getState().loadMoreFor(["a1"]);
    store.getState().setTitle(below, "Renamed");
    hold.release();
    await more;
    expect(rowOf(store, below)?.title).toBe("Renamed");
  });

  it("stands against the lookup of a Session that joins the list", async () => {
    const { store, rows } = await listed(15);
    const below = rows[12]!;
    below.lastActiveAt = NOW;
    applyUserEvent(store, [], sessionState(below.sessionId, NOW), () => undefined);
    applyUserEvent(
      store,
      [],
      { type: "session_title", sessionId: below.sessionId, title: "Renamed" },
      () => undefined,
    );
    await vi.waitFor(() => expect(rowOf(store, below.sessionId)).toBeDefined());
    expect(rowOf(store, below.sessionId)?.title).toBe("Renamed");
  });

  it("lets a search show what the server found by a name this list has missed", async () => {
    const { store, rows } = await listed(3);
    rows[1]!.title = "Plot the harbour route";
    await store.getState().searchFor("harbour");
    expect(rowOf(store, "r-01")?.title).toBe("Plot the harbour route");
  });

  it("stands against a search", async () => {
    const { store, rows } = await listed(15);
    const below = rows[12]!.sessionId;
    const hold = holdNextBatch();
    const search = store.getState().searchFor("before");
    store.getState().setTitle(below, "Before and after");
    hold.release();
    await search;
    expect(rowOf(store, below)?.title).toBe("Before and after");
  });

  it("stands when the change was made here", async () => {
    const { store } = await listed(3);
    const hold = holdNextBatch();
    const reload = store.getState().reload();
    const held = rowOf(store, "r-01")!;
    store.getState().replace({ ...held, title: "Renamed", approvalMode: "read-only" });
    hold.release();
    await reload;
    expect(rowOf(store, "r-01")).toMatchObject({ title: "Renamed", approvalMode: "read-only" });
  });

  /** The answers about one Session, each read now and delivered when it is let go. */
  function heldAnswers() {
    const waiting: (() => void)[] = [];
    fetch.answer((request) => {
      if (!request.path.startsWith("/api/sessions/")) return serve(request);
      const id = request.path.slice("/api/sessions/".length);
      const row = served.get(key(null, "a1"))!.find((s) => s.sessionId === id)!;
      Object.assign(row, request.body);
      const answer = json({ session: row });
      return new Promise<Response>((resolve) => waiting.push(() => resolve(answer)));
    });
    return waiting;
  }

  it("stands against the answer to a saved change, whose old name is then no news", async () => {
    const { store, rows } = await listed(3);
    const answers = heldAnswers();
    const saved = patchSession("r-01", { approvalMode: "read-only" });
    // Renamed elsewhere after the server read that row; a reload that knows it is on its way.
    rows[1]!.title = "Renamed";
    const hold = holdNextBatch();
    const reload = store.getState().reload();
    store.getState().setTitle("r-01", "Renamed");
    answers[0]!();
    store.getState().replace((await saved).session);
    const both = { title: "Renamed", approvalMode: "read-only" };
    expect(rowOf(store, "r-01")).toMatchObject(both);
    hold.release();
    await reload;
    expect(rowOf(store, "r-01")).toMatchObject(both);
  });

  it("keeps two changes saved at once, whichever answers last", async () => {
    const { store } = await listed(3);
    const answers = heldAnswers();
    const mode = patchSession("r-01", { approvalMode: "read-only" });
    const name = patchSession("r-01", { title: "Renamed" });
    answers[1]!();
    store.getState().replace((await name).session);
    answers[0]!();
    store.getState().replace((await mode).session);
    expect(rowOf(store, "r-01")).toMatchObject({ title: "Renamed", approvalMode: "read-only" });
  });

  it("keeps the later of two changes to one setting", async () => {
    const { store } = await listed(3);
    const answers = heldAnswers();
    const first = patchSession("r-01", { approvalMode: "read-only" });
    const second = patchSession("r-01", { approvalMode: "always-ask" });
    answers[0]!();
    store.getState().replace((await first).session);
    answers[1]!();
    store.getState().replace((await second).session);
    expect(rowOf(store, "r-01")).toMatchObject({ approvalMode: "always-ask" });
  });

  it("stands against the lookup of a chat opened by its address", async () => {
    const { store, rows } = await listed(15);
    const below = rows[12]!.sessionId;
    const answers = heldAnswers();
    const lookup = getSession(below);
    store.getState().setTitle(below, "Renamed");
    answers[0]!();
    const { session } = await lookup;
    // The page may keep the row until the list has loaded.
    store.getState().setBackgroundTasks(below, { processes: 1, subagents: 0 });
    store.getState().add(session);
    expect(rowOf(store, below)).toMatchObject({
      title: "Renamed",
      backgroundTasks: { processes: 1, subagents: 0 },
    });
  });

  it("asks again when a chat was archived or brought back here", async () => {
    const { store, rows } = await listed(3);
    for (const archived of [true, false]) {
      const hold = holdNextBatch();
      const reload = store.getState().reload();
      rows[1]!.archived = archived;
      store.getState().replace({ ...rowOf(store, "r-01")!, archived });
      hold.release();
      await reload;
      const left = archived ? ["r-00", "r-02"] : ["r-00", "r-01", "r-02"];
      await vi.waitFor(() =>
        expect(store.getState().countsByAgent.get("a1")?.active).toBe(left.length),
      );
      expect(shown(store, ["a1"])).toEqual(left);
    }
  });
});

describe("a Session that becomes active", () => {
  const NOW = "2026-09-30T08:00:00.000Z";
  const LATER = "2026-09-30T08:05:00.000Z";

  it("moves up in place, without a request, when its row is loaded", async () => {
    const rows = activeRun("r", 15);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    applyUserEvent(store, [], sessionState("r-08", NOW), () => undefined);
    expect(fetch.requests).toEqual([]);
    expect(shown(store, ["a1"])[0]).toBe("r-08");
  });

  it("is fetched from the machine that announced it, and shows at the top", async () => {
    const here = activeRun("here", 12, { day: 20 });
    const there = activeRun("there", 12, { day: 19 });
    served.set(key(null, "a1"), here);
    served.set(key("M1", "a1"), there);
    const store = boot(["M1"]);
    await store.getState().reload();
    expect(ids(store)).not.toContain("there-11");
    fetch.requests.length = 0;

    // Resumed from the CLI on M1: it moves above every cursor, so no page will serve it.
    there[11]!.lastActiveAt = NOW;
    applyUserEvent(store, [], sessionState("there-11", NOW), () => undefined, "M1");
    expect(sessionLookups().map((r) => [r.machine, r.path])).toEqual([
      ["M1", "/api/sessions/there-11"],
    ]);
    await adopted(store, "there-11", "M1", NOW);
    expect(machineForSession("there-11")).toBe("M1");
    expect(shown(store, ["a1"])[0]).toBe("there-11");
  });

  it("one run's flips share one lookup, and the newest flip lands on the row", async () => {
    const rows = activeRun("r", 12);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    // The lookup reads the row while it runs; the run ends before the answer arrives.
    rows[11]!.lastActiveAt = NOW;
    rows[11]!.status = "running";
    applyUserEvent(store, [], sessionState("r-11", NOW, "running"), () => undefined);
    applyUserEvent(store, [], sessionState("r-11", LATER, "idle"), () => undefined);
    expect(sessionLookups()).toHaveLength(1);
    await adopted(store, "r-11", null, LATER, "idle");
    expect(sessionLookups()).toHaveLength(1);
    const row = store.getState().sessions.find((s) => s.sessionId === "r-11");
    expect(row?.status).toBe("idle");
    expect(row?.lastActiveAt).toBe(LATER);
  });

  it("another Project's flip is only remembered", () => {
    const store = boot();
    applyUserEvent(store, [], sessionState("elsewhere", NOW, "running", "other"), () => undefined);
    expect(fetch.requests).toEqual([]);
    expect(store.getState().liveStatuses.get("elsewhere")).toBe("running");
  });

  it("an organization's Session, an archived or subagent one, an id deleted here and an id that is gone are never listed, nor asked about twice", async () => {
    served.set(key(null, "a1"), [
      session("desk", { client: "org", lastActiveAt: NOW }),
      // A schedule ran into a Session nobody kept, and a parent's child ran: both run, and
      // neither is the sidebar's.
      session("scheduled", { source: "schedule", archived: true, lastActiveAt: NOW }),
      session("child", { source: "subagent", lastActiveAt: NOW }),
    ]);
    const store = boot();
    store.setState({ sessions: [session("doomed")] });
    store.getState().remove("doomed");
    const all = ["desk", "scheduled", "child", "doomed", "vanished"];
    for (const id of all) applyUserEvent(store, [], sessionState(id, NOW), () => undefined);
    expect(sessionLookups().map((r) => r.path)).toEqual([
      "/api/sessions/desk",
      "/api/sessions/scheduled",
      "/api/sessions/child",
      "/api/sessions/vanished",
    ]);
    await Promise.all(all.map((id) => adopted(store, id, null, NOW)));
    for (const id of all)
      applyUserEvent(store, [], sessionState(id, LATER, "idle"), () => undefined);
    expect(sessionLookups()).toHaveLength(4);
    expect(ids(store)).toEqual([]);
  });

  it("a reload already running when it was fetched keeps it", async () => {
    const rows = activeRun("r", 3);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    // The next reload's pages are read now, before the Session runs, and land only later.
    let release = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    fetch.answer(async (request) => {
      if (!request.path.endsWith("/sessions")) return serve(request);
      const page = await serve(request);
      await gate;
      return page;
    });
    const reloading = store.getState().reload();
    rows.push(session("fresh", { lastActiveAt: NOW }));
    applyUserEvent(store, [], sessionState("fresh", NOW), () => undefined);
    expect(sessionLookups()).toHaveLength(1);
    await adopted(store, "fresh", null, NOW);
    expect(ids(store)).toContain("fresh");
    release();
    await reloading;
    expect(ids(store)[0]).toBe("fresh");
  });
});

describe("the person's archived conversations at work", () => {
  const NOW = "2026-09-30T08:00:00.000Z";
  /** Older than a whole page of conversations; archived by the person while it worked. */
  const archived = (sessionId: string, over: Partial<SessionInfo> = {}) =>
    session(sessionId, {
      source: "user",
      archived: true,
      status: "running",
      lastActiveAt: "2026-09-01T09:00:00.000Z",
      ...over,
    });
  const waiting = (store: ReturnType<typeof boot>) =>
    store
      .getState()
      .sessions.filter(waitsForPerson)
      .map((s) => s.sessionId);
  const approvals = (store: ReturnType<typeof boot>, sessionId: string, count: number) =>
    applyUserEvent(
      store,
      [],
      { type: "session_approvals", sessionId, count } as ServerEvent,
      () => undefined,
    );

  it("wait for the person after a reload, on this server and on a machine, and stay out of every list and total", async () => {
    const rows = activeRun("r", 11);
    served.set(key(null, "a1"), [
      ...rows,
      archived("asks", { pendingApprovalCount: 1 }),
      archived("works"),
      archived("rests", { status: "idle" }),
      archived("a-schedule", { source: "schedule", pendingApprovalCount: 1 }),
      archived("a-desk", { client: "org", pendingApprovalCount: 1 }),
    ]);
    served.set(key("M1", "a1"), [archived("asks-there", { pendingApprovalCount: 2 })]);
    const store = boot(["M1"]);
    await store.getState().reload();
    expect(waiting(store)).toEqual(["asks", "asks-there"]);
    expect(machineForSession("asks-there")).toBe("M1");
    expect(ids(store)).not.toContain("rests");
    // The list, its "more" and its totals are those of the active conversations alone.
    expect(shown(store, ["a1"])).toEqual(rows.slice(0, 10).map((s) => s.sessionId));
    expect(store.getState().countsByAgent.get("a1")).toEqual({ active: 11, archived: 6 });
    expect(store.getState().workspaceCountsByAgent.get("a1")?.["/w"]?.active).toBe(11);
    // One that only worked asks now: nothing is fetched for it.
    fetch.requests.length = 0;
    approvals(store, "works", 1);
    expect(waiting(store)).toEqual(["asks", "works", "asks-there"]);
    expect(fetch.requests).toEqual([]);
  });

  it("are held from the moment one starts to run, and what it asks then reaches it", async () => {
    const resting = archived("resumed", { status: "idle" });
    served.set(key(null, "a1"), [...activeRun("r", 3), resting]);
    const store = boot();
    await store.getState().reload();
    resting.status = "running";
    applyUserEvent(store, [], sessionState("resumed", NOW), () => undefined);
    await adopted(store, "resumed", null, NOW);
    expect(sessionLookups()).toHaveLength(1);
    expect(waiting(store)).toEqual([]);
    approvals(store, "resumed", 1);
    expect(waiting(store)).toEqual(["resumed"]);
    expect(shown(store, ["a1"])).toEqual(["r-00", "r-01", "r-02"]);
    expect(store.getState().countsByAgent.get("a1")).toEqual({ active: 3, archived: 1 });
  });

  it("wait for nobody once the server no longer names them, unless one was heard to run", async () => {
    const rows = [
      archived("answered", { pendingApprovalCount: 1 }),
      archived("heard", { pendingApprovalCount: 1 }),
    ];
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    expect(waiting(store)).toEqual(["answered", "heard"]);
    // Both runs end where this window cannot hear it; then one is heard to run again.
    served.set(
      key(null, "a1"),
      rows.map((s) => ({ ...s, status: "idle", pendingApprovalCount: 0 })),
    );
    applyUserEvent(store, [], sessionState("heard", NOW), () => undefined);
    await store.getState().reload();
    expect(waiting(store)).toEqual(["heard"]);
    expect(store.getState().sessions.find((s) => s.sessionId === "answered")?.status).toBe("idle");
  });
});

describe("the Workspace stamps", () => {
  it("keeps every Session's newest per Workspace for the picker, and the active ones' for the groups' order", async () => {
    answers.set(key(null, "a1"), {
      sessions: [session("own")],
      counts: COUNTS,
      workspaceCounts: { "/w": COUNTS },
      // An archived run made after the conversation: it is the Workspace's newest Session.
      workspaceLatest: { "/w": "2026-09-17T09:00:00.000Z" },
      workspaceLatestActive: { "/w": "2026-09-16T09:00:00.000Z" },
    });
    const store = boot();
    await store.getState().reload();
    expect(store.getState().workspaceLatestByAgent.get("a1")).toEqual({
      "/w": "2026-09-17T09:00:00.000Z",
    });
    expect(store.getState().workspaceLatestActiveByAgent.get("a1")).toEqual({
      "/w": "2026-09-16T09:00:00.000Z",
    });
  });

  it("places the groups by an older server's every-Session stamp, the only one it sends", async () => {
    answers.set(key(null, "a1"), {
      sessions: [session("own")],
      counts: COUNTS,
      workspaceCounts: { "/w": COUNTS },
      workspaceLatest: { "/w": "2026-09-17T09:00:00.000Z" },
    });
    const store = boot();
    await store.getState().reload();
    expect(store.getState().workspaceLatestActiveByAgent.get("a1")).toEqual({
      "/w": "2026-09-17T09:00:00.000Z",
    });
  });
});

describe("archive, unarchive and delete", () => {
  /** One Agent's two conversations on screen, its pages complete, its totals counted. */
  async function onScreen() {
    served.set(key(null, "a1"), [
      session("kept", { lastActiveAt: "2026-09-16T10:00:00.000Z" }),
      session("other", { lastActiveAt: "2026-09-16T09:00:00.000Z" }),
    ]);
    const store = boot();
    await store.getState().reload();
    fetch.requests.length = 0;
    return store;
  }
  const active = (store: ReturnType<typeof boot>) =>
    store.getState().countsByAgent.get("a1")?.active;
  const archivedEvent = (sessionId: string, archived: boolean): ServerEvent => ({
    type: "session_archived",
    sessionId,
    projectId: "p",
    agentId: "a1",
    archived,
  });
  const deletedEvent = (sessionId: string): ServerEvent => ({
    type: "session_deleted",
    sessionId,
    projectId: "p",
  });

  afterEach(() => vi.useRealTimers());

  it("moves a row the page archives out of the sidebar in place, and back on unarchive, the totals in step", async () => {
    const store = await onScreen();
    const kept = store.getState().sessions.find((s) => s.sessionId === "kept")!;
    store.getState().replace({ ...kept, archived: true });
    // Out of the sidebar, still held for the page showing it (which turns into the stub).
    expect(shown(store, ["a1"])).toEqual(["other"]);
    expect(ids(store)).toContain("kept");
    expect(active(store)).toBe(1);
    store.getState().replace({ ...kept, archived: false });
    expect(shown(store, ["a1"])).toEqual(["kept", "other"]);
    expect(active(store)).toBe(2);
    // A row not held yet (a page's row that fell out of a reload) is put in.
    store.getState().replace(session("deep", { lastActiveAt: "2026-09-16T11:00:00.000Z" }));
    expect(shown(store, ["a1"])[0]).toBe("deep");
    expect(fetch.requests).toEqual([]);
  });

  it("flips a held row announced elsewhere, and reloads once for unarchived rows it does not hold", async () => {
    vi.useFakeTimers();
    const store = await onScreen();
    applyUserEvent(store, [], archivedEvent("kept", true), () => undefined);
    // Gathered first: nothing moves until the batch lands.
    expect(shown(store, ["a1"])).toEqual(["kept", "other"]);
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    expect(shown(store, ["a1"])).toEqual(["other"]);
    expect(active(store)).toBe(1);

    // The archive page unarchives three it holds none of: one reload brings them in.
    served
      .get(key(null, "a1"))!
      .push(
        session("u1", { lastActiveAt: "2026-09-16T12:00:00.000Z" }),
        session("u2", { lastActiveAt: "2026-09-16T12:01:00.000Z" }),
        session("u3", { lastActiveAt: "2026-09-16T12:02:00.000Z" }),
      );
    for (const id of ["u1", "u2", "u3"]) {
      applyUserEvent(store, [], archivedEvent(id, false), () => undefined);
    }
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    await vi.runAllTimersAsync();
    expect(fetch.requests.filter((r) => r.path.endsWith("/sessions/batch"))).toHaveLength(1);
    expect(shown(store, ["a1"]).slice(0, 3)).toEqual(["u3", "u2", "u1"]);
  });

  const batches = () => fetch.requests.filter((r) => r.path.endsWith("/sessions/batch"));

  it("reloads once for a burst of archived Sessions of this Project it does not hold, and never for another Project's", async () => {
    vi.useFakeTimers();
    const store = await onScreen();
    // Another tab deleted a Workspace whose rows this one never loaded: only a fetch can say
    // that group's count is now zero.
    for (const id of ["unheld-1", "unheld-2", "unheld-3"]) {
      applyUserEvent(store, [], archivedEvent(id, true), () => undefined);
    }
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    await vi.runAllTimersAsync();
    expect(batches()).toHaveLength(1);

    fetch.requests.length = 0;
    const theirs: ServerEvent = {
      type: "session_archived",
      sessionId: "theirs",
      projectId: "q",
      agentId: "a1",
      archived: true,
    };
    applyUserEvent(store, [], theirs, () => undefined);
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    await vi.runAllTimersAsync();
    expect(batches()).toEqual([]);
  });

  it("takes a group archived whole off the list at once, its unloaded share too, and leaves other groups alone", async () => {
    vi.useFakeTimers();
    // This server: twelve conversations in /w (ten of them on the first page) and an older one
    // in /x; M1 has a /w of its own, a different directory.
    served.set(key(null, "a1"), [
      ...activeRun("w", 12),
      session("x-0", { workspace: "/x", lastActiveAt: "2026-09-01T09:00:00.000Z" }),
    ]);
    served.set(key("M1", "a1"), [session("m-0", { lastActiveAt: "2026-09-19T09:00:00.000Z" })]);
    const store = boot(["M1"]);
    await store.getState().reload();
    fetch.requests.length = 0;
    // The server archived the group before the store is told.
    for (const s of served.get(key(null, "a1"))!) if (s.workspace === "/w") s.archived = true;

    store.getState().archiveGroup(workspaceGroupKey("/w", null));
    const groupKeys = () =>
      completeWorkspaceGroups(
        [],
        aggregateWorkspaceCounts(store.getState().workspaceCountsByAgent),
        new Map(),
      ).map((g) => g.key);
    const here = store
      .getState()
      .sessions.filter((s) => s.workspace === "/w" && machineForSession(s.sessionId) === null);
    expect(here).toHaveLength(10);
    expect(here.filter(isSidebarRow)).toEqual([]);
    expect(store.getState().sessions.find((s) => s.sessionId === "m-0")?.archived).toBe(false);
    expect(groupKeys().sort()).toEqual(["/x", `M1\u0000/w`]);
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(2);

    await vi.runAllTimersAsync();
    expect(
      batches()
        .map((r) => r.machine ?? "here")
        .sort(),
    ).toEqual(["M1", "here"]);
    expect(groupKeys().sort()).toEqual(["/x", `M1\u0000/w`]);
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(2);
  });

  it("keeps the rows of an archived group that came in since, and the group with them", async () => {
    vi.useFakeTimers();
    served.set(key(null, "a1"), activeRun("w", 3));
    const store = boot();
    await store.getState().reload();
    store.getState().archiveGroup(workspaceGroupKey("/w", null), ["w-00"]);
    const rows = store.getState().sessions;
    expect(rows.filter(isSidebarRow).map((s) => s.sessionId)).toEqual(["w-00"]);
    expect(active(store)).toBe(1);
    expect(store.getState().workspaceCountsByAgent.get("a1")?.["/w"]?.active).toBe(1);
  });

  it("does not let a reload already in flight bring an archived group's rows back", async () => {
    vi.useFakeTimers();
    const store = await onScreen();
    const hold = holdNextBatch();
    const reload = store.getState().reload();
    await vi.advanceTimersByTimeAsync(0);
    // That reload has read both conversations as active; then the group is archived.
    expect(batches()).toHaveLength(1);
    for (const s of served.get(key(null, "a1"))!) s.archived = true;
    store.getState().archiveGroup(workspaceGroupKey("/w", null));
    hold.release();
    await reload;
    await vi.runAllTimersAsync();
    expect(store.getState().sessions.filter(isSidebarRow)).toEqual([]);
    expect(active(store)).toBe(0);
  });

  it("asks again about an id it declined while archived, once that Session is unarchived", async () => {
    vi.useFakeTimers();
    // Older than a whole page of conversations, so no first page serves it.
    const late = session("late", {
      source: "api",
      archived: true,
      lastActiveAt: "2026-09-01T09:00:00.000Z",
    });
    served.set(key(null, "a1"), [...activeRun("r", 11), late]);
    const store = boot();
    await store.getState().reload();
    applyUserEvent(store, [], sessionState("late", "2026-09-30T08:00:00.000Z"), () => undefined);
    await adopted(store, "late", null, "2026-09-30T08:00:00.000Z");
    expect(ids(store)).not.toContain("late");
    // Kept now, and running again: the next flip looks it up anew and it joins the list.
    late.archived = false;
    applyUserEvent(store, [], archivedEvent("late", false), () => undefined);
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    await vi.runAllTimersAsync();
    expect(ids(store)).not.toContain("late");
    late.lastActiveAt = "2026-09-30T08:05:00.000Z";
    applyUserEvent(store, [], sessionState("late", late.lastActiveAt), () => undefined);
    await adopted(store, "late", null, late.lastActiveAt);
    expect(shown(store, ["a1"])[0]).toBe("late");
  });

  it("drops and tombstones every deleted Session, held or not, as one batch", async () => {
    vi.useFakeTimers();
    const store = await onScreen();
    for (const id of ["kept", "gone-1", "gone-2"]) {
      applyUserEvent(store, [], deletedEvent(id), () => undefined);
    }
    // Gathered: a batch of announcements is applied together, not one render each.
    expect(ids(store)).toEqual(["kept", "other"]);
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    expect(ids(store)).toEqual(["other"]);
    expect(active(store)).toBe(1);
    for (const id of ["kept", "gone-1", "gone-2"]) {
      expect(store.getState().deletedSessionIds.has(id), id).toBe(true);
    }
    expect(fetch.requests).toEqual([]);
  });

  const withoutRow = (sessionId: string) =>
    served.set(
      key(null, "a1"),
      served.get(key(null, "a1"))!.filter((s) => s.sessionId !== sessionId),
    );

  it("keeps out a Session deleted while a reload that read it was on its way, and asks again", async () => {
    vi.useFakeTimers();
    const store = await onScreen();
    // A new conversation is announced and the list reloads; the server reads it...
    served
      .get(key(null, "a1"))!
      .push(session("fresh", { lastActiveAt: "2026-09-16T11:00:00.000Z" }));
    const hold = holdNextBatch();
    const reload = store.getState().reload();
    // ...then its first Task is refused and it is deleted, before that reload answers.
    withoutRow("fresh");
    applyUserEvent(store, [], deletedEvent("fresh"), () => undefined);
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    hold.release();
    await reload;
    await vi.runAllTimersAsync();
    expect(ids(store)).not.toContain("fresh");
    expect(store.getState().deletedSessionIds.has("fresh")).toBe(true);
    // Asked once more: the late answer's totals counted the Session too.
    expect(fetch.requests.filter((r) => r.path.endsWith("/sessions/batch"))).toHaveLength(2);
    expect(active(store)).toBe(2);
  });

  it("keeps out a Session deleted while a next page that read it was on its way", async () => {
    vi.useFakeTimers();
    const rows = activeRun("r", 15);
    served.set(key(null, "a1"), rows);
    const store = boot();
    await store.getState().reload();
    // Below the first page: no held row stands for it.
    const victim = rows[12]!.sessionId;
    const hold = holdNextBatch();
    const more = store.getState().loadMoreFor(["a1"]);
    withoutRow(victim);
    applyUserEvent(store, [], deletedEvent(victim), () => undefined);
    await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS);
    hold.release();
    await more;
    expect(ids(store)).not.toContain(victim);
    expect(ids(store)).toHaveLength(14);
  });
});

/** A seeded linear congruential generator: deterministic runs whose failures name their seed. */
function lcg(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

describe("property: every list is a prefix of its activity order, and loads only append", () => {
  /** One list the sidebar draws, as the sidebar builds it. */
  interface List {
    name: string;
    agents: string[];
    group?: string;
    /** Whether a row on `source` belongs to the list. */
    holds: (s: SessionInfo, source: string | null) => boolean;
  }

  const STAMPS = [1, 2, 3, 5, 8, 13].map(
    (d) => `2026-09-${String(d).padStart(2, "0")}T00:00:00.000Z`,
  );
  const WORKSPACES = ["/w1", "/w2", "/w3"];

  it(
    "holds over 100 seeded runs of loads, live flips and reloads",
    { timeout: 120_000 },
    async () => {
      for (let seed = 1; seed <= 100; seed += 1) {
        served.clear();
        forgetSessionMachines();
        fetch.requests.length = 0;
        const rand = lcg(seed);
        const int = (n: number) => Math.floor(rand() * n);
        const pick = <T>(xs: readonly T[]): T => xs[int(xs.length)]!;

        const agents = ["a1", "a2", "a3"].slice(0, 1 + int(3));
        const sources: (string | null)[] = rand() < 0.5 ? [null] : [null, "M1"];
        let n = 0;
        for (const source of sources) {
          for (const agentId of agents) {
            served.set(
              key(source, agentId),
              Array.from({ length: int(26) }, () =>
                session(`s${String(n++).padStart(3, "0")}${pick(["a", "B", "c", "D"])}`, {
                  agentId,
                  workspace: pick(WORKSPACES),
                  title: pick(["Harbour", "kitchen", "zoo"]),
                  lastActiveAt: pick(STAMPS),
                  createdAt: pick(STAMPS),
                }),
              ),
            );
          }
        }
        /** Every server row with the machine it is on. */
        const serverRows = () =>
          sources.flatMap((source) =>
            agents.flatMap((agentId) =>
              (served.get(key(source, agentId)) ?? []).map((row) => ({ row, source })),
            ),
          );
        let clock = Date.parse("2026-09-20T00:00:00.000Z");

        const store = boot(sources.includes("M1") ? ["M1"] : [], [], agents);
        await store.getState().reload();

        /** The lists on screen in each grouping mode: time mode's, each Agent's, each Workspace's. */
        const lists = (): List[] => {
          const state = store.getState();
          const wsCounts = aggregateWorkspaceCounts(state.workspaceCountsByAgent);
          const out: List[] = [
            {
              name: "time",
              agents: [...state.countsByAgent]
                .filter(([, counts]) => counts.active > 0)
                .map(([agentId]) => agentId),
              holds: () => true,
            },
            ...agents.map((agentId) => ({
              name: `agent ${agentId}`,
              agents: [agentId],
              holds: (s: SessionInfo) => s.agentId === agentId,
            })),
          ];
          for (const source of sources) {
            for (const path of WORKSPACES) {
              const group = workspaceGroupKey(path, source);
              const contributing = state.sessions
                .filter(
                  (s) => workspaceGroupKey(s.workspace, machineForSession(s.sessionId)) === group,
                )
                .map((s) => s.agentId);
              out.push({
                name: `workspace ${group.replace("\0", ":")}`,
                agents: [
                  ...new Set([...(wsCounts.get(group)?.agents.active ?? []), ...contributing]),
                ],
                group,
                holds: (s, rowSource) => s.workspace === path && rowSource === source,
              });
            }
          }
          return out;
        };
        /** What a list shows. */
        const view = (list: List) => {
          const state = store.getState();
          const rows = state.sessions.filter(
            (s) => sessionCategory(s) === "active" && list.holds(s, machineForSession(s.sessionId)),
          );
          return cutAtWatermark(rows, watermarkFor(state, list.agents, list.group));
        };
        /** The list's true order, from the servers' rows as they stand. */
        const truth = (list: List) =>
          serverRows()
            .filter(({ row, source }) => list.holds(row, source))
            .map(({ row }) => row)
            .sort(compareActivityDesc)
            .map((s) => s.sessionId);

        const say = (step: number, what: string, list: List) =>
          `seed ${seed}, step ${step} (${what}), list ${list.name}`;
        const expectPrefixes = (step: number, what: string) => {
          for (const list of lists()) {
            const shownIds = view(list).map((s) => s.sessionId);
            expect(shownIds, say(step, what, list)).toEqual(truth(list).slice(0, shownIds.length));
          }
        };

        expectPrefixes(0, "first load");
        for (let step = 1; step <= 25; step += 1) {
          const roll = rand();
          if (roll < 0.08) {
            // Opened whole, a list shows its every row, and a reload keeps it so.
            const target = pick(lists());
            await store.getState().loadRestFor(target.agents, target.group);
            const say_ = say(step, `open ${target.name}`, target);
            expect(
              view(target).map((s) => s.sessionId),
              say_,
            ).toEqual(truth(target));
            await store.getState().reload();
            expect(
              view(target).map((s) => s.sessionId),
              say_,
            ).toEqual(truth(target));
            expectPrefixes(step, `open ${target.name}`);
          } else if (roll < 0.16) {
            // A search holds every matching row there is, and moves no list.
            const word = pick(["harb", "KITCHEN", "zo"]);
            await store.getState().searchFor(word);
            const held = new Set(store.getState().sessions.map((s) => s.sessionId));
            for (const { row } of serverRows())
              if (matchesSessionQuery(row, word)) expect(held.has(row.sessionId)).toBe(true);
            expectPrefixes(step, `search ${word}`);
            if (rand() < 0.5) store.getState().endSearch();
          } else if (roll < 0.55) {
            const target = pick(lists());
            const before = new Map(lists().map((list) => [list.name, view(list)]));
            await store.getState().loadMoreFor(target.agents, target.group);
            expectPrefixes(step, `load ${target.name}`);
            for (const list of lists()) {
              const was = before.get(list.name)!;
              const now = view(list);
              const message = say(step, `load ${target.name}`, list);
              // Append-only: what was shown still leads, and every new row sits below it.
              expect(
                now.slice(0, was.length).map((s) => s.sessionId),
                message,
              ).toEqual(was.map((s) => s.sessionId));
              const floor = was.at(-1);
              if (floor !== undefined) {
                for (const row of now.slice(was.length)) {
                  expect(compareActivityDesc(row, floor), message).toBeGreaterThan(0);
                }
              }
              // Progress: the list asked shows a page more, or the rest.
              if (list.name === target.name) {
                const remaining = truth(list).length - was.length;
                expect(now.length - was.length, message).toBeGreaterThanOrEqual(
                  Math.min(SIDEBAR_PAGE_SIZE, remaining),
                );
              }
            }
          } else if (roll < 0.95) {
            const all = serverRows();
            if (all.length === 0) continue;
            const { row, source } = pick(all);
            clock += 60_000;
            row.lastActiveAt = new Date(clock).toISOString();
            const loaded = store.getState().sessions.some((s) => s.sessionId === row.sessionId);
            const lookups = sessionLookups().length;
            applyUserEvent(
              store,
              [],
              sessionState(row.sessionId, row.lastActiveAt),
              () => undefined,
              source,
            );
            // A loaded row moves in place; an unloaded one is looked up, on its own machine.
            expect(sessionLookups().slice(lookups), `seed ${seed}, step ${step}`).toEqual(
              loaded
                ? []
                : [
                    expect.objectContaining({
                      machine: source,
                      path: `/api/sessions/${row.sessionId}`,
                    }),
                  ],
            );
            await adopted(store, row.sessionId, source, row.lastActiveAt);
            expectPrefixes(step, `flip ${row.sessionId}`);
          } else {
            await store.getState().reload();
            expectPrefixes(step, "reload");
          }
        }
      }
    },
  );
});

describe("live statuses outlive the rows", () => {
  const STAMP = "2026-09-16T09:05:00.000Z";
  const stateEvent = (sessionId: string, state: "running" | "idle"): ServerEvent => ({
    type: "session_state",
    sessionId,
    projectId: "p",
    state,
    lastActiveAt: STAMP,
    hasTrace: true,
  });
  const live = (store: ReturnType<typeof boot>) =>
    liveSessionStatuses(store.getState().sessions, store.getState().liveStatuses);

  it("remembers a session_state for a Session no loaded page holds, without inventing a row", async () => {
    // An organization's desk: this Project's, so it is looked up — and never listed.
    served.set(key(null, "a1"), [session("s-desk", { client: "org", orgId: "acme" })]);
    const store = boot();
    store.setState({ sessions: [session("own")] });
    applyUserEvent(store, [], stateEvent("s-desk", "running"), () => undefined);
    await store.getState().adoptLiveSession("s-desk", null, "running", {
      lastActiveAt: STAMP,
      hasTrace: true,
    });
    expect(ids(store)).toEqual(["own"]);
    expect(live(store).get("s-desk")).toBe("running");
    // The run ending is the fact no other channel reports: it must be kept, not dropped as
    // "nothing to draw".
    applyUserEvent(store, [], stateEvent("s-desk", "idle"), () => undefined);
    expect(live(store).get("s-desk")).toBe("idle");
  });

  it("a loaded row's own status wins over an older remembered one", () => {
    const store = boot();
    store.setState({ sessions: [] });
    applyUserEvent(store, [], stateEvent("own", "running"), () => undefined);
    // A list fetch that landed after the event carries the row as it stands now.
    store.setState({ sessions: [session("own", { status: "idle" })] });
    expect(live(store).get("own")).toBe("idle");
  });

  it("a resync forgets them: the flip that ended a run may be among the ones it lost", () => {
    const store = boot();
    store.setState({ reload: vi.fn(() => Promise.resolve()) });
    applyUserEvent(store, [], stateEvent("s-desk", "running"), () => undefined);
    applyUserEvent(store, [], { type: "resync_required" }, () => undefined);
    expect(store.getState().liveStatuses.has("s-desk")).toBe(false);
    expect(live(store).has("s-desk")).toBe(false);
  });

  it("an organization row held for its page does not stand in for them", () => {
    const store = boot();
    store.setState({ reload: vi.fn(() => Promise.resolve()) });
    // The desk the chat page opened while it ran: no list fetch ever refreshes this row, so
    // after a resync its status is as stale as the forgotten entry.
    store.getState().add(session("s-desk", { client: "org", orgId: "acme", status: "running" }));
    applyUserEvent(store, [], { type: "resync_required" }, () => undefined);
    expect(ids(store)).toEqual(["s-desk"]);
    expect(live(store).has("s-desk")).toBe(false);
  });
});

/**
 * A machine's Projects carry THIS server's ids (installing one creates the same Project over
 * there), so the id in an event is as meaningful from a machine as from here.
 */
describe("events arriving from a machine", () => {
  const created = (projectId: string, source: SessionSource = "user"): ServerEvent => ({
    type: "session_created",
    projectId,
    agentId: "a1",
    sessionId: "s1",
    source,
  });

  it.each([
    ["p", "user", 2],
    ["other", "user", 0],
    // What a program opens is archived until kept, and a child is in no list: nothing to fetch.
    ["p", "cli", 0],
    ["p", "api", 0],
    ["p", "subagent", 0],
  ] as const)(
    "a session_created in Project %s for a %s Session reloads the list %i times, from a machine or here",
    (projectId, source, reloads) => {
      const store = boot();
      let count = 0;
      store.setState({
        reload: async () => {
          count += 1;
        },
      });
      applyUserEvent(store, [], created(projectId, source), () => undefined, "M1");
      applyUserEvent(store, [], created(projectId, source), () => undefined, null);
      expect(count).toBe(reloads);
    },
  );
});

describe("a conversation created elsewhere", () => {
  const OLD = "2026-09-16T09:00:00.000Z";
  const NOW = "2026-09-17T09:00:00.000Z";
  const made = (sessionId = "new", over: Partial<SessionInfo> = {}) =>
    session(sessionId, {
      createdAt: NOW,
      lastActiveAt: NOW,
      source: "user",
      hasTrace: false,
      ...over,
    });
  const says = (store: ReturnType<typeof boot>, ev: ServerEvent, source: string | null = null) =>
    applyUserEvent(store, [], ev, () => undefined, source);
  const notice = (row: SessionInfo): ServerEvent => ({
    type: "session_created",
    projectId: row.projectId,
    agentId: row.agentId,
    sessionId: row.sessionId,
    source: row.source ?? "user",
    session: row,
  });
  /** The list gathers such notices for a moment. */
  const joined = () => new Promise((resolve) => setTimeout(resolve, LISTING_CHANGE_DELAY_MS + 10));
  /** `count` older conversations of the server, the newest first. */
  const older = (count: number, over: Partial<SessionInfo> = {}) =>
    Array.from({ length: count }, (_, i) =>
      session(`s-${String(count - i).padStart(3, "0")}`, {
        lastActiveAt: OLD.replace("09:00:00", `08:00:${String(count - i).padStart(2, "0")}`),
        ...over,
      }),
    );
  const open = async (rows: SessionInfo[], machines: string[] = []) => {
    served.set(key(null, "a1"), rows);
    const store = boot(machines);
    await store.getState().reload();
    fetch.requests.length = 0;
    return store;
  };
  const totals = (store: ReturnType<typeof boot>) => ({
    ids: [...store.getState().sessions].sort(serverRecent).map((s) => s.sessionId),
    counts: store.getState().countsByAgent.get("a1"),
    folders: store.getState().workspaceCountsByAgent.get("a1"),
  });
  /** What the list says is what a read of all of it says. */
  const asRead = async (store: ReturnType<typeof boot>, shown = SIDEBAR_PAGE_SIZE) => {
    const before = totals(store);
    await store.getState().reload();
    const read = totals(store);
    expect({ ...before, ids: before.ids.slice(0, shown) }).toEqual(read);
  };

  it.each([
    ["all of it read", 3],
    ["more below", SIDEBAR_PAGE_SIZE + 5],
    ["no conversation yet", 0],
  ])("joins without a request, and the totals are the server's: %s", async (_, count) => {
    const rows = older(count);
    const store = await open(rows);
    rows.push(made("new", { workspace: "/another" }));
    says(store, notice(rows.at(-1)!));
    await joined();
    expect(ids(store)).toContain("new");
    expect(fetch.requests).toEqual([]);
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(count + 1);
    expect(store.getState().workspaceCountsByAgent.get("a1")?.["/another"]?.active).toBe(1);
    expect(store.getState().workspaceLatestActiveByAgent.get("a1")?.["/another"]).toBe(NOW);
    await asRead(store);
  });

  it.each([3, SIDEBAR_PAGE_SIZE + 5])(
    "is counted once when it is said twice, with %i others",
    async (count) => {
      const rows = older(count);
      const store = await open(rows);
      rows.push(made());
      says(store, notice(made()));
      says(store, notice(made()));
      await joined();
      says(store, notice(made()));
      await joined();
      await asRead(store);
      says(store, notice(made()));
      await joined();
      await asRead(store);
    },
  );

  it.each([3, SIDEBAR_PAGE_SIZE + 5])(
    "is counted once when this window made it, whichever word comes first, with %i others",
    async (count) => {
      const rows = older(count);
      const store = await open(rows);
      rows.push(made("one"), made("two"));
      store.getState().add(made("one"));
      says(store, notice(made("one")));
      says(store, notice(made("two")));
      await joined();
      store.getState().add(made("two"));
      expect(fetch.requests).toEqual([]);
      await asRead(store);
    },
  );

  it("that starts at once comes when its state does, running, in one step and without a request", async () => {
    const store = await open(older(2));
    const came: (string | undefined)[] = [];
    const stop = store.subscribe(({ sessions }, { sessions: before }) => {
      if (sessions !== before) came.push(sessions.find((s) => s.sessionId === "new")?.status);
    });
    says(store, notice(made()));
    says(store, {
      type: "session_state",
      sessionId: "new",
      projectId: "p",
      state: "running",
      lastActiveAt: "2026-09-17T09:00:01.000Z",
      hasTrace: true,
    });
    expect(came).toEqual(["running"]);
    await joined();
    stop();
    expect(came).toEqual(["running"]);
    expect(fetch.requests).toEqual([]);
  });

  it("keeps what was heard of it before the notice", async () => {
    const store = await open(older(2));
    const later = "2026-09-17T09:05:00.000Z";
    says(store, { type: "session_title", sessionId: "new", title: "Named" });
    store.getState().setStatus("new", "running", { lastActiveAt: later, hasTrace: true });
    says(store, notice(made()));
    await joined();
    expect(store.getState().sessions.find((s) => s.sessionId === "new")).toMatchObject({
      title: "Named",
      status: "running",
      lastActiveAt: later,
      hasTrace: true,
    });
  });

  it("stays out when it was deleted or archived before the notice", async () => {
    vi.useFakeTimers();
    try {
      const store = await open(older(2));
      const change = { sessionId: "new", projectId: "p", agentId: "a1" };
      says(store, { type: "session_deleted", sessionId: "new", projectId: "p" });
      says(store, notice(made()));
      await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS + 5);
      expect(ids(store)).not.toContain("new");
      says(store, notice(made()));
      await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS + 5);
      expect(ids(store)).not.toContain("new");

      // Deleted while its notice was being gathered.
      says(store, notice(made("brief")));
      await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS / 2);
      says(store, { type: "session_deleted", sessionId: "brief", projectId: "p" });
      const seen: string[] = [];
      const stop = store.subscribe((state) => seen.push(...state.sessions.map((s) => s.sessionId)));
      await vi.advanceTimersByTimeAsync(2 * LISTING_CHANGE_DELAY_MS);
      stop();
      expect(seen).not.toContain("brief");

      served.get(key(null, "a1"))!.push(made("gone", { archived: true }));
      says(store, { ...change, type: "session_archived", sessionId: "gone", archived: true });
      await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS + 5);
      says(store, notice(made("gone")));
      await vi.advanceTimersByTimeAsync(LISTING_CHANGE_DELAY_MS + 5);
      expect(ids(store)).not.toContain("gone");
      await asRead(store);
    } finally {
      vi.useRealTimers();
    }
  });

  it("does not count one again that the list below its first page had counted", async () => {
    const rows = older(SIDEBAR_PAGE_SIZE + 5, { lastActiveAt: "2026-09-18T09:00:00.000Z" });
    rows.push(made());
    const store = await open(rows);
    expect(ids(store)).not.toContain("new");
    says(store, notice(made()));
    await joined();
    expect(ids(store)).toContain("new");
    expect(store.getState().countsByAgent.get("a1")?.active).toBe(SIDEBAR_PAGE_SIZE + 6);
  });

  it("has the list read once more when a read of it is under way, however many join", async () => {
    const rows = older(SIDEBAR_PAGE_SIZE + 5);
    const store = await open(rows);
    const news = ["new", "new-2", "new-3"].map((id) => made(id));
    // Read before the conversations were there, and still on its way as they join.
    let answer = () => {};
    const late = new Promise<void>((resolve) => (answer = resolve));
    fetch.answer(async (request) => {
      const read = await serve(request);
      await late;
      return read;
    });
    const before = store.getState().reload();
    await vi.waitFor(() => expect(fetch.requests).toHaveLength(1));
    fetch.answer(serve);
    rows.push(...news);
    for (const row of news) says(store, notice(row));
    await joined();
    expect(ids(store)).toEqual(expect.arrayContaining(news.map((s) => s.sessionId)));
    answer();
    await before;
    await vi.waitFor(() => expect(fetch.requests).toHaveLength(2));
    await vi.waitFor(() => expect(store.getState().listRound).toBeGreaterThan(1));
    expect(ids(store)).toEqual(expect.arrayContaining(news.map((s) => s.sessionId)));
    await asRead(store);
  });

  it("made here while the list is read, has it read once more: the answer on its way is dropped", async () => {
    const rows = older(2);
    const store = await open(rows);
    rows.push(session("elsewhere", { lastActiveAt: NOW }));
    void store.getState().reload();
    rows.push(made());
    store.getState().add(made());
    await vi.waitFor(() => expect(ids(store)).toContain("elsewhere"));
    expect(ids(store)).toContain("new");
    await asRead(store);
  });

  it("waits for the first list, and is in it", async () => {
    const rows = older(2);
    served.set(key(null, "a1"), rows);
    const store = boot();
    void store.getState().reload();
    rows.push(made());
    says(store, notice(made()));
    await vi.waitFor(() => expect(store.getState().loading).toBe(false));
    await asRead(store);
  });

  it("joins from a machine, and is among what that machine is remembered to hold", async () => {
    served.set(key("M1", "a1"), older(2, { workspace: "/there" }));
    const store = await open([], ["M1"]);
    served.get(key("M1", "a1"))!.push(made("there", { workspace: "/there" }));
    says(store, notice(made("there", { workspace: "/there" })), "M1");
    await joined();
    expect(fetch.requests).toEqual([]);
    expect(machineForSession("there")).toBe("M1");
    expect(cachedMachineSessions("p", "M1").map((s) => s.sessionId)).toContain("there");
    await asRead(store);
  });

  it("stays out of another Project's list, and of one without its Agent", async () => {
    const store = await open(older(1));
    says(store, notice(made("other", { projectId: "q" })));
    says(store, notice(made("stranger", { agentId: "a9" })));
    await joined();
    expect(ids(store)).toEqual(["s-001"]);
    expect(fetch.requests).toEqual([]);
  });

  it("has the whole list read once after events were lost", async () => {
    const rows = older(2);
    const store = await open(rows);
    rows.push(made());
    says(store, { type: "resync_required" });
    await vi.waitFor(() => expect(ids(store)).toContain("new"));
    expect(fetch.requests).toHaveLength(1);
  });
});
