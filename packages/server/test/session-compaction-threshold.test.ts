/**
 * GET /api/sessions/:id/context reports where a Session's compaction fires and why there.
 *
 * - Given an Agent that sets no threshold, when two Sessions run on models with a 1M and a 200k
 *   window, then each reports its own automatic threshold.
 * - Given a manual threshold, then both report it as manual, the smaller window capping it.
 * - Given the threshold cleared again, then the report is automatic; given -1, then disabled.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { loadProjectConfig, saveProjectConfig } from "@prismshadow/penguin-core";
import type {
  ProjectCreateResponse,
  SessionContextResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

describe("a Session's compaction threshold in its context report", () => {
  let t: TestApp;
  let alice: ReturnType<typeof apiClient>;
  let projectId: string;

  beforeEach(async () => {
    t = await createTestApp();
    alice = apiClient(t.app, (await provisionUser(t.app, "alice")).cookie);
    const res = await alice.post("/api/projects", { projectId: "alice-threshold", name: "p" });
    projectId = ((await res.json()) as ProjectCreateResponse).project.projectId;
  });
  afterEach(() => t.cleanup());

  it("follows the Session's model while automatic, and the Agent's value when manual or disabled", async () => {
    const proj = await loadProjectConfig(t.root, projectId);
    proj.models = [["wide-1m", 1_000_000] as const, ["narrow-200k", 200_000] as const].map(
      ([model_id, context_window]) => ({
        provider: "custom",
        model_id,
        client_type: "openai-chat",
        base_url: "https://example.com/v1",
        api_key: "sk-test",
        context_window,
      }),
    );
    proj.default_model = { provider: "custom", model_id: "wide-1m" };
    await saveProjectConfig(t.root, projectId, proj);

    const agentUrl = `/api/projects/${projectId}/agents/default_agent`;
    const createSession = async (modelId: string): Promise<string> => {
      const res = await alice.post(`${agentUrl}/sessions`, { provider: "custom", modelId });
      expect(res.status, await res.clone().text()).toBe(201);
      return ((await res.json()) as SessionCreateResponse).session.sessionId;
    };
    const wide = await createSession("wide-1m");
    const narrow = await createSession("narrow-200k");
    const setLimit = async (maxContextLength: number | null): Promise<void> => {
      const res = await alice.put(`${agentUrl}/config`, {
        config: { compaction: { maxContextLength } },
      });
      expect(res.status, await res.clone().text()).toBe(200);
    };
    const report = async (sessionId: string) => {
      const res = await alice.get(`/api/sessions/${sessionId}/context`);
      const body = (await res.json()) as SessionContextResponse;
      return [body.compactionThresholdMode, body.compactionThreshold];
    };

    expect(await report(wide)).toEqual(["automatic", 256_000]);
    expect(await report(narrow)).toEqual(["automatic", 175_000]);

    await setLimit(600_000);
    expect(await report(wide)).toEqual(["manual", 600_000]);
    expect(await report(narrow)).toEqual(["manual", 175_000]);

    await setLimit(null);
    expect(await report(wide)).toEqual(["automatic", 256_000]);

    await setLimit(-1);
    expect(await report(wide)).toEqual(["disabled", null]);
  });
});
