/**
 * Renaming a Project (PATCH /api/projects/:projectId): the display name is the only mutable
 * field, since the id names the directory, the Workspace paths and every stored reference.
 *
 * - The owner renames: the response, the Project list and the toml carry the new name, trimmed.
 * - The write is read-modify-write: models and their credentials survive.
 * - Only the owner renames; a member gets 403 and a non-member 404 (existence is not leaked).
 * - A missing, blank or over-long name is refused.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import type { ModelsResponse } from "@prismshadow/penguin-library-model";
import type {
  ProjectCreateResponse,
  ProjectUpdateResponse,
  ProjectsResponse,
} from "@prismshadow/penguin-library-project/projects-routes";
import { makeProjectHarness, type ApiClient, type ProjectHarness } from "./standalone-app.js";

describe("project rename", () => {
  let t: ProjectHarness;
  let owner: ApiClient;
  let member: ApiClient;
  let outsider: ApiClient;
  let projectId: string;

  beforeAll(async () => {
    t = await makeProjectHarness();
    owner = t.client(await t.user("owner_a"));
    member = t.client(await t.user("member_b"));
    outsider = t.client(await t.user("outsider_c"));
  });
  afterAll(async () => {
    await t.cleanup();
  });

  // Every case works in a Project of its own.
  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", { projectId: `owner_a-shared_${projects}`, name: "Before" })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "member_b" })).status,
    ).toBe(201);
  });

  it("owner renames: the response, the Project list and the toml all carry the new name", async () => {
    t.syncedProjects.length = 0;
    const res = await owner.patch(`/api/projects/${projectId}`, { name: "After" });
    expect(res.status).toBe(200);
    expect(t.syncedProjects).toContain(projectId);
    expect(((await res.json()) as ProjectUpdateResponse).project).toMatchObject({
      projectId,
      name: "After",
      role: "owner",
    });

    const list = (await (await owner.get("/api/projects")).json()) as ProjectsResponse;
    expect(list.projects.find((p) => p.projectId === projectId)?.name).toBe("After");

    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).toContain('name = "After"');
    expect(toml).not.toContain("Before");
  });

  it("keeps models and their credentials — the write is read-modify-write, not a replacement", async () => {
    const put = await owner.put(`/api/projects/${projectId}/models`, {
      defaultModel: { provider: "custom", modelId: "m-1" },
      models: [{ provider: "custom", modelId: "m-1", apiKey: "sk-super-secret-key-123456" }],
    });
    expect(put.status).toBe(200);

    expect((await owner.patch(`/api/projects/${projectId}`, { name: "Renamed" })).status).toBe(200);

    const models = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    expect(models.defaultModel).toEqual({ provider: "custom", modelId: "m-1" });
    expect(models.models).toHaveLength(1);
    // The key is masked on read, so assert on the file: a replacing write would have dropped it.
    const toml = await fs.readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(toml).toContain("sk-super-secret-key-123456");
    expect(toml).toContain('name = "Renamed"');
  });

  it("owner only: a member gets 403, a non-member 404 (existence is not leaked)", async () => {
    expect((await member.patch(`/api/projects/${projectId}`, { name: "Nope" })).status).toBe(403);
    expect((await outsider.patch(`/api/projects/${projectId}`, { name: "Nope" })).status).toBe(404);

    // Neither refusal wrote anything.
    const list = (await (await owner.get("/api/projects")).json()) as ProjectsResponse;
    expect(list.projects.find((p) => p.projectId === projectId)?.name).toBe("Before");
  });

  it("rejects a missing, blank or over-long name", async () => {
    expect((await owner.patch(`/api/projects/${projectId}`, {})).status).toBe(400);
    expect((await owner.patch(`/api/projects/${projectId}`, { name: "" })).status).toBe(400);
    // Whitespace only: trimmed to empty rather than stored as a blank display name.
    expect((await owner.patch(`/api/projects/${projectId}`, { name: "   " })).status).toBe(400);
    expect(
      (await owner.patch(`/api/projects/${projectId}`, { name: "x".repeat(101) })).status,
    ).toBe(400);

    const list = (await (await owner.get("/api/projects")).json()) as ProjectsResponse;
    expect(list.projects.find((p) => p.projectId === projectId)?.name).toBe("Before");
  });

  it("stores the trimmed name", async () => {
    expect((await owner.patch(`/api/projects/${projectId}`, { name: "  Padded  " })).status).toBe(
      200,
    );
    const list = (await (await owner.get("/api/projects")).json()) as ProjectsResponse;
    expect(list.projects.find((p) => p.projectId === projectId)?.name).toBe("Padded");
  });
});
