/**
 * The reuse layers the organization read endpoints put around their expensive work, at their
 * edges. A period spend is aggregated once per organization and period, and aggregated again
 * once three seconds have gone by. A call that passes an empty ticket set — the organization's
 * creation run — aggregates every time: an answer built without tickets must neither take nor
 * leave the cached one, because the two differ as soon as a ticket has a session of its own.
 * And the desk and ticket session caches are written as one unit of work, so a failure part-way
 * leaves no row behind; inside a caller's transaction the segment nests, an inner rollback
 * undoes only the segment and the caller still decides.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { ORGANIZATION_SCHEMA } from "@prismshadow/penguin-library-organization/schema";
import { ORG_CONFIG_DEFAULTS, parseTicket } from "@prismshadow/penguin-library-organization/files";
import { UsageRepo } from "@prismshadow/penguin-library-observability/repos/usage";
import { OrgCacheRepo } from "@prismshadow/penguin-library-organization/organizations";
import { computeSpend } from "@prismshadow/penguin-library-organization/runtime/budget";
import type { OrgDeps } from "@prismshadow/penguin-library-organization/runtime/deps";
import { loadOrg } from "@prismshadow/penguin-library-organization/runtime/model";
import type { OrganizationService } from "@prismshadow/penguin-library-organization/runtime/service";
import type {
  OrgFinanceResponse,
  OrgTicketDetail,
  OrgTicketsResponse,
  OrganizationDetail,
} from "@prismshadow/penguin-library-organization/types";
import type { SessionCreateResponse } from "../src/api/types.js";
import { describe, expect, it } from "vitest";
import { apiClient, createTestApp, provisionUser, tokenClient } from "./helpers.js";
import { makeOrgHarness } from "../../../library/organization/test/org-harness.js";

const P = "p1";
const ORG = "acme";
const CEO = "acme_ceo";
const HR = "acme_hr";
const T0 = Date.parse("2026-09-01T01:00:00Z");
const SECOND = 1_000;

/**
 * Counts the period aggregations the service asks for, and the sessions each one covered:
 * the fare is one `costBySession` pass, so the count is what "aggregated once" means.
 */
function countAggregations(service: OrganizationService): {
  calls: number;
  covered: string[][];
  reset: () => void;
} {
  const counter = {
    calls: 0,
    covered: [] as string[][],
    reset: (): void => {
      counter.calls = 0;
      counter.covered.length = 0;
    },
  };
  const deps = (service as unknown as { deps: OrgDeps }).deps;
  const usage = deps.usage;
  const real = usage.costBySession.bind(usage);
  usage.costBySession = async (projectId, sessionIds, fromTs, toTs) => {
    counter.calls++;
    counter.covered.push([...sessionIds]);
    return real(projectId, sessionIds, fromTs, toTs);
  };
  return counter;
}

function freshCache(): { db: ReturnType<typeof openDatabase>; cache: OrgCacheRepo } {
  const db = openDatabase(":memory:", [ORGANIZATION_SCHEMA]);
  return { db, cache: wire(OrgCacheRepo, { db }) };
}

/** Rows the caller wrote before handing over to the sync, counted to see what survived. */
function markerCount(db: ReturnType<typeof openDatabase>): number {
  const row = db.prepare("SELECT count(*) AS n FROM marker").get() as { n: number | bigint };
  return Number(row.n);
}

const deskRows = [
  { sessionId: "session-current", agentId: CEO, current: true },
  { sessionId: "session-previous", agentId: CEO, current: false },
];

/**
 * A harness with one organization already created and its CEO's desk session in hand. The
 * clock is moved past the window of the spend the creation's own detail read cached, so every
 * test below starts from a cold key rather than from the creation's zero.
 */
async function openedOrg(): Promise<{
  h: Awaited<ReturnType<typeof makeOrgHarness>>;
  desk: { sessionId: string };
}> {
  const h = await makeOrgHarness({ nowMs: T0 });
  await h.service.create(P, { orgId: ORG, name: ORG, mission: "Ship it" }, "alice");
  const desk = h.cache.deskSessions(P, ORG).find((r) => r.current);
  if (desk === undefined) throw new Error("the CEO's desk should be in the session cache");
  h.clock.nowMs = T0 + 4 * SECOND;
  return { h, desk };
}

describe("period spend cache", () => {
  it("aggregates once for the same organization and period inside three seconds, and again after them", async () => {
    const { h, desk } = await openedOrg();
    const count = countAggregations(h.service);
    count.reset();

    h.costs.set(desk.sessionId, 5);
    const first = await h.service.finance(P, ORG);
    expect(first.total).toBe(5);
    expect(count.calls).toBe(1);

    // Inside the window the answer of a moment ago stands, however the usage moved meanwhile.
    h.costs.set(desk.sessionId, 9);
    h.clock.nowMs += SECOND;
    const second = await h.service.finance(P, ORG);
    expect(second.total).toBe(5);
    expect(count.calls).toBe(1);

    h.clock.nowMs += 3 * SECOND;
    const third = await h.service.finance(P, ORG);
    expect(third.total).toBe(9);
    expect(count.calls).toBe(2);
  });

  it("keys the cache by period, so another period is aggregated on its own", async () => {
    const { h, desk } = await openedOrg();
    const count = countAggregations(h.service);
    count.reset();

    h.costs.set(desk.sessionId, 5);
    expect((await h.service.finance(P, ORG)).total).toBe(5);
    expect(count.calls).toBe(1);

    h.costs.set(desk.sessionId, 7);
    const august = await h.service.finance(P, ORG, "2026-08");
    expect(august.period).toBe("2026-08");
    expect(august.total).toBe(7); // computed for its own key, not taken from September
    expect(count.calls).toBe(2);

    // Neither key disturbs the other, and a repeat of either is a hit.
    expect((await h.service.finance(P, ORG)).total).toBe(5);
    expect((await h.service.finance(P, ORG, "2026-08")).total).toBe(7);
    expect(count.calls).toBe(2);
  });

  it("aggregates on every call that passes an empty ticket set, and neither reads nor writes the cache", async () => {
    const { h } = await openedOrg();
    const count = countAggregations(h.service);
    await h.service.hire(P, ORG, { newAgent: { agentId: HR }, title: "HR", reportsTo: CEO });
    // A session that belongs to a ticket and to nobody's desk: a reader holding the tickets
    // counts it, a reader holding none cannot see it.
    h.sessions.insert({
      sessionId: "session-ticket-1",
      projectId: P,
      agentId: HR,
      provider: "custom",
      modelId: "m-bench",
      workspace: h.root,
      approvalMode: "allow-all",
      title: null,
      client: "org",
      lastActiveAt: new Date(T0).toISOString(),
      createdAt: new Date(T0).toISOString(),
    });
    const ticket = await h.service.createTicket(P, ORG, { title: "Ship it" }, { userId: "alice" });
    await h.service.attachTicket(P, ORG, ticket.ticketId, "session-ticket-1", {
      userId: "alice",
    });
    h.costs.set("session-ticket-1", 4);
    // Hiring and attaching each answer a read of their own, which cached the spend of that
    // moment; move past their window so this test starts from a cold key.
    h.clock.nowMs += 4 * SECOND;
    count.reset();

    expect((await h.service.finance(P, ORG)).total).toBe(4);
    expect(count.calls).toBe(1);
    expect(count.covered[0]).toContain("session-ticket-1");

    // An empty-ticket-set spend check (as creation's initial dispatch runs) aggregates directly
    // rather than taking the answer cached a moment ago, which included the ticket's session.
    const deps = (h.service as unknown as { deps: OrgDeps }).deps;
    const org = (await loadOrg(deps, P, ORG))!;
    const ticketless = await computeSpend(deps, org, []);
    expect(ticketless.cumulative.get(CEO)).toBe(0);
    expect(count.calls).toBe(2);
    expect(count.covered[1]).not.toContain("session-ticket-1");

    // And it left nothing behind: the next read is still the cached, ticket-aware answer.
    expect((await h.service.finance(P, ORG)).total).toBe(4);
    expect(count.calls).toBe(2);
  });
});

describe("session cache sync", () => {
  it("writes the whole desk segment as one unit of work: a failure part-way leaves no row behind", () => {
    const { db, cache } = freshCache();
    db.exec(
      "CREATE TRIGGER reject_bad BEFORE INSERT ON org_sessions WHEN NEW.session_id = 'bad' " +
        "BEGIN SELECT RAISE(ABORT, 'no room for this row'); END",
    );
    expect(() =>
      cache.syncDeskSessions(P, ORG, [
        { sessionId: "session-one", agentId: CEO, current: true },
        { sessionId: "bad", agentId: CEO, current: false },
        { sessionId: "session-two", agentId: CEO, current: false },
      ]),
    ).toThrow(/no room for this row/);
    // The row written before the failing one is gone too: the segment is one unit, not one
    // transaction per row.
    expect(cache.deskSessions(P, ORG)).toEqual([]);
  });

  it("commits by itself when no caller holds a transaction open", () => {
    const { db, cache } = freshCache();
    cache.syncDeskSessions(P, ORG, deskRows);
    expect(cache.deskSessions(P, ORG)).toHaveLength(2);
    // A transaction left open would make this BEGIN throw, and the rows survive a rollback
    // only because the sync committed them on its own.
    db.exec("BEGIN");
    db.exec("ROLLBACK");
    expect(cache.deskSessions(P, ORG)).toHaveLength(2);
  });

  it("nests in a caller's transaction: its rollback takes the segment, its commit keeps it", () => {
    const { db, cache } = freshCache();
    db.exec("CREATE TABLE marker (v TEXT)");
    db.exec("BEGIN");
    db.exec("INSERT INTO marker (v) VALUES ('outer')");
    cache.syncDeskSessions(P, ORG, deskRows);
    expect(cache.deskSessions(P, ORG)).toHaveLength(2);
    db.exec("ROLLBACK");
    expect(cache.deskSessions(P, ORG)).toEqual([]);
    expect(markerCount(db)).toBe(0);

    db.exec("BEGIN");
    db.exec("INSERT INTO marker (v) VALUES ('kept')");
    cache.syncDeskSessions(P, ORG, deskRows);
    db.exec("COMMIT");
    expect(cache.deskSessions(P, ORG)).toHaveLength(2);
    expect(markerCount(db)).toBe(1);
  });

  it("rolls back only the segment when a row fails inside the caller's transaction", () => {
    const { db, cache } = freshCache();
    db.exec("CREATE TABLE marker (v TEXT)");
    db.exec(
      "CREATE TRIGGER reject_bad BEFORE INSERT ON org_sessions WHEN NEW.session_id = 'bad' " +
        "BEGIN SELECT RAISE(ABORT, 'no room for this row'); END",
    );
    db.exec("BEGIN");
    db.exec("INSERT INTO marker (v) VALUES ('outer')");
    expect(() =>
      cache.syncDeskSessions(P, ORG, [
        { sessionId: "session-one", agentId: CEO, current: true },
        { sessionId: "bad", agentId: CEO, current: false },
      ]),
    ).toThrow(/no room for this row/);
    // The segment is gone; the caller's own write is not, and its transaction is still open
    // (a COMMIT with no transaction would throw here).
    expect(cache.deskSessions(P, ORG)).toEqual([]);
    expect(markerCount(db)).toBe(1);
    db.exec("COMMIT");
    expect(markerCount(db)).toBe(1);
  });

  it("gives the ticket session cache the same one-unit, nestable shape", () => {
    const { db, cache } = freshCache();
    db.exec("CREATE TABLE marker (v TEXT)");
    db.exec(
      "CREATE TRIGGER reject_ticket BEFORE INSERT ON org_ticket_sessions " +
        "WHEN NEW.ticket_id = 'bad' BEGIN SELECT RAISE(ABORT, 'no room for this row'); END",
    );
    expect(() =>
      cache.syncTicketSessions(P, ORG, [
        { ticketId: "t-one", sessionId: "s-one", agentId: CEO },
        { ticketId: "bad", sessionId: "s-two", agentId: CEO },
      ]),
    ).toThrow(/no room for this row/);
    expect(cache.ticketSessions(P, ORG)).toEqual([]);

    db.exec("BEGIN");
    db.exec("INSERT INTO marker (v) VALUES ('outer')");
    cache.syncTicketSessions(P, ORG, [{ ticketId: "t-one", sessionId: "s-one", agentId: CEO }]);
    expect(cache.ticketSessions(P, ORG)).toHaveLength(1);
    db.exec("ROLLBACK");
    expect(cache.ticketSessions(P, ORG)).toEqual([]);
    expect(markerCount(db)).toBe(0);
  });
});

describe("board, detail, and overview consistency over real HTTP routes", () => {
  async function routeFixture() {
    const t = await createTestApp();
    t.deps.serverSettingsRepo.setCompanyMode(true);
    const owner = apiClient(t.app, (await provisionUser(t.app, "olivia")).cookie);
    const projectId = "olivia-default_project";
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "admin" })).status,
    ).toBeLessThan(300);
    const sessionApi = tokenClient(t.app, t.deps.authService.localApiToken()!);
    const deps = (t.deps.orgService as unknown as { deps: OrgDeps }).deps;
    const costs = new Map<string, number>();
    let calls = 0;
    deps.usage.costBySession = async (_projectId, sessionIds) => {
      calls++;
      return {
        bySession: new Map(sessionIds.map((id) => [id, costs.get(id) ?? 0])),
        unpriced: false,
      };
    };

    const openedAt = new Date(T0).toISOString();
    const insertSession = (sessionId: string, agentId: string, workspace: string) =>
      t.deps.sessionsRepo.insert({
        sessionId,
        projectId,
        agentId,
        provider: "custom",
        modelId: "m-org",
        workspace,
        approvalMode: "allow-all",
        title: null,
        client: "org",
        createdAt: openedAt,
        lastActiveAt: openedAt,
      });
    const seedOrg = async (orgId: string, ceoId: string, deskId: string) => {
      const dir = deps.store.dir(projectId, orgId);
      const ws = path.join(dir, "workspace");
      await deps.store.createLayout(dir, openedAt);
      await deps.store.writeConfig(dir, {
        ...ORG_CONFIG_DEFAULTS,
        name: orgId,
        mission: "Ship it",
        timezone: "UTC",
        createdBy: "olivia",
      });
      await deps.store.writeChart(dir, {
        employees: [{ agentId: ceoId, title: "CEO", reportsTo: null, workspace: "." }],
      });
      await deps.store.writeDesks(dir, {
        [ceoId]: { sessionId: deskId, workspace: ws, openedAt, previous: [] },
      });
      insertSession(deskId, ceoId, ws);
      t.deps.orgCacheRepo.syncDeskSessions(projectId, orgId, [
        { sessionId: deskId, agentId: ceoId, current: true },
      ]);
      return dir;
    };

    const deskId = "session-2026-09-01-09-00-00-0abc0001";
    const workId = "session-2026-09-01-09-05-00-0abc0002";
    const acmeDir = await seedOrg(ORG, CEO, deskId);
    insertSession(workId, CEO, path.join(acmeDir, "workspace"));
    const base = `/api/projects/${projectId}/organizations/${ORG}`;
    const readAll = async (ticketId: string, orgBase = base) => ({
      board: (await (await owner.get(`${orgBase}/tickets`)).json()) as OrgTicketsResponse,
      detail: (await (await owner.get(`${orgBase}/tickets/${ticketId}`)).json()) as OrgTicketDetail,
      overview: (await (await owner.get(orgBase)).json()) as OrganizationDetail,
    });
    return {
      t,
      owner,
      sessionApi,
      deps,
      costs,
      projectId,
      base,
      deskId,
      workId,
      seedOrg,
      readAll,
      calls: () => calls,
      resetCalls: () => {
        calls = 0;
      },
    };
  }

  it("exposes fresh ticket state and booked spend without evicting an unrelated org or surviving delete/recreate", async () => {
    const f = await routeFixture();
    try {
      const otherDesk = "session-2026-09-01-09-10-00-0abc0003";
      const otherBase = `/api/projects/${f.projectId}/organizations/other`;
      await f.seedOrg("other", "other_ceo", otherDesk);
      f.costs.set(otherDesk, 7);

      const ticketId = (
        (await (
          await f.owner.post(`${f.base}/tickets`, {
            title: "Alpha",
            owner: `agent:${CEO}`,
            priority: "P2",
          })
        ).json()) as OrgTicketDetail
      ).ticketId;
      await f.owner.post(`${otherBase}/tickets`, { title: "Other", owner: "agent:other_ceo" });
      await f.readAll(ticketId);

      // Same-size atomic rewrite with preserved mtime must not tear detail metadata from body.
      const orgDir = f.deps.store.dir(f.projectId, ORG);
      const found = await f.deps.store.findTicket(orgDir, ticketId);
      if (found === null || !found.parsed.ok) throw new Error("expected ticket on disk");
      const fullPath = path.join(orgDir, found.relPath);
      const before = await fs.stat(fullPath);
      await f.deps.store.writeTicket(orgDir, ticketId, found.column, {
        ...found.parsed.value,
        priority: "P1",
      });
      await fs.utimes(fullPath, before.atime, before.mtime);
      const rewritten = await f.readAll(ticketId);
      expect(rewritten.board.columns.proposed[0]?.priority).toBe("P1");
      expect(rewritten.detail.priority).toBe("P1");
      const bodyParsed = parseTicket(rewritten.detail.body);
      expect(bodyParsed.ok && bodyParsed.value.priority).toBe("P1");

      // Desk move to review books deskId: old pure-TTL cache returned cost 0 across all reads.
      f.costs.set(f.deskId, 5);
      f.costs.set(otherDesk, 99);
      f.resetCalls();
      const submitted = (await (
        await f.sessionApi.post(`${f.base}/tickets/${ticketId}/move`, {
          status: "review",
          sessionId: f.deskId,
        })
      ).json()) as OrgTicketDetail;
      expect(submitted).toMatchObject({ status: "review", sessions: [f.deskId], cost: 5 });
      // moveTicket runs reconcile (bypassing spendCache) then ticket() (warming spendCache);
      // the follow-up board, detail, overview, and unrelated-org reads must add zero passes.
      const afterSubmit = f.calls();
      const afterMove = await f.readAll(ticketId);
      expect(afterMove.board.columns.review[0]).toMatchObject({ status: "review", cost: 5 });
      expect(afterMove.detail).toMatchObject({ status: "review", cost: 5 });
      expect(afterMove.overview.pending.reviewTickets[0]).toMatchObject({ ticketId, cost: 5 });
      expect(
        ((await (await f.owner.get(`${otherBase}/finance`)).json()) as OrgFinanceResponse).total,
      ).toBe(7);
      expect(f.calls()).toBe(afterSubmit);

      // Delete then recreate inside the same account must not resurrect deleted ticket or spend.
      expect((await f.owner.delete(f.base)).status).toBe(200);
      expect(
        ((await (await f.owner.get(`${otherBase}/finance`)).json()) as OrgFinanceResponse).total,
      ).toBe(7);
      expect(f.calls()).toBe(afterSubmit);
      await f.seedOrg(ORG, CEO, "session-2026-09-01-09-15-00-0abc0004");
      expect(((await (await f.owner.get(f.base)).json()) as OrganizationDetail).spend.cost).toBe(0);
      expect(
        ((await (await f.owner.get(`${f.base}/tickets`)).json()) as OrgTicketsResponse).columns
          .review,
      ).toEqual([]);
      expect(f.calls()).toBe(afterSubmit + 1);
    } finally {
      await f.t.cleanup();
    }
  });

  it("attaches one real server session once, prices real usage without leaking unattached spend, and blocks a delayed pre-attach read", async () => {
    const t = await createTestApp();
    try {
      t.deps.serverSettingsRepo.setCompanyMode(true);
      const owner = apiClient(t.app, (await provisionUser(t.app, "olivia")).cookie);
      const projectId = "olivia-default_project";
      expect(
        (await owner.post(`/api/projects/${projectId}/members`, { userId: "admin" })).status,
      ).toBeLessThan(300);
      const sessionApi = tokenClient(t.app, t.deps.authService.localApiToken()!);

      // Local pricing config only (no live model call); real UsageService computes session costs.
      const model = { provider: "custom", modelId: "m-local" };
      expect(
        (
          await owner.put(`/api/projects/${projectId}/models`, {
            providers: {
              custom: { clientType: "mmsp", baseUrl: "http://127.0.0.1:1", apiKey: "sk-local" },
            },
            models: [{ ...model, pricing: { cacheRead: 1, cacheWrite: 2, output: 4 } }],
            defaultModel: model,
          })
        ).status,
      ).toBe(200);
      expect(
        (
          await owner.post(`/api/projects/${projectId}/agents`, {
            agentId: CEO,
            defaultPlugins: false,
          })
        ).status,
      ).toBe(201);

      const createWorkSession = async (): Promise<string> => {
        const res = await owner.post(`/api/projects/${projectId}/agents/${CEO}/sessions`, {});
        expect(res.status).toBe(201);
        return ((await res.json()) as SessionCreateResponse).session.sessionId;
      };
      const workId = await createWorkSession();
      const unattachedId = await createWorkSession();
      const nowIso = new Date().toISOString();
      const period = nowIso.slice(0, 7);
      const date = nowIso.slice(0, 10);

      const deps = (t.deps.orgService as unknown as { deps: OrgDeps }).deps;
      const orgDir = deps.store.dir(projectId, ORG);
      await deps.store.createLayout(orgDir, nowIso);
      await deps.store.writeConfig(orgDir, {
        ...ORG_CONFIG_DEFAULTS,
        name: "Acme",
        mission: "Ship it",
        timezone: "UTC",
        createdBy: "olivia",
      });
      await deps.store.writeChart(orgDir, {
        employees: [{ agentId: CEO, title: "CEO", reportsTo: null, workspace: "." }],
      });

      // Record real token usage: $2 on the work session to attach, $3 on an unrelated session.
      const usageRepo = wire(UsageRepo, { db: t.deps.db });
      for (const [sessionId, cacheWrite] of [
        [workId, 1_000_000],
        [unattachedId, 1_500_000],
      ] as const) {
        usageRepo.insert({
          ts: nowIso,
          date,
          projectId,
          agentId: CEO,
          sessionId,
          originSessionId: null,
          provider: model.provider,
          modelId: model.modelId,
          cacheRead: 0,
          cacheWrite,
          output: 0,
          total: cacheWrite,
        });
      }

      // Pass-through spy/gate over the real UsageService.costBySession.
      const realCost = deps.usage.costBySession.bind(deps.usage);
      let calls = 0;
      let armDelay = false;
      let delayedOnce = false;
      let enteredStale!: () => void;
      let releaseStale!: () => void;
      const staleEntered = new Promise<void>((r) => {
        enteredStale = r;
      });
      const staleGate = new Promise<void>((r) => {
        releaseStale = r;
      });
      deps.usage.costBySession = async (p, sessionIds, fromTs, toTs) => {
        calls++;
        const result = await realCost(p, sessionIds, fromTs, toTs);
        if (armDelay && !delayedOnce) {
          delayedOnce = true;
          enteredStale();
          await staleGate;
        }
        return result;
      };

      const base = `/api/projects/${projectId}/organizations/${ORG}`;
      const ticketId = (
        (await (
          await owner.post(`${base}/tickets`, { title: "Attach", owner: `agent:${CEO}` })
        ).json()) as OrgTicketDetail
      ).ticketId;

      // Prewarm ticket detail, board, and overview: unattached $3 stays outside the org.
      const before = (await (
        await owner.get(`${base}/tickets/${ticketId}`)
      ).json()) as OrgTicketDetail;
      expect(before.sessions).toEqual([]);
      expect(before.history.map((h) => h.action)).toEqual(["created", "assigned"]);
      expect(before.cost).toBe(0);
      expect(
        ((await (await owner.get(`${base}/tickets`)).json()) as OrgTicketsResponse).columns
          .proposed[0]?.cost,
      ).toBe(0);
      expect(((await (await owner.get(base)).json()) as OrganizationDetail).spend.cost).toBe(0);

      // Pause a pre-attach finance read inside real costBySession on the explicit period key.
      armDelay = true;
      const stalePromise = owner.get(`${base}/finance?period=${period}`);
      await staleEntered;

      // Exact route used by `penguin org ticket attach`: updates first read once.
      const callsBeforeAttach = calls;
      const firstAttach = (await (
        await sessionApi.post(`${base}/tickets/${ticketId}/attach`, {
          sessionId: workId,
          agentId: CEO,
        })
      ).json()) as OrgTicketDetail;
      expect(firstAttach.sessions).toEqual([workId]);
      expect(firstAttach.history.filter((h) => h.action === "session_attached")).toHaveLength(1);
      expect(firstAttach.history.at(-1)?.by).toBe(`agent:${CEO}`);
      expect(firstAttach.cost).toBe(2);
      expect(calls).toBe(callsBeforeAttach + 1);

      // Repeating attach is idempotent: no duplicate session/history, no extra spend scan.
      const repeatAttach = (await (
        await sessionApi.post(`${base}/tickets/${ticketId}/attach`, {
          sessionId: workId,
          agentId: CEO,
        })
      ).json()) as OrgTicketDetail;
      expect(repeatAttach.sessions).toEqual([workId]);
      expect(repeatAttach.history.filter((h) => h.action === "session_attached")).toHaveLength(1);
      expect(repeatAttach.cost).toBe(2);
      expect(calls).toBe(callsBeforeAttach + 1);

      // Let the delayed pre-attach read finish; spendEpochs prevents it from poisoning the cache.
      releaseStale();
      expect(((await (await stalePromise).json()) as OrgFinanceResponse).total).toBe(0);

      expect(
        ((await (await owner.get(`${base}/tickets/${ticketId}`)).json()) as OrgTicketDetail).cost,
      ).toBe(2);
      expect(((await (await owner.get(base)).json()) as OrganizationDetail).spend.cost).toBe(2);
      expect(
        ((await (await owner.get(`${base}/finance?period=${period}`)).json()) as OrgFinanceResponse)
          .total,
      ).toBe(2);
    } finally {
      await t.cleanup();
    }
  });
});
