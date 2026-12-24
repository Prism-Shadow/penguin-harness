// @vitest-environment jsdom
/**
 * Boot recovery for ProjectProvider: a list of Projects or Agents that could not be read is read again
 * at a growing distance for as long as it is missing, stops on auth/identity errors, ignores stale
 * responses, and cancels on unmount.
 *
 * - Given a read that fails, the list is `loading` until it has been missing for 2 s; then the failure
 *   is said and stands through the reads that follow, until one of them brings the list.
 * - Given a refusal (403), it is said at once and nothing is asked again.
 * - Given the server away and back, a missing list is read at once.
 * - Given lists that are there, a later read that fails changes nothing.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "../src/api/endpoints";
import { apiSocket } from "./socket-stand-in";
import { ProjectProvider, useProject } from "../src/state/project";
import { mount, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

async function mountProject() {
  let view!: ReturnType<typeof useProject>;
  function Probe() {
    view = useProject();
    return null;
  }
  const mounted = await mount(h(ProjectProvider, { children: h(Probe) }));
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

  it("retries initial project and agent loads after transient failures", async () => {
    let failProjects = true;
    let failAgents = true;
    stubFetch(({ path }) => {
      if (path === "/api/projects") {
        if (failProjects) throw new TypeError("Failed to fetch");
        return json({ projects: [DEFAULT_PROJECT] });
      }
      if (path === "/api/projects/default_project/agents") {
        if (failAgents) throw new TypeError("Failed to fetch");
        return json({ agents: [DEFAULT_AGENT] });
      }
      return json({});
    });

    const { view } = await mountProject();
    await flush();
    expect(view().currentProject).toBeNull();

    failProjects = false;
    await flush(1_000);
    expect(view().currentProject?.projectId).toBe(DEFAULT_PROJECT.projectId);
    expect(view().agents).toHaveLength(0);

    failAgents = false;
    await flush(1_000);
    expect(view().agents).toHaveLength(1);
  });

  it("stops retrying on 401 and goes on at a growing distance for the rest", async () => {
    let calls = 0;
    stubFetch(({ path }) => {
      if (path === "/api/projects") {
        calls += 1;
        return apiError(401, "unauthorized");
      }
      return json({});
    });
    await mountProject();
    await flush(10_000);
    expect(calls).toBe(1);
    await unmountAll();

    calls = 0;
    stubFetch(({ path }) => {
      if (path === "/api/projects") {
        calls += 1;
        throw new TypeError("Failed to fetch");
      }
      return json({});
    });
    await mountProject();
    await flush(60_000);
    // At 0, 1, 3, 7, 12, 22 and 52 s, and then once a minute.
    expect(calls).toBe(7);
    await flush(120_000);
    expect(calls).toBe(9);
  });

  it("says a list that stays missing, through the reads after it, until it is there", async () => {
    let fails = true;
    const agents = "/api/projects/default_project/agents";
    let failing = "/api/projects";
    stubFetch(({ path }) => {
      if (fails && path === failing) return apiError(500, "internal");
      if (path === "/api/projects") return json({ projects: [DEFAULT_PROJECT] });
      if (path === agents) return json({ agents: [DEFAULT_AGENT] });
      return json({});
    });
    const { view } = await mountProject();
    await flush();
    await flush(1_000);
    expect(view().projectsLoading).toBe(true);
    expect(view().projectsFailure).toBeNull();
    await flush(2_000);
    for (const ms of [0, 4_000, 5_000]) {
      await flush(ms);
      expect(view().projectsLoading).toBe(false);
      expect(view().projectsFailure?.cause).toMatchObject({ status: 500 });
      expect(view().noProjects).toBe(false);
    }
    failing = agents;
    await flush(10_000);
    expect(view().projectsFailure).toBeNull();
    expect(view().currentProject?.projectId).toBe(DEFAULT_PROJECT.projectId);
    expect(view().agentsLoading).toBe(true);
    await flush(3_000);
    expect(view().agentsLoading).toBe(false);
    expect(view().agentsFailure?.cause).toMatchObject({ status: 500 });

    fails = false;
    await act(async () => view().reloadAgents());
    expect(view().agentsFailure).toBeNull();
    expect(view().agents).toHaveLength(1);
  });

  it("says a refusal at once and asks no more", async () => {
    let calls = 0;
    stubFetch(({ path }) => {
      if (path !== "/api/projects") return json({});
      calls += 1;
      return apiError(403, "forbidden");
    });
    const { view } = await mountProject();
    await flush();
    expect(view().projectsFailure?.cause).toMatchObject({ status: 403 });
    await flush(60_000);
    expect(calls).toBe(1);
  });

  it("reads a missing list at once when the server is back", async () => {
    let tell: () => void = () => undefined;
    const onAway = vi.spyOn(apiSocket, "onAway").mockImplementation((listener) => {
      tell = listener;
      return () => undefined;
    });
    let fails = true;
    stubFetch(({ path }) => {
      if (path !== "/api/projects") return json({ agents: [DEFAULT_AGENT] });
      return fails ? apiError(500, "internal") : json({ projects: [DEFAULT_PROJECT] });
    });
    const { view } = await mountProject();
    await flush(12_500);
    expect(view().projectsFailure).not.toBeNull();
    fails = false;
    tell();
    await flush(0);
    expect(view().projectsFailure).toBeNull();
    expect(view().currentProject?.projectId).toBe(DEFAULT_PROJECT.projectId);
    onAway.mockRestore();
  });

  it("keeps lists that are there when a later read fails", async () => {
    let fails = false;
    stubFetch(({ path }) => {
      if (fails) return apiError(500, "internal");
      return path === "/api/projects"
        ? json({ projects: [DEFAULT_PROJECT] })
        : json({ agents: [DEFAULT_AGENT] });
    });
    const { view } = await mountProject();
    await flush();
    fails = true;
    await act(async () => {
      await view()
        .reloadProjects()
        .catch(() => undefined);
      await view()
        .reloadAgents()
        .catch(() => undefined);
    });
    await flush(60_000);
    expect(view().projects).toHaveLength(1);
    expect(view().agents).toHaveLength(1);
    expect(view()).toMatchObject({
      projectsLoading: false,
      projectsFailure: null,
      agentsLoading: false,
      agentsFailure: null,
    });
  });

  it("keeps the list from a newer reloadProjects when a stale boot retry resolves late", async () => {
    const retry = Promise.withResolvers<Response>();
    const created = { ...DEFAULT_PROJECT, projectId: "new_project" };
    let reads = 0;
    let listed = [DEFAULT_PROJECT];
    stubFetch(({ path, method }) => {
      if (path === "/api/projects") {
        if (method === "POST") {
          listed = [...listed, created];
          return json({ project: created }, 201);
        }
        if (++reads === 1) throw new TypeError("Failed to fetch");
        if (reads === 2) return retry.promise;
        return json({ projects: listed });
      }
      return json({ agents: [DEFAULT_AGENT] });
    });

    const { view } = await mountProject();
    await flush(1_000);
    await act(async () => {
      const { project } = await createProject({ projectId: created.projectId });
      await view().reloadProjects();
      view().setCurrentProjectId(project.projectId);
    });
    await act(async () => {
      retry.resolve(json({ projects: [DEFAULT_PROJECT] }));
    });
    expect(view().projects.map((p) => p.projectId)).toEqual(["default_project", "new_project"]);
    expect(view().currentProject?.projectId).toBe("new_project");
  });

  it("cancels pending boot retry timer on unmount", async () => {
    let calls = 0;
    stubFetch(({ path }) => {
      if (path === "/api/projects") {
        calls += 1;
        throw new TypeError("Failed to fetch");
      }
      return json({});
    });
    const { unmount } = await mountProject();
    await flush();
    const before = calls;
    await unmount();
    await flush(5_000);
    expect(calls).toBe(before);
  });

  it("cancels pending boot retry when the socket identity switches during backoff", async () => {
    apiSocket.identityIs("alice");
    let calls = 0;
    stubFetch(({ path }) => {
      if (path === "/api/projects") {
        calls += 1;
        if (calls === 1) throw new TypeError("Failed to fetch");
        return json({ projects: [{ ...DEFAULT_PROJECT, projectId: "bob_project" }] });
      }
      return json({});
    });
    const { view } = await mountProject();
    await flush();
    expect(calls).toBe(1);
    apiSocket.identityIs("bob");
    await flush(10_000);
    expect(calls).toBe(1);
    expect(view().projects).toEqual([]);
    apiSocket.identityChanged();
  });
});
