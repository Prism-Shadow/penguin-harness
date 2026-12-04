/**
 * `listAgentSessions` and `resolveSessionRef` against the real HTTP server (`agentSessionsRoutes`
 * + `SessionService`):
 *
 * - Given an agent holding active `user`, unkept `cli`, archived `user`, `subagent`, and
 *   `company` sessions with distinct `createdAt` vs `lastActiveAt` (including `task-a` and
 *   `task-Z` tied on `lastActiveAt`), when `listAgentSessions` runs, then `subagent` and
 *   `company` sessions are excluded, `cli` and archived `user` sessions are retained with
 *   `archived: true`, and rows come back in `lastActiveAt` descending order with code-point
 *   `sessionId` descending (`task-a` before `task-Z`) breaking ties.
 * - Given imported sessions `task-1` and `task-10` plus `subagent` and `company` sessions on the
 *   real server, when `resolveSessionRef` resolves `"task-1"` or an internal session's fragment,
 *   then `"task-1"` short-circuits without ambiguity and the explicit internal fragments resolve.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionMeta, userText } from "@prismshadow/penguin-core";
import type { ProjectCreateResponse } from "../../src/api/types.js";
import {
  compareSessionActivityDesc,
  getMessages,
  listAgentSessions,
  parseSessionTimestampMs,
  resolveSessionRef,
  ServerClient,
} from "../../src/cli/index.js";
import { withSessionProjectScope } from "@prismshadow/penguin-library-session/repos/sessions";
import {
  apiClient,
  createTestApp,
  provisionUser,
  writeTraceFile,
  type TestApp,
} from "../helpers.js";

const messages = getMessages("en");

describe("CLI session helpers over the real server", () => {
  let app: TestApp;
  let api: ReturnType<typeof apiClient>;
  let cookie: string;
  let projectId: string;
  let agentId: string;
  let attempt = 0;
  let savedToken: string | undefined;
  let savedLang: string | undefined;

  beforeAll(async () => {
    app = await createTestApp();
    const user = await provisionUser(app.app, "cli_disc_owner");
    cookie = user.cookie;
    api = apiClient(app.app, cookie);
    const created = (await (
      await api.post("/api/projects", {
        projectId: "cli_disc_owner-proj",
        name: "CLI Discovery",
      })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
  });

  beforeEach(async () => {
    savedToken = process.env.PENGUIN_API_TOKEN;
    savedLang = process.env.PENGUIN_LANG;
    delete process.env.PENGUIN_API_TOKEN;
    delete process.env.PENGUIN_LANG;
    agentId = `cli_disc_agent_${++attempt}`;
    expect((await api.post(`/api/projects/${projectId}/agents`, { agentId })).status).toBe(201);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    if (savedToken === undefined) delete process.env.PENGUIN_API_TOKEN;
    else process.env.PENGUIN_API_TOKEN = savedToken;
    if (savedLang === undefined) delete process.env.PENGUIN_LANG;
    else process.env.PENGUIN_LANG = savedLang;
    await api.delete(`/api/projects/${projectId}/agents/${agentId}`);
  });

  afterAll(async () => {
    await app.cleanup();
  });

  function makeClient(): ServerClient {
    vi.stubGlobal("fetch", (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      const headers = new Headers(init?.headers);
      headers.set("cookie", cookie);
      return app.app.request(url, { ...init, headers });
    });
    return new ServerClient(
      {
        baseUrl: "http://localhost",
        root: app.root,
        autoStarted: false,
        loopback: false,
        fromRoot: false,
      },
      messages,
    );
  }

  async function seedSession(args: {
    sessionId: string;
    source: string;
    createdAt: string;
    lastActiveAt: string;
    archived?: boolean;
    client?: "org" | "cli";
  }): Promise<string> {
    app.deps.sessionsRepo.insert({
      sessionId: args.sessionId,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-test",
      workspace: "/tmp/ws-cli-disc",
      approvalMode: "allow-all",
      title: null,
      ...(args.client ? { client: args.client } : {}),
      createdAt: args.createdAt,
      lastActiveAt: args.lastActiveAt,
    });
    if (args.archived) {
      app.deps.sessionsRepo.setListing([args.sessionId], "archived", args.createdAt);
    }
    const day = args.createdAt.slice(0, 10);
    await writeTraceFile(app.root, projectId, agentId, day, args.sessionId, 1, [
      sessionMeta({
        session_id: args.sessionId,
        model_id: "m-test",
        provider: "custom",
        model_context_window: 1000,
        system_prompt: "",
        agent_state: "/tmp/a",
        workspace: "/tmp/ws-cli-disc",
        source: args.source as Parameters<typeof sessionMeta>[0]["source"],
      }),
      userText("hello"),
    ]);
    return args.sessionId;
  }

  it("orders user-facing sessions by lastActiveAt desc with code-point sessionId tie-breaking while excluding subagent and company", async () => {
    const olderCreatedActiveLatest = await seedSession({
      sessionId: `session-2026-07-01-09-00-00-aaaa000${attempt}`,
      source: "user",
      createdAt: "2026-07-01T09:00:00.000Z",
      lastActiveAt: "2026-07-10T18:00:00.000Z",
    });
    const cliTieAsciiLow = await seedSession({
      sessionId: `task-Z-${attempt}`,
      source: "cli",
      client: "cli",
      createdAt: "2026-07-05T09:00:00.000Z",
      lastActiveAt: "2026-07-08T12:00:00.000Z",
    });
    const archivedUserTieAsciiHigh = await seedSession({
      sessionId: `task-a-${attempt}`,
      source: "user",
      archived: true,
      createdAt: "2026-07-04T09:00:00.000Z",
      lastActiveAt: "2026-07-08T12:00:00.000Z",
    });
    await seedSession({
      sessionId: `session-2026-07-11-09-00-00-50ba000${attempt}`,
      source: "subagent",
      createdAt: "2026-07-11T09:00:00.000Z",
      lastActiveAt: "2026-07-11T09:00:00.000Z",
    });
    await seedSession({
      sessionId: `session-2026-07-12-09-00-00-c03b000${attempt}`,
      source: "company",
      client: "org",
      createdAt: "2026-07-12T09:00:00.000Z",
      lastActiveAt: "2026-07-12T09:00:00.000Z",
    });

    const listed = await listAgentSessions(makeClient(), projectId, agentId);
    expect(listed.map((s) => s.sessionId)).toEqual([
      olderCreatedActiveLatest,
      archivedUserTieAsciiHigh,
      cliTieAsciiLow,
    ]);
    expect(listed.find((s) => s.sessionId === cliTieAsciiLow)?.archived).toBe(true);
    expect(listed.find((s) => s.sessionId === archivedUserTieAsciiHigh)?.archived).toBe(true);
  });

  it("short-circuits exact imported sessionIds alongside superstrings and resolves explicit subagent and company fragments", async () => {
    await seedSession({
      sessionId: `task-10`,
      source: "user",
      createdAt: "2026-07-06T09:00:00.000Z",
      lastActiveAt: "2026-07-06T09:00:00.000Z",
    });
    await seedSession({
      sessionId: `task-1`,
      source: "user",
      createdAt: "2026-07-03T09:00:00.000Z",
      lastActiveAt: "2026-07-03T09:00:00.000Z",
    });
    const subagent = await seedSession({
      sessionId: `session-2026-07-11-09-00-00-50bb000${attempt}`,
      source: "subagent",
      createdAt: "2026-07-11T09:00:00.000Z",
      lastActiveAt: "2026-07-11T09:00:00.000Z",
    });
    const company = await seedSession({
      sessionId: `session-2026-07-12-09-00-00-c03c000${attempt}`,
      source: "company",
      client: "org",
      createdAt: "2026-07-12T09:00:00.000Z",
      lastActiveAt: "2026-07-12T09:00:00.000Z",
    });

    const client = makeClient();
    await expect(resolveSessionRef(client, projectId, "task-1", messages)).resolves.toBe("task-1");
    await expect(resolveSessionRef(client, projectId, "id/task-1", messages)).resolves.toBe(
      "task-1",
    );
    // Subsequent `/api/sessions/:id` requests carry `x-penguin-host-project`; if bound to another
    // host project, `sessionForwardRoutes` rejects with 404 before any forwarding or route handler,
    // emits `Vary: x-penguin-host-project`, and matches `readableSession`'s 404 message verbatim.
    const okRes = await app.app.request("http://localhost/api/sessions/task-1", {
      headers: { cookie, "x-penguin-host-project": projectId },
    });
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("vary")).toContain("x-penguin-host-project");

    await expect(client.request("GET", "/api/sessions/task-1")).resolves.toMatchObject({
      session: { sessionId: "task-1", projectId },
    });
    client.bindSessionProject("task-1", "other_host_project");
    await expect(client.request("GET", "/api/sessions/task-1")).rejects.toMatchObject({
      status: 404,
      code: "session_not_found",
      detail: "Session does not exist or you do not have access.",
    });

    // Non-admin user receives identical 404 bodies for missing, mismatched, and inaccessible sessions.
    const outsider = await provisionUser(app.app, `cli_disc_outsider_${attempt}`);
    const mismatchRes = await app.app.request("http://localhost/api/sessions/task-1", {
      headers: { cookie: outsider.cookie, "x-penguin-host-project": "other_host_project" },
    });
    const inaccessRes = await app.app.request("http://localhost/api/sessions/task-1", {
      headers: { cookie: outsider.cookie, "x-penguin-host-project": projectId },
    });
    const missingRes = await app.app.request("http://localhost/api/sessions/no-such-id", {
      headers: { cookie: outsider.cookie, "x-penguin-host-project": projectId },
    });
    expect(mismatchRes.status).toBe(404);
    expect(inaccessRes.status).toBe(404);
    expect(missingRes.status).toBe(404);
    const mismatchBody = await mismatchRes.json();
    expect(await inaccessRes.json()).toEqual(mismatchBody);
    expect(await missingRes.json()).toEqual(mismatchBody);

    // `withSessionProjectScope` blocks writes and reads ONLY on the scoped target sessionId (leaving
    // lookups of other sessionIds untouched for cross-project orphan/child checks) and shares its
    // AsyncLocalStorage store across compiled `dist` and workspace `src` modules.
    expect(() =>
      withSessionProjectScope("task-1", "other_host_project", () =>
        app.deps.sessionsRepo.updateTitle("task-1", "Cross-project hijack"),
      ),
    ).toThrow(/Session does not exist or you do not have access/);
    expect(app.deps.sessionsRepo.findById("task-1")?.title).toBeNull();
    withSessionProjectScope("task-1", "other_host_project", () => {
      expect(app.deps.sessionsRepo.findById("task-1")).toBeNull();
      expect(app.deps.sessionsRepo.findById("task-10")?.projectId).toBe(projectId);
    });

    // `/history` returns HTTP 404 JSON (not 200 SSE) on `x-penguin-host-project` mismatch or
    // non-admin inaccessible project, with identical 404 bodies.
    const historyMismatch = await app.app.request("http://localhost/api/sessions/task-1/history", {
      headers: { cookie: outsider.cookie, "x-penguin-host-project": "other_host_project" },
    });
    const historyInaccess = await app.app.request("http://localhost/api/sessions/task-1/history", {
      headers: { cookie: outsider.cookie, "x-penguin-host-project": projectId },
    });
    expect(historyMismatch.status).toBe(404);
    expect(historyInaccess.status).toBe(404);
    expect(await historyInaccess.json()).toEqual(await historyMismatch.json());

    // `markDriven` and `touchLastActive` advance imported non-UTC timestamps (`+08:00`) monotonically.
    app.deps.sessionsRepo.insert({
      sessionId: `tz-adopted-${attempt}`,
      projectId,
      agentId,
      provider: "custom",
      modelId: "m-test",
      workspace: "/tmp/ws-cli-disc",
      approvalMode: "allow-all",
      title: null,
      createdAt: "2026-12-01T22:00:00+08:00",
      lastActiveAt: "2026-12-01T22:00:00+08:00",
    });
    app.deps.sessionsRepo.touchLastActive(`tz-adopted-${attempt}`, "2026-12-01T15:00:00.000Z");
    expect(app.deps.sessionsRepo.findById(`tz-adopted-${attempt}`)?.lastActiveAt).toBe(
      "2026-12-01T15:00:00.000Z",
    );

    // Timestamp parser handles Git space-offset & UTC instants, slash sub-millisecond instants,
    // rejects rollover dates (`Mon Feb 30 ...`, `+9999`), and strips long fractional zero runs linearly.
    expect(parseSessionTimestampMs("2026-12-01 17:49:22 +0800")).toBe(
      Date.parse("2026-12-01T17:49:22.000+08:00"),
    );
    expect(parseSessionTimestampMs("2026-12-01 17:49:22 UTC")).toBe(
      Date.parse("2026-12-01T17:49:22.000Z"),
    );
    expect(
      compareSessionActivityDesc(
        { sessionId: "a", lastActiveAt: "2026/12/01 17:49:22.0009 GMT" },
        { sessionId: "z", lastActiveAt: "2026/12/01 17:49:22.0001 GMT" },
      ),
    ).toBe(-1);
    for (const invalidDate of [
      "2026-02-30Z",
      "2026-02-30",
      "2026-12-01TT10:00Z",
      "2026.02.30",
      "02-30-2026",
      "Feb 30, 2026",
      "30 Feb 2026",
      "Mon Feb 30 17:49:22 2026 +0800",
      "Tue, 01 Dec 2026 17:49:22 +9999",
      "2026/02/30",
    ]) {
      expect(Number.isNaN(parseSessionTimestampMs(invalidDate))).toBe(true);
    }
    const longFracA = {
      sessionId: "frac-a",
      lastActiveAt: `2026-12-01T10:00:00.${"0".repeat(50_000)}2Z`,
    };
    const longFracB = {
      sessionId: "frac-b",
      lastActiveAt: `2026-12-01T10:00:00.${"0".repeat(50_000)}1Z`,
    };
    expect(compareSessionActivityDesc(longFracA, longFracB)).toBe(-1);

    await expect(resolveSessionRef(client, projectId, `50bb000${attempt}`, messages)).resolves.toBe(
      subagent,
    );
    await expect(resolveSessionRef(client, projectId, `c03c000${attempt}`, messages)).resolves.toBe(
      company,
    );
  });
});
