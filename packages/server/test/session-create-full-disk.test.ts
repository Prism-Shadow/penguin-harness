/**
 * A new chat that core cannot create.
 *
 * - Given a full disk, which refuses the chat's folder, the answer is a 507 `disk_full` without
 *   the path, and no Session is left. The same request works once there is room.
 * - Given any other error, the answer stays a 400 `session_create_failed` in core's words.
 */
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import type { AgentOpener } from "@prismshadow/penguin-library-session/agent";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const PROJECT = "fd_owner-default_project";
const MODEL = { provider: "anthropic", modelId: "claude-sonnet-4-6" };

let t: TestApp;
let owner: ReturnType<typeof apiClient>;

beforeAll(async () => {
  t = await createTestApp();
  owner = apiClient(t.app, (await provisionUser(t.app, "fd_owner")).cookie);
  const models = await owner.put(`/api/projects/${PROJECT}/models`, {
    defaultModel: MODEL,
    models: [{ ...MODEL, contextWindow: 128000 }],
  });
  expect(models.status).toBe(200);
});
afterAll(async () => {
  await t.cleanup();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const create = () => owner.post(`/api/projects/${PROJECT}/agents/default_agent/sessions`, MODEL);
/** The next chat's Agent, opened as ever by the Session plugin, refuses to create it. */
const refusedWith = (err: Error) => {
  const opener = t.deps.tree.api<AgentOpener>("AgentOpenerModule", "AgentOpener");
  const open = opener.openExisting.bind(opener);
  vi.spyOn(opener, "openExisting").mockImplementationOnce(async (...args) => {
    const agent = await open(...args);
    vi.spyOn(agent, "createSession").mockRejectedValueOnce(err);
    return agent;
  });
};

it("says that the disk is full, and creates the chat once there is room", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const said = "ENOSPC: no space left on device, mkdir '/somewhere/private'";
  refusedWith(Object.assign(new Error(said), { code: "ENOSPC" }));
  const refused = await create();
  expect(refused.status).toBe(507);
  const answer = await refused.text();
  expect(JSON.parse(answer)).toMatchObject({ error: { code: "disk_full" } });
  expect(answer).not.toContain("/somewhere/private");
  expect(t.deps.sessionsRepo.listByAgent(PROJECT, "default_agent")).toEqual([]);

  expect((await create()).status).toBe(201);
});

it("keeps core's words for any other error", async () => {
  refusedWith(new Error("The workspace does not exist."));
  const refused = await create();
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({
    error: { code: "session_create_failed", message: "The workspace does not exist." },
  });
});
