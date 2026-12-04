/**
 * Verifies `@penguinharness/rsi-experiment-workbench` is registered in the built-in plugin
 * library, preinstalled on a new Project's `default_agent`, visible in the App Center, and
 * compiles and responds through the real server workbench host.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { apiClient, createTestApp, provisionUser, type TestApp } from "./helpers.js";

describe("RSI Experiment Workbench built-in registration", { timeout: 60_000 }, () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let projectId: string;

  beforeAll(async () => {
    t = await createTestApp();
    const user = await provisionUser(t.app, "owner");
    owner = apiClient(t.app, user.cookie);
    projectId = `${user.user.userId}-default_project`;
  });

  afterAll(async () => {
    await t.cleanup();
  });

  it("preinstalls rsi-experiment on default_agent and serves its UI and /state API", async () => {
    const listRes = await owner.get(`/api/projects/${projectId}/agents/default_agent/workbenches`);
    expect(listRes.status).toBe(200);
    const listed = (await listRes.json()) as {
      workbenches: Array<{ id: string; appCenter?: { show?: boolean; titleZh?: string } }>;
    };
    const wb = listed.workbenches.find((w) => w.id === "rsi-experiment");
    expect(wb).toBeDefined();
    expect(wb?.appCenter?.show).toBe(true);
    expect(wb?.appCenter?.titleZh).toBe("RSI 实验工作台");

    const uiRes = await owner.get(
      `/api/projects/${projectId}/agents/default_agent/workbenches/rsi-experiment/ui/index.html`,
    );
    expect(uiRes.status).toBe(200);
    expect(await uiRes.text()).toContain("Penguin RSI 实验工作台");

    const stateRes = await owner.get(
      `/api/projects/${projectId}/agents/default_agent/workbenches/rsi-experiment/api/workbench/state`,
    );
    expect(stateRes.status, await stateRes.clone().text()).toBe(200);
    const body = (await stateRes.json()) as {
      configured: boolean;
      recent_sessions: unknown[];
      recent_sessions_error: string | null;
    };
    expect(typeof body.configured).toBe("boolean");
    expect(Array.isArray(body.recent_sessions)).toBe(true);
    expect(body.recent_sessions_error).toBeNull();
  });
});
