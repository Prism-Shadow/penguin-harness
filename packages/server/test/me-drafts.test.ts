/**
 * GET|PATCH /api/me/drafts — the deletion cascade: drafts of a Session go when the Session
 * is deleted, the new-conversation draft of a Project goes when the Project is deleted.
 * It is a cross-domain round trip (the sessions/projects routes and the drafts store), so
 * it stays with the server; the store's own read/write/refuse/bound behaviour is covered
 * by the auth domain library's own me-drafts.test.ts.
 *
 * - Given drafts of a Session and of a Project, when the Session is deleted, then every draft
 *   naming it goes and no other; when the Project is deleted,
 *   then its new-conversation draft goes too.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  DraftsResponse,
  ProjectCreateResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

type Client = ReturnType<typeof apiClient>;

async function draftsOf(api: Client): Promise<Record<string, unknown>> {
  const res = await api.get("/api/me/drafts");
  expect(res.status).toBe(200);
  return ((await res.json()) as DraftsResponse).drafts;
}

describe("/api/me/drafts", () => {
  let t: TestApp;

  beforeEach(async () => {
    t = await createTestApp();
  });
  afterEach(async () => {
    await t.cleanup();
  });

  it("drops every draft of a deleted Session, then of a deleted Project", async () => {
    const owner = apiClient(t.app, (await provisionUser(t.app, "cat")).cookie);
    const { project } = (await (
      await owner.post("/api/projects", { projectId: "cat-drafts", name: "drafts" })
    ).json()) as ProjectCreateResponse;
    await owner.put(`/api/projects/${project.projectId}/models`, {
      defaultModel: { provider: "anthropic", modelId: "claude-sonnet-4-6" },
      models: [{ provider: "anthropic", modelId: "claude-sonnet-4-6" }],
    });
    const created = await owner.post(
      `/api/projects/${project.projectId}/agents/default_agent/sessions`,
      {},
    );
    expect(created.status).toBe(201);
    const { session } = (await created.json()) as SessionCreateResponse;

    await owner.patch("/api/me/drafts", {
      drafts: {
        [`session:${session.sessionId}`]: { text: "unsent" },
        [`chat:${project.projectId}`]: { text: "new conversation" },
        "session:session-elsewhere": { text: "another Session's" },
      },
    });

    expect((await owner.delete(`/api/sessions/${session.sessionId}`)).status).toBe(204);
    expect(Object.keys(await draftsOf(owner)).sort()).toEqual([
      `chat:${project.projectId}`,
      "session:session-elsewhere",
    ]);

    expect((await owner.delete(`/api/projects/${project.projectId}`)).status).toBe(204);
    expect(Object.keys(await draftsOf(owner))).toEqual(["session:session-elsewhere"]);
  });

  it("keeps the drafts a page from before the update sends beside the answers of an A2UI form", async () => {
    const owner = apiClient(t.app, (await provisionUser(t.app, "dog")).cookie);
    const sent = await owner.patch("/api/me/drafts", {
      drafts: {
        "a2ui:session-1:block": { v: 1, at: 1, state: {} },
        "session:session-1": { text: "hi" },
      },
    });
    expect(sent.status).toBe(204);
    expect(await draftsOf(owner)).toEqual({ "session:session-1": { text: "hi" } });
  });
});
