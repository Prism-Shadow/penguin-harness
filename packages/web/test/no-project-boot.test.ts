// @vitest-environment jsdom
/**
 * A user with no Project at all: the page settles instead of loading forever.
 *
 * - Given a server whose Project list is empty, the page boots into the no-Project state: the
 *   Agent and Session lists report loaded and empty, nothing waits.
 * - Given that state, a Project the server lists later (the first start's default_project
 *   finishing) is opened without a reload, with its Agents and its Session list.
 * - Given a user whose only Project goes away, the page lands in the same no-Project state.
 * - The no-Project empty state names the state and opens the create-Project dialog.
 */
import { act, createElement as h } from "react";
import { MemoryRouter, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NoProjectState } from "../src/components/ui/no-project-state";
import { S } from "../src/lib/strings";
import { AuthProvider } from "../src/state/auth";
import { MachinesProvider } from "../src/state/machines";
import { ProjectProvider, useProject } from "../src/state/project";
import { SessionsProvider, useSessions } from "../src/state/sessions";
import { ADMIN_ME } from "./helpers/admin-settings";
import { click, mount, unmountAll } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";
import type { FetchRequest } from "./helpers/fetch";

const PROJECT = {
  projectId: "default_project",
  role: "owner",
  ownerUserId: "admin",
  createdAt: "2026-01-01T00:00:00Z",
};

class SilentEventSource {
  readyState = 0;
  onmessage: unknown = null;
  onopen: unknown = null;
  onerror: unknown = null;
  addEventListener(): void {}
  close(): void {}
}

/** A server holding the Projects `listed` returns, each with one Agent and no Session. */
function server(listed: () => (typeof PROJECT)[]) {
  return stubFetch((request: FetchRequest) => {
    if (request.path === "/api/me") return json(ADMIN_ME);
    if (request.path === "/api/projects") return json({ projects: listed() });
    if (request.path === `/api/projects/${PROJECT.projectId}/agents`) {
      return json({ agents: [{ agentId: "default_agent" }] });
    }
    if (request.path === `/api/projects/${PROJECT.projectId}/sessions/batch`) {
      const entries = (request.body as { requests: Array<{ agentId: string }> }).requests;
      return json({
        results: entries.map(({ agentId }) => ({
          agentId,
          ok: true,
          sessions: [],
          counts: { active: 0, background: 0, archived: 0 },
        })),
      });
    }
    return apiError(404, "not_found");
  });
}

async function mountApp() {
  let project!: ReturnType<typeof useProject>;
  let sessions!: ReturnType<typeof useSessions>;
  function Probe() {
    project = useProject();
    sessions = useSessions();
    return null;
  }
  await mount(
    h(
      AuthProvider,
      null,
      h(
        ProjectProvider,
        null,
        h(MachinesProvider, null, h(SessionsProvider, { userEvents: [], children: h(Probe) })),
      ),
    ),
  );
  return { project: () => project, sessions: () => sessions };
}

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

describe("a user with no Project", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    vi.stubGlobal("EventSource", SilentEventSource);
  });

  afterEach(async () => {
    await unmountAll();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("boots into the no-Project state with nothing left loading", async () => {
    server(() => []);
    const app = await mountApp();
    await flush(100);

    expect(app.project().projectsLoading).toBe(false);
    expect(app.project().currentProject).toBeNull();
    expect(app.project().agentsLoading).toBe(false);
    expect(app.sessions().loading).toBe(false);
    expect(app.sessions().sessions).toEqual([]);
    expect(app.project().noProjects).toBe(true);
  });

  it("opens a Project the server lists later, without a reload", async () => {
    let projects: (typeof PROJECT)[] = [];
    server(() => projects);
    const app = await mountApp();
    await flush(100);
    expect(app.project().currentProject).toBeNull();

    projects = [PROJECT];
    await flush(2_000);

    expect(app.project().currentProject?.projectId).toBe(PROJECT.projectId);
    expect(app.project().noProjects).toBe(false);
    expect(app.project().agents.map((a) => a.agentId)).toEqual(["default_agent"]);
    expect(app.sessions().loading).toBe(false);
  });

  it("keeps the empty state steady while the list is read again", async () => {
    const fetch = server(() => []);
    const app = await mountApp();
    await flush(100);
    const seen: boolean[] = [];
    for (let i = 0; i < 6; i++) {
      await flush(1_000);
      seen.push(app.sessions().loading || app.project().projectsLoading);
    }

    expect(fetch.requests.filter((r) => r.path === "/api/projects").length).toBeGreaterThan(2);
    expect(seen.every((loading) => !loading)).toBe(true);
  });

  it("lands in the no-Project state when the only Project goes away", async () => {
    let projects: (typeof PROJECT)[] = [PROJECT];
    server(() => projects);
    const app = await mountApp();
    await flush(100);
    expect(app.project().currentProject?.projectId).toBe(PROJECT.projectId);

    projects = [];
    await act(async () => {
      await app.project().reloadProjects();
    });
    await flush(100);

    expect(app.project().currentProject).toBeNull();
    expect(app.project().agentsLoading).toBe(false);
    expect(app.sessions().loading).toBe(false);
    expect(app.project().noProjects).toBe(true);
  });
});

describe("the no-Project empty state", () => {
  afterEach(async () => {
    await unmountAll();
  });

  it("says there is no Project and opens the create-Project dialog", async () => {
    let search = "";
    function Where() {
      search = useLocation().search;
      return null;
    }
    const page = await mount(
      h(MemoryRouter, { initialEntries: ["/"] }, h(NoProjectState), h(Where)),
    );

    expect(page.container.textContent).toContain(S.project.none);
    const button = [...page.container.querySelectorAll("button")].find(
      (b) => b.textContent === S.project.create,
    );
    expect(button).toBeDefined();
    await click(button!);

    expect(new URLSearchParams(search).get("newProject")).toBe("1");
  });
});
