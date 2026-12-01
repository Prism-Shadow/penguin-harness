// @vitest-environment jsdom
/**
 * Boot recovery retries failed Project and Agent lists, and stops when the provider unmounts.
 * A late boot retry must not replace the list read after creating a Project. A dropped Agent
 * reply must not end recovery if the refresh that superseded it also leaves the list missing.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "../src/api/endpoints";
import { ProjectProvider, useProject } from "../src/state/project";
import { mount, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

async function mountProject() {
  let view!: ReturnType<typeof useProject>;
  function Probe() {
    view = useProject();
    return null;
  }
  const mounted = await mount(h(ProjectProvider, null, h(Probe)));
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

  it.each(["identity_changed", "session_revoked"])("boot recovery after %s", async (code) => {
    let projectCalls = 0;
    stubFetch(({ path }) => {
      if (path !== "/api/projects") return json({ agents: [DEFAULT_AGENT] });
      if (++projectCalls === 1) throw new Error(code);
      return json({ projects: [DEFAULT_PROJECT] });
    });

    const { view } = await mountProject();
    await flush();
    expect(projectCalls).toBe(1);
    await flush(1_000);
    expect(projectCalls).toBe(code === "identity_changed" ? 1 : 2);
    expect(view().agents).toEqual(code === "identity_changed" ? [] : [DEFAULT_AGENT]);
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
