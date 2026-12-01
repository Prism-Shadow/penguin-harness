// @vitest-environment jsdom
/**
 * Boot recovery retries failed Project and Agent lists, and stops when the provider unmounts.
 * A late boot retry must not replace the list read after creating a Project. A dropped Agent
 * reply must not end recovery if the refresh that superseded it also leaves the list missing.
 * After a 1008 close, boot recovers with a renewed cookie for the shell's user, but never
 * reads lists using a cookie for another account or a cookie the server no longer accepts.
 */
import { act, createElement as h, type ComponentProps } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "../src/api/endpoints";
import { ProjectProvider, useProject } from "../src/state/project";
import { FakeSocket } from "./fake-socket";
import { mount, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

async function mountProject(
  props: Omit<ComponentProps<typeof ProjectProvider>, "children"> = {},
  project = { ProjectProvider, useProject },
) {
  let view!: ReturnType<typeof useProject>;
  function Probe() {
    view = project.useProject();
    return null;
  }
  const mounted = await mount(h(project.ProjectProvider, { ...props, children: h(Probe) }));
  return { view: () => view, unmount: mounted.unmount };
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

const DEFAULT_PROJECT = {
  projectId: "default_project",
  role: "owner",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00Z",
};

const DEFAULT_AGENT = {
  agentId: "default_agent",
  name: "General Agent",
  activeSessionCount: 0,
  sessionCount: 0,
  sessionActivity: [],
  toolCount: 0,
  version: 1,
  kernelOutdated: false,
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
};

describe("ProjectProvider boot recovery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
  });

  afterEach(async () => {
    await unmountAll();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("retries initial reloadProjects after a transient network error instead of stranding currentProjectId at null", async () => {
    let failProjects = true;
    let projectCalls = 0;
    stubFetch((req) => {
      if (req.url === "/api/projects") {
        projectCalls += 1;
        if (failProjects) throw new TypeError("Failed to fetch");
        return json({ projects: [DEFAULT_PROJECT] });
      }
      if (req.url === "/api/projects/default_project/agents") {
        return json({ agents: [DEFAULT_AGENT] });
      }
      return json({});
    });

    const { view } = await mountProject();
    await flush();
    expect(projectCalls).toBeGreaterThanOrEqual(1);
    expect(view().currentProject).toBeNull();

    // Server comes back before the 1s backoff retry fires -> recovers automatically.
    const callsAfterFailure = projectCalls;
    failProjects = false;
    await flush(1_000);
    expect(projectCalls).toBeGreaterThan(callsAfterFailure);
    expect(view().currentProject?.projectId).toBe(DEFAULT_PROJECT.projectId);
    expect(view().agents).toHaveLength(1);
  });

  it.each([
    { read: 1, code: "identity_changed" },
    { read: 2, code: "identity_changed" },
    { read: 1, code: "session_revoked" },
    { read: 2, code: "session_revoked" },
  ])("stops when project read $read is refused with $code", async ({ read, code }) => {
    let projectCalls = 0;
    stubFetch(({ path }) => {
      if (path === "/api/me") return json({ user: { userId: DEFAULT_PROJECT.ownerUserId } });
      if (path !== "/api/projects") return json({ agents: [DEFAULT_AGENT] });
      if (++projectCalls === read) throw new Error(code);
      throw new TypeError("Failed to fetch");
    });

    const { view } = await mountProject({ expectedUserId: DEFAULT_PROJECT.ownerUserId });
    await flush(10_000);
    expect(projectCalls).toBe(read);
    expect(view().projects).toEqual([]);
  });

  it.each([
    { session: "renewed for the same user", userId: DEFAULT_PROJECT.ownerUserId, proxy401: false },
    { session: "switched to a different user", userId: "other-account", proxy401: false },
    { session: "unauthorized", userId: null, proxy401: false },
    {
      session: "renewed after a proxy HTML 401",
      userId: DEFAULT_PROJECT.ownerUserId,
      proxy401: true,
    },
  ])(
    "checks identity after a 1008 close when the session is $session",
    async ({ userId, proxy401 }) => {
      FakeSocket.instances = [];
      vi.stubGlobal("WebSocket", FakeSocket);
      vi.resetModules();
      const project = await import("../src/state/project");
      const { getMe } = await import("../src/api/endpoints");
      const { apiSocket } = await import("./socket-stand-in");

      let cookieUserId: string | null = DEFAULT_PROJECT.ownerUserId;
      let proxyUnavailable = false;
      const http = stubFetch(({ path }) => {
        if (path !== "/api/me") throw new Error(`Unexpected HTTP request: ${path}`);
        if (proxyUnavailable) {
          return new Response("<html>Unauthorized</html>", {
            status: 401,
            headers: { "Content-Type": "text/html" },
          });
        }
        return cookieUserId === null
          ? apiError(401, "unauthorized")
          : json({ user: { userId: cookieUserId } });
      });
      const { user } = await getMe();
      const { view } = await mountProject(
        { initialProjectId: DEFAULT_PROJECT.projectId, expectedUserId: user.userId },
        project,
      );
      await flush();
      const first = FakeSocket.instances[0]!;
      first.open();
      const paths = ["/api/projects", `/api/projects/${DEFAULT_PROJECT.projectId}/agents`];
      expect(first.frames().map((frame) => frame.call)).toEqual(
        paths.map((path) => ({ method: "GET", path })),
      );

      cookieUserId = userId;
      first.drop({ code: 1008, reason: "login expired or revoked", wasClean: true });
      await flush();
      if (userId !== null && userId !== user.userId) {
        // A background reconnect may already have authenticated the socket as the new user.
        const beforeReconnect = http.requests.length;
        const ready = apiSocket.ready();
        await flush();
        FakeSocket.instances[1]!.open();
        expect(await ready).toBe(true);
        expect(http.requests.slice(beforeReconnect).map((req) => req.path)).toEqual(["/api/me"]);
      }
      const beforeRetry = http.requests.length;
      proxyUnavailable = proxy401;
      await flush(1_000);
      expect(http.requests.slice(beforeRetry).map((req) => req.path)).toContain("/api/me");
      if (proxy401) {
        expect(FakeSocket.instances).toHaveLength(1);
        expect(view().projects).toEqual([]);
        expect(view().agents).toEqual([]);
        proxyUnavailable = false;
        await flush(2_000);
        expect(http.requests.slice(beforeRetry).map((req) => req.path)).toEqual([
          "/api/me",
          "/api/me",
          "/api/me",
          "/api/me",
        ]);
      }

      if (userId === user.userId) {
        expect(FakeSocket.instances).toHaveLength(2);
        const reconnected = FakeSocket.instances[1]!;
        reconnected.open();
        const frames = reconnected.frames();
        expect(frames.map((frame) => frame.call)).toEqual(
          paths.map((path) => ({ method: "GET", path })),
        );
        reconnected.receive({
          id: frames[0]!.id,
          status: 200,
          headers: {},
          body: { projects: [DEFAULT_PROJECT] },
        });
        reconnected.receive({
          id: frames[1]!.id,
          status: 200,
          headers: {},
          body: { agents: [DEFAULT_AGENT] },
        });
        await flush();
        expect(view().projects).toEqual([DEFAULT_PROJECT]);
        expect(view().agents).toEqual([DEFAULT_AGENT]);
      } else {
        await flush(10_000);
        expect(FakeSocket.instances).toHaveLength(userId === null ? 1 : 2);
        expect(FakeSocket.instances.slice(1).flatMap((ws) => ws.frames())).toEqual([]);
        expect(view().projects).toEqual([]);
        expect(view().agents).toEqual([]);
      }
      expect(http.requests.every((req) => req.path === "/api/me")).toBe(true);
    },
  );

  it("stops retries when the account switches during backoff before any session_revoked rejection", async () => {
    FakeSocket.instances = [];
    vi.stubGlobal("WebSocket", FakeSocket);
    vi.resetModules();
    const project = await import("../src/state/project");
    const { getMe } = await import("../src/api/endpoints");
    const { apiSocket } = await import("./socket-stand-in");

    let cookieUserId = DEFAULT_PROJECT.ownerUserId;
    const http = stubFetch(({ path }) => {
      if (path !== "/api/me") throw new Error(`Unexpected HTTP request: ${path}`);
      return json({ user: { userId: cookieUserId } });
    });
    const { user } = await getMe();
    const { view } = await mountProject(
      { initialProjectId: DEFAULT_PROJECT.projectId, expectedUserId: user.userId },
      project,
    );
    await flush();
    const first = FakeSocket.instances[0]!;
    first.open();
    expect(first.frames()).toHaveLength(2);
    for (const frame of first.frames()) {
      first.receive({
        id: frame.id,
        status: 503,
        headers: {},
        body: { error: { code: "unavailable", message: "Try again" } },
      });
    }
    await flush();

    // Both boot reads are already backing off when revocation and a background reconnect land.
    cookieUserId = "other-account";
    first.drop({ code: 1008, reason: "login expired or revoked", wasClean: true });
    const ready = apiSocket.ready();
    await flush();
    const reconnected = FakeSocket.instances[1]!;
    reconnected.open();
    expect(await ready).toBe(true);

    const beforeRetry = http.requests.length;
    await flush(1_000);
    expect(http.requests.slice(beforeRetry).map((req) => req.path)).toEqual(["/api/me", "/api/me"]);
    await flush(10_000);
    expect(http.requests).toHaveLength(beforeRetry + 2);
    expect(reconnected.frames()).toEqual([]);
    expect(view().projects).toEqual([]);
    expect(view().agents).toEqual([]);
  });

  it("retries boot after a transient proxy HTML 401", async () => {
    let projectCalls = 0;
    stubFetch(({ path }) => {
      if (path !== "/api/projects") return json({});
      if (++projectCalls === 1) {
        return new Response("<html>Unauthorized</html>", {
          status: 401,
          headers: { "Content-Type": "text/html" },
        });
      }
      return json({ projects: [DEFAULT_PROJECT] });
    });

    const { view } = await mountProject();
    await flush();
    expect(view().currentProject).toBeNull();
    await flush(1_000);
    expect(view().currentProject?.projectId).toBe(DEFAULT_PROJECT.projectId);
  });

  it("keeps the list and selection from a post-create refresh when a boot retry answers late", async () => {
    const retry = Promise.withResolvers<Response>();
    const created = { ...DEFAULT_PROJECT, projectId: "new_project" };
    let projectReads = 0;
    let listed = [DEFAULT_PROJECT];
    stubFetch(({ path, method }) => {
      if (path === "/api/projects") {
        if (method === "POST") {
          listed = [...listed, created];
          return json({ project: created }, 201);
        }
        if (++projectReads === 1) throw new TypeError("Failed to fetch");
        if (projectReads === 2) return retry.promise;
        return json({ projects: listed });
      }
      if (path.endsWith("/agents")) return json({ agents: [DEFAULT_AGENT] });
      return json({});
    });

    const { view } = await mountProject();
    await flush(1_000);
    expect(projectReads).toBe(2);

    await act(async () => {
      const { project } = await createProject({ projectId: created.projectId });
      await view().reloadProjects();
      view().setCurrentProjectId(project.projectId);
    });
    expect(view().currentProject?.projectId).toBe(created.projectId);

    await act(async () => {
      retry.resolve(json({ projects: [DEFAULT_PROJECT] }));
    });
    expect(view().projects.map((project) => project.projectId)).toEqual([
      DEFAULT_PROJECT.projectId,
      created.projectId,
    ]);
    expect(view().currentProject?.projectId).toBe(created.projectId);
  });

  it("retries initial reloadAgents after a transient network error", async () => {
    let failAgents = true;
    let agentCalls = 0;
    stubFetch((req) => {
      if (req.url === "/api/projects") {
        return json({ projects: [DEFAULT_PROJECT] });
      }
      if (req.url === "/api/projects/default_project/agents") {
        agentCalls += 1;
        if (failAgents) throw new TypeError("Failed to fetch");
        return json({ agents: [DEFAULT_AGENT] });
      }
      return json({});
    });

    const { view } = await mountProject();
    await flush();
    expect(view().currentProject?.projectId).toBe(DEFAULT_PROJECT.projectId);
    expect(agentCalls).toBeGreaterThanOrEqual(1);
    expect(view().agents).toHaveLength(0);

    const callsAfterFailure = agentCalls;
    failAgents = false;
    await flush(1_000);
    expect(agentCalls).toBeGreaterThan(callsAfterFailure);
    expect(view().agents).toHaveLength(1);
  });

  it("recovers when a newer Agent refresh supersedes the boot read but fails", async () => {
    const boot = Promise.withResolvers<Response>();
    const newer = Promise.withResolvers<Response>();
    let agentCalls = 0;
    stubFetch(({ path }) => {
      if (path === "/api/projects") return json({ projects: [DEFAULT_PROJECT] });
      if (path === "/api/projects/default_project/agents") {
        if (++agentCalls === 1) return boot.promise;
        if (agentCalls === 2) return newer.promise;
        return json({ agents: [DEFAULT_AGENT] });
      }
      return json({});
    });

    const { view } = await mountProject();
    await flush();
    expect(agentCalls).toBe(1);

    await act(async () => {
      const refresh = view().reloadAgents();
      boot.resolve(json({ agents: [DEFAULT_AGENT] }));
      // An unanswered refresh still owns the read; a boot retry must not supersede it.
      await vi.advanceTimersByTimeAsync(1_000);
      expect(agentCalls).toBe(2);
      newer.resolve(apiError(503, "unavailable"));
      await expect(refresh).rejects.toThrow("unavailable");
    });
    expect(view().agents).toHaveLength(0);

    await flush(2_000);
    expect(view().agents.map((agent) => agent.agentId)).toEqual([DEFAULT_AGENT.agentId]);
  });

  it("cancels pending boot retry timer on unmount", async () => {
    let projectCalls = 0;
    stubFetch((req) => {
      if (req.url === "/api/projects") {
        projectCalls += 1;
        throw new TypeError("Failed to fetch");
      }
      return json({});
    });

    const { unmount } = await mountProject();
    await flush();
    expect(projectCalls).toBeGreaterThanOrEqual(1);

    const callsBeforeUnmount = projectCalls;
    await unmount();
    await flush(5_000);
    expect(projectCalls).toBe(callsBeforeUnmount);
  });
});
