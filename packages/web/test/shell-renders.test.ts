// @vitest-environment jsdom
/**
 * Opening a conversation says again what the shell already knows: its Agent, and the conversation
 * the dock's panels hang on. The whole shell reads both, so neither may render it for nothing.
 *
 * - Given an Agent in use, a conversation that names the same one renders no reader of the Project
 *   again; one that names another Agent does, and it is the current one then.
 * - Given a panel whose offer is asked again and still stands, no reader of the panels renders
 *   again; one whose offer ends does, and the panel is gone from its list.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { registerDockPanel, useDockPanels } from "../src/lib/dock-panel-registry";
import { AuthProvider } from "../src/state/auth";
import { ProjectProvider, useProject } from "../src/state/project";
import { ADMIN_ME } from "./helpers/admin-settings";
import { mount, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

describe("the shell while a conversation opens", () => {
  beforeEach(() => localStorage.clear());
  afterEach(async () => {
    await unmountAll();
    vi.unstubAllGlobals();
  });

  it("is not rendered again by a conversation of the Agent in use", async () => {
    stubFetch(({ path }) => {
      if (path === "/api/me") return json(ADMIN_ME);
      if (path === "/api/projects")
        return json({ projects: [{ projectId: "p", role: "owner", ownerUserId: "admin" }] });
      if (path === "/api/projects/p/agents")
        return json({ agents: [{ agentId: "default_agent" }, { agentId: "other" }] });
      return apiError(404, "not_found");
    });
    let project!: ReturnType<typeof useProject>;
    let renders = 0;
    function Shell() {
      project = useProject();
      renders += 1;
      return null;
    }
    await mount(h(AuthProvider, null, h(ProjectProvider, null, h(Shell))));
    await waitFor(() => project.currentAgent !== null && !project.agentsLoading);
    await act(async () => project.setCurrentAgentId("default_agent"));
    renders = 0;
    await act(async () => project.setCurrentAgentId("default_agent"));
    expect(renders).toBe(0);
    await act(async () => project.setCurrentAgentId("other"));
    expect(renders).toBeGreaterThan(0);
    expect(project.currentAgent?.agentId).toBe("other");
  });

  it("is not rendered again by an offer that still stands", async () => {
    let offered = true;
    let askAgain = () => {};
    const unregister = registerDockPanel({
      id: "test.offered",
      label: () => "Offered",
      icon: () => null,
      order: 1,
      Body: () => null,
      offered: () => offered,
      subscribeOffered: (listener) => {
        askAgain = listener;
        return () => {};
      },
    });
    let listed: string[] = [];
    let renders = 0;
    function Shell() {
      listed = useDockPanels().map((panel) => panel.id);
      renders += 1;
      return null;
    }
    await mount(h(Shell));
    expect(listed).toContain("test.offered");
    renders = 0;
    await act(async () => askAgain());
    expect(renders).toBe(0);
    offered = false;
    await act(async () => askAgain());
    expect(listed).not.toContain("test.offered");
    unregister();
  });
});
