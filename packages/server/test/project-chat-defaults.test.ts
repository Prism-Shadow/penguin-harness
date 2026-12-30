/**
 * A Project's new-chat defaults (GET|PUT /api/projects/:p/chat-defaults, the `[default_chat]`
 * block of .project_config.toml) and the narrow default-model switch (PUT
 * /api/projects/:p/models/default).
 *
 * - Any member reads (an absent block is an empty object); only the owner writes, and a
 *   non-member cannot tell the Project exists.
 * - A PUT replaces the whole block: an omitted key clears it, an empty body removes it.
 * - The write is read-modify-write: models, credentials and the name survive, and a config
 *   carrying the block still parses back whole.
 * - An approval mode the file misspells is served as `always-ask` with the setting as written, for
 *   the settings page to name, and the server's log says once which file and value it is; the next
 *   PUT writes the block anew.
 * - agentId must name an Agent of the Project; enum values are validated (thinkingLevel
 *   `none` included).
 * - The default-model switch writes the same top-level `default_model` the models page keeps:
 *   the response mirrors GET models, credentials survive, a pair outside the models table is
 *   a 400, and it is owner-only.
 *
 * One app for the file; every case works in a Project of its own.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import type {
  ChatDefaultsDto,
  DefaultModelResponse,
  ErrorBody,
  ModelsResponse,
  ProjectCreateResponse,
} from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** What GET serves beside the block: the sandbox policy a new Session starts with (read-only). */
const SERVED = {
  sandbox: {
    mode: "danger-full-access",
    network: "open",
    confinementSupported: false,
    noNetworkSupported: false,
    localNetworkSupported: false,
    maskPathsSupported: false,
    unavailableBackends: [],
    // The Sandbox card's presets table rides beside it (session-sandbox.test.ts pins its rows).
    presets: expect.any(Array),
    // Nothing saved: the Sandbox card's switch is off.
    switchOn: false,
  },
};

/** The file's app and its three users; every case below works in a Project of its own. */
let t: TestApp;
let owner: ReturnType<typeof apiClient>;
let member: ReturnType<typeof apiClient>;
let outsider: ReturnType<typeof apiClient>;

beforeAll(async () => {
  t = await createTestApp();
  const a = await provisionUser(t.app, "owner_a");
  const b = await provisionUser(t.app, "member_b");
  const c = await provisionUser(t.app, "outsider_c");
  owner = apiClient(t.app, a.cookie);
  member = apiClient(t.app, b.cookie);
  outsider = apiClient(t.app, c.cookie);
});
afterAll(async () => {
  await t.cleanup();
});

describe("project chat defaults", () => {
  let projectId: string;
  let url: string;

  // Every case works in a Project of its own.
  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    // createProject provisions the built-in default_agent, so a valid agentId exists.
    const created = (await (
      await owner.post("/api/projects", { projectId: `owner_a-shared_${projects}`, name: "Shared" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    url = `/api/projects/${projectId}/chat-defaults`;
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "member_b" })).status,
    ).toBe(201);
  });

  it("any member reads; an absent block is an empty object; a non-member gets 404", async () => {
    const res = await member.get(url);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(SERVED);
    expect((await outsider.get(url)).status).toBe(404);
  });

  it("owner PUT round-trips all four fields; the toml carries [default_chat]", async () => {
    const body: ChatDefaultsDto = {
      agentId: "default_agent",
      workspace: "/tmp/anywhere", // not validated as an existing directory (a prefill only)
      approvalMode: "always-ask",
      thinkingLevel: "high",
    };
    const put = await owner.put(url, body);
    expect(put.status).toBe(200);
    expect(await put.json()).toEqual(body);
    expect(await (await member.get(url)).json()).toEqual({ ...body, ...SERVED });

    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).toContain("[default_chat]");
    expect(toml).toContain('agent_id = "default_agent"');
    expect(toml).toContain('thinking_level = "high"');
  });

  it("serves a misspelled approval mode as always-ask, quoted as written, until a PUT replaces it", async () => {
    const said = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await owner.put(url, { approvalMode: "read-only" })).status).toBe(200);
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    const text = await fs.readFile(file, "utf8");
    await fs.writeFile(file, text.replace('"read-only"', '"readonly"'));
    expect(await (await member.get(url)).json()).toEqual({
      approvalMode: "always-ask",
      approvalModeUnread: 'approval_mode = "readonly"',
      ...SERVED,
    });
    expect((await owner.get(url)).status).toBe(200);
    const lines = said.mock.calls.map(([line]) => String(line)).filter((l) => l.includes(file));
    expect(lines).toEqual([expect.stringMatching(/approval_mode = "readonly".*always-ask/)]);
    // What the settings page sends once a person picks the mode they meant.
    const put = await owner.put(url, { approvalMode: "read-only" });
    expect(await put.json()).toEqual({ approvalMode: "read-only" });
  });

  it("PUT is whole-block replace: an omitted key clears it; an empty body removes the block", async () => {
    expect(
      (await owner.put(url, { agentId: "default_agent", approvalMode: "read-only" })).status,
    ).toBe(200);
    // Replace with a different subset: the previous keys must be gone.
    const second = await owner.put(url, { thinkingLevel: "low" });
    expect(await second.json()).toEqual({ thinkingLevel: "low" });
    expect(await (await owner.get(url)).json()).toEqual({ ...{ thinkingLevel: "low" }, ...SERVED });
    // Empty body: the block disappears from the toml entirely.
    expect(await (await owner.put(url, {})).json()).toEqual({});
    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).not.toContain("default_chat");
  });

  it("owner only: a member PUT gets 403, a non-member 404 (existence is not leaked)", async () => {
    expect((await member.put(url, { thinkingLevel: "low" })).status).toBe(403);
    expect((await outsider.put(url, { thinkingLevel: "low" })).status).toBe(404);
    expect(await (await owner.get(url)).json()).toEqual({ ...{}, ...SERVED });
  });

  it("agentId must reference an existing Agent of the Project (400 unknown_agent)", async () => {
    const res = await owner.put(url, { agentId: "ghost_agent" });
    expect(res.status).toBe(400);
    expect(((await res.json()) as ErrorBody).error.code).toBe("unknown_agent");
    // An id that is not even shaped like one gets the same 400 before any path is built.
    expect((await owner.put(url, { agentId: "../escape" })).status).toBe(400);
    expect(await (await owner.get(url)).json()).toEqual({ ...{}, ...SERVED });
  });

  it("rejects invalid enum values with 400", async () => {
    expect((await owner.put(url, { approvalMode: "yolo" })).status).toBe(400);
    expect((await owner.put(url, { thinkingLevel: "extreme" })).status).toBe(400);
    expect((await owner.put(url, { thinkingLevel: 3 })).status).toBe(400);
    expect(await (await owner.get(url)).json()).toEqual({ ...{}, ...SERVED });
  });

  it("stores thinkingLevel 'none' as the default for a model that can turn thinking off", async () => {
    const res = await owner.put(url, { thinkingLevel: "none" });
    expect(res.status).toBe(200);
    expect(await (await owner.get(url)).json()).toMatchObject({ thinkingLevel: "none" });
  });

  it("keeps models, credentials and the name — the write is read-modify-write", async () => {
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models`, {
          defaultModel: { provider: "custom", modelId: "m-1" },
          models: [{ provider: "custom", modelId: "m-1", apiKey: "sk-super-secret-key-123456" }],
        })
      ).status,
    ).toBe(200);

    expect((await owner.put(url, { approvalMode: "deny-all" })).status).toBe(200);

    const models = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    expect(models.defaultModel).toEqual({ provider: "custom", modelId: "m-1" });
    expect(models.models).toHaveLength(1);
    // The key is masked on read, so assert on the file: a replacing write would drop it.
    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).toContain("sk-super-secret-key-123456");
    expect(toml).toContain('name = "Shared"');
    expect(toml).toContain('approval_mode = "deny-all"');
  });

  it("a concurrent rename and chat Save both survive", async () => {
    const [rename, save] = await Promise.all([
      owner.patch(`/api/projects/${projectId}`, { name: "Renamed" }),
      owner.put(url, { workspace: "/srv/concurrent" }),
    ]);
    expect([rename.status, save.status]).toEqual([200, 200]);
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    expect(await fs.readFile(file, "utf8")).toContain('name = "Renamed"');
    expect(await (await member.get(url)).json()).toMatchObject({ workspace: "/srv/concurrent" });
  });

  it("a config carrying [default_chat] still parses back whole (the table never swallows scalars)", async () => {
    // Defaults written BEFORE a name rewrite: the later RMW re-renders the whole file, and
    // the [default_chat] table must end up below the re-appended scalar keys.
    expect((await owner.put(url, { workspace: "/srv/data" })).status).toBe(200);
    expect((await owner.patch(`/api/projects/${projectId}`, { name: "Renamed" })).status).toBe(200);
    expect(await (await owner.get(url)).json()).toEqual({
      ...{ workspace: "/srv/data" },
      ...SERVED,
    });
    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).toContain('name = "Renamed"');
  });
});

describe("models default (narrow default-model switch)", () => {
  let projectId: string;
  let url: string;

  // Every case works in a Project of its own.
  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", { projectId: `owner_a-models_${projects}`, name: "Models" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    url = `/api/projects/${projectId}/models/default`;
    // Two configured models, m-1 as the default, a credential to preserve.
    expect(
      (
        await owner.put(`/api/projects/${projectId}/models`, {
          defaultModel: { provider: "custom", modelId: "m-1" },
          models: [
            { provider: "custom", modelId: "m-1", apiKey: "sk-super-secret-key-123456" },
            { provider: "custom", modelId: "m-2" },
          ],
        })
      ).status,
    ).toBe(200);
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "member_b" })).status,
    ).toBe(201);
  });

  it("saves the chat block and model as one choice; clearing the block keeps the model", async () => {
    const defaults = `/api/projects/${projectId}/chat-defaults`;
    const file = path.join(t.root, "projects", projectId, ".project_config.toml");
    const before = await fs.readFile(file, "utf8");
    const model = { provider: "custom", modelId: "m-2" };
    const choice = { agentId: "default_agent", defaultModel: model };
    expect((await member.put(defaults, choice)).status).toBe(403);
    expect((await owner.put(defaults, { ...choice, agentId: "ghost" })).status).toBe(400);
    expect((await owner.put(defaults, { ...choice, defaultModel: null })).status).toBe(400);
    expect(
      (
        await owner.put(defaults, {
          ...choice,
          defaultModel: { ...model, modelId: "gone" },
        })
      ).status,
    ).toBe(400);
    expect(await fs.readFile(file, "utf8")).toBe(before);

    expect(await (await owner.put(defaults, choice)).json()).toEqual(choice);
    expect(await (await member.get(defaults)).json()).toEqual({ ...choice, ...SERVED });
    expect(await (await owner.get(`/api/projects/${projectId}/models`)).json()).toMatchObject({
      defaultModel: model,
    });
    expect((await owner.put(defaults, {})).status).toBe(200);
    expect(await (await member.get(defaults)).json()).toEqual({ ...SERVED, defaultModel: model });
    expect(await fs.readFile(file, "utf8")).toContain("sk-super-secret-key-123456");
  });

  it("owner flips the default; the response mirrors GET models' defaultModel; credentials survive", async () => {
    const res = await owner.put(url, { provider: "custom", modelId: "m-2" });
    expect(res.status).toBe(200);
    expect((await res.json()) as DefaultModelResponse).toEqual({
      defaultModel: { provider: "custom", modelId: "m-2" },
    });
    const models = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    expect(models.defaultModel).toEqual({ provider: "custom", modelId: "m-2" });
    expect(models.models.find((m) => m.modelId === "m-2")?.isDefault).toBe(true);
    // RMW: the other entry's inline credential is untouched.
    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).toContain("sk-super-secret-key-123456");
  });

  it("400 when the pair is not in the models table (a mismatched provider included)", async () => {
    expect((await owner.put(url, { provider: "custom", modelId: "nope" })).status).toBe(400);
    // The bare id exists but under another provider: exact pair matching, no fuzzy fallback.
    expect((await owner.put(url, { provider: "openai", modelId: "m-2" })).status).toBe(400);
    // Half a reference is a shape error, not a lookup.
    expect((await owner.put(url, { provider: "custom" })).status).toBe(400);
    const models = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    expect(models.defaultModel).toEqual({ provider: "custom", modelId: "m-1" });
  });

  it("owner only: a member gets 403, a non-member 404", async () => {
    expect((await member.put(url, { provider: "custom", modelId: "m-2" })).status).toBe(403);
    expect((await outsider.put(url, { provider: "custom", modelId: "m-2" })).status).toBe(404);
  });
});
