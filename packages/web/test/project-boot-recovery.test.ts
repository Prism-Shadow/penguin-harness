// @vitest-environment jsdom
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProjectProvider, useProject } from "../src/state/project";
import { mount, unmountAll } from "./helpers/dom";
import { json, stubFetch } from "./helpers/fetch";

function Probe({
  onView,
}: {
  onView: (v: { projectId: string | null; agentCount: number }) => void;
}) {
  const { currentProject, agents } = useProject();
  onView({ projectId: currentProject?.projectId ?? null, agentCount: agents.length });
  return null;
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

    let latest = { projectId: null as string | null, agentCount: 0 };
    await mount(
      h(
        ProjectProvider,
        null,
        h(Probe, {
          onView: (v) => {
            latest = v;
          },
        }),
      ),
    );
    await flush(0);
    expect(projectCalls).toBeGreaterThanOrEqual(1);
    expect(latest.projectId).toBeNull();

    // Server comes back before the 1s backoff retry fires -> recovers automatically.
    const callsAfterFailure = projectCalls;
    failProjects = false;
    await flush(1_000);
    expect(projectCalls).toBeGreaterThan(callsAfterFailure);
    expect(latest.projectId).toBe("default_project");
    expect(latest.agentCount).toBe(1);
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

    let latest = { projectId: null as string | null, agentCount: 0 };
    await mount(
      h(
        ProjectProvider,
        null,
        h(Probe, {
          onView: (v) => {
            latest = v;
          },
        }),
      ),
    );
    await flush(0);
    expect(latest.projectId).toBe("default_project");
    expect(agentCalls).toBeGreaterThanOrEqual(1);
    expect(latest.agentCount).toBe(0);

    const callsAfterFailure = agentCalls;
    failAgents = false;
    await flush(1_000);
    expect(agentCalls).toBeGreaterThan(callsAfterFailure);
    expect(latest.agentCount).toBe(1);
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

    const mounted = await mount(h(ProjectProvider, null, h(Probe, { onView: () => {} })));
    await flush(0);
    expect(projectCalls).toBeGreaterThanOrEqual(1);

    const callsBeforeUnmount = projectCalls;
    await mounted.unmount();
    await flush(5_000);
    expect(projectCalls).toBe(callsBeforeUnmount);
  });
});
