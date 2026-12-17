// @vitest-environment jsdom
/**
 * The cost a conversation's header shows is the one the server that runs the Session priced
 * (library/session/src/web/chat/session/session-usage-read.ts, header-stats.ts).
 *
 * - Given a Session on a machine, its usage row is read from that machine and nothing is asked of
 *   this server; given one of this server's own, it is read here.
 * - Given a finished Task whose running estimate used the stored (peak) rate, when the machine's
 *   row priced the same usage off-peak at half, the header settles on the machine's figure.
 * - Given a Session whose server has no row yet, nothing is read off another Session's row.
 * - The row is the Session's own read, never its Agent's whole per-Session list — unless the
 *   Session's machine runs a server from before that read, which answers it 404: its row is then
 *   taken out of that list.
 */
import { afterEach, describe, expect, it } from "vitest";
import type { UsageGroupRow } from "@prismshadow/penguin-server/api";
import { readSessionUsage } from "@prismshadow/penguin-library-session/web/chat/session/session-usage-read";
import {
  advanceCostStat,
  applyUsageFetch,
  createCostStatHold,
} from "@prismshadow/penguin-library-session/web/chat/header-stats";
import { forgetSessionMachines, rememberSessionMachine } from "@prismshadow/penguin-web/internal";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";

const PROJECT = "proj";
const AGENT = "lf_lab";
const MACHINE = "QS7J4YVgSovi-Z2c";
const REMOTE = "sess-remote";
const LOCAL = "sess-local";

afterEach(() => forgetSessionMachines());

const row = (key: string, cost: number): UsageGroupRow => ({
  key,
  cacheRead: 1200,
  cacheWrite: 300,
  output: 90,
  total: 1590,
  requests: 3,
  cost,
  hasUncosted: false,
});

/** The rows each server records: the machine its Session's, this server its own. */
const recorded = (machine: string | null) =>
  machine === MACHINE ? [row(REMOTE, 0.0166)] : [row(LOCAL, 0.5)];

/** The Agent's per-Session list, the dashboard read (and an older server's only one). */
const agentList = (machine: string | null) =>
  json({
    summary: {},
    groupBy: "session",
    groups: recorded(machine),
    granularity: "day",
    series: [],
  });

/** Each server answers the per-Session usage it records, through the Session's own read. */
function usageServers() {
  return stubFetch((request) => {
    const own = /^\/api\/projects\/[^/]+\/usage\/sessions\/([^/]+)$/.exec(request.path);
    if (own === null) return agentList(request.machine);
    const id = decodeURIComponent(own[1]!);
    return json({ usage: recorded(request.machine).find((r) => r.key === id) ?? null });
  });
}

/** A machine on a server from before the Session's own read: the route does not exist there. */
function olderMachine() {
  return stubFetch((request) =>
    request.path.includes("/usage/sessions/")
      ? apiError(404, "not_found")
      : agentList(request.machine),
  );
}

describe("a Session's usage row", () => {
  it("is read from the machine the Session runs on, and this server's own from here", async () => {
    const fetch = usageServers();
    rememberSessionMachine(REMOTE, MACHINE);
    rememberSessionMachine(LOCAL, null);

    expect(await readSessionUsage(PROJECT, { sessionId: REMOTE, agentId: AGENT })).toMatchObject({
      key: REMOTE,
      cost: 0.0166,
    });
    expect(await readSessionUsage(PROJECT, { sessionId: LOCAL, agentId: AGENT })).toMatchObject({
      key: LOCAL,
      cost: 0.5,
    });
    expect(fetch.requests.map((r) => [r.machine, r.path])).toEqual([
      [MACHINE, `/api/projects/${PROJECT}/usage/sessions/${REMOTE}`],
      [null, `/api/projects/${PROJECT}/usage/sessions/${LOCAL}`],
    ]);
  });

  it("is taken out of the Agent's list when the Session's machine predates the Session's own read", async () => {
    const fetch = olderMachine();
    rememberSessionMachine(REMOTE, MACHINE);

    expect(await readSessionUsage(PROJECT, { sessionId: REMOTE, agentId: AGENT })).toMatchObject({
      key: REMOTE,
      cost: 0.0166,
    });
    expect(fetch.requests.map((r) => [r.machine, r.path, r.query.get("agentId")])).toEqual([
      [MACHINE, `/api/projects/${PROJECT}/usage/sessions/${REMOTE}`, null],
      [MACHINE, `/api/projects/${PROJECT}/usage`, AGENT],
    ]);
  });

  it("settles the header on the machine's off-peak figure rather than the peak-rate estimate", async () => {
    usageServers();
    rememberSessionMachine(REMOTE, MACHINE);
    const hold = createCostStatHold();
    const observe = (taskOpen: boolean, liveUsd: number | null) =>
      advanceCostStat(hold, {
        sessionId: REMOTE,
        taskCount: 1,
        taskOpen,
        loading: false,
        liveUsd,
        currency: "USD",
      });
    // The Task ran with the stored peak rate: its estimate is what the header shows meanwhile.
    observe(true, 0.0332);
    observe(false, null);
    expect(hold.shownUsd).toBeCloseTo(0.0332);

    applyUsageFetch(
      hold,
      REMOTE,
      await readSessionUsage(PROJECT, { sessionId: REMOTE, agentId: AGENT }),
    );
    observe(false, null);
    expect(hold.shownUsd).toBeCloseTo(0.0166);
  });

  it("is none for a Session its server has no row for yet", async () => {
    usageServers();
    rememberSessionMachine("sess-new", MACHINE);
    expect(await readSessionUsage(PROJECT, { sessionId: "sess-new", agentId: AGENT })).toBeNull();
  });
});
