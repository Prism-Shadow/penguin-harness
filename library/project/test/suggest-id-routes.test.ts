/**
 * `POST /api/projects/:p/suggest-id` over the real services: one route proposes the id of
 * every kind a create dialog names. Each kind gets the id shape its create route accepts (a
 * non-admin's Project in the caller's namespace), steps around every name that create route
 * refuses (every Project, the Project's Agents — a folder no list shows included), asks only
 * whoever that create route admits, and falls through model → slug → placeholder. `org` and
 * `channel` delegate to the organization service; a kind a server module contributes has its
 * own suite elsewhere. The model is never reached: the Project's utility completion is
 * replaced by a scripted one for every case.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentsDir } from "@prismshadow/penguin-core";
import type { AgentsResponse } from "@prismshadow/penguin-library-agent/types";
import type { UtilityCompletion } from "@prismshadow/penguin-library-project";
import type { SemanticIdSuggestResponse } from "@prismshadow/penguin-library-project/semantic-id-suggest";
import type { ProjectsResponse } from "@prismshadow/penguin-library-project/projects-routes";
import { makeProjectHarness, type ApiClient, type ProjectHarness } from "./standalone-app.js";

const answered = (text: string): UtilityCompletion => ({ ok: true, text });
const failed = (error: string): UtilityCompletion => ({ ok: false, cause: "failed", error });
const NO_MODEL: UtilityCompletion = {
  ok: false,
  cause: "no_model",
  error: "the Project names no default model",
};

/** Today's `yyyymmdd`, which is what a placeholder carries. */
function stamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`;
}

describe("suggest-id routes", () => {
  let t: ProjectHarness;
  let completion: { prompts: string[]; answers: UtilityCompletion[] };
  let owner: ApiClient;
  const project = "olivia-default_project";
  const url = `/api/projects/${project}/suggest-id`;

  const suggest = async (
    client: ApiClient,
    body: unknown,
    route = url,
  ): Promise<SemanticIdSuggestResponse> => {
    const res = await client.post(route, body);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()) as SemanticIdSuggestResponse;
  };

  beforeEach(async () => {
    t = await makeProjectHarness();
    completion = { prompts: [], answers: [] };
    owner = t.client(await t.user("olivia"));
    // Every proposal in this suite goes through here; nothing reaches a provider.
    t.projectConfigService.completeOnce = async (_projectId, prompt) => {
      completion.prompts.push(prompt);
      return completion.answers.shift() ?? NO_MODEL;
    };
  });

  afterEach(async () => {
    await t.cleanup();
  });

  it("proposes an Agent id from the model's answer and steps around the Project's Agents", async () => {
    completion.answers = [answered("`report_writer`\n")];
    expect(await suggest(owner, { name: "报告写手", kind: "agent" })).toEqual({
      id: "report_writer",
      source: "model",
    });
    // No prefix to warn about, and the ask names the name.
    expect(completion.prompts[0]).toContain("snake_case");
    expect(completion.prompts[0]).toContain("Name: 报告写手");
    expect(completion.prompts[0]).not.toContain("prefix");

    expect(
      (await owner.post(`/api/projects/${project}/agents`, { agentId: "report_writer" })).status,
    ).toBe(201);
    completion.answers = [answered("report_writer")];
    expect(await suggest(owner, { name: "报告写手", kind: "agent" })).toEqual({
      id: "report_writer_2",
      source: "model",
    });
    // The Project's own Agents are avoided without being read out to the model.
    expect(completion.prompts[1]).not.toContain("taken");
  });

  it("asks again with the format spelled out, then falls back to the slug and records why", async () => {
    completion.answers = [answered("我建议叫「报告写手」"), answered("report_writer")];
    expect(await suggest(owner, { name: "Report Writer", kind: "agent" })).toEqual({
      id: "report_writer",
      source: "model",
    });
    expect(completion.prompts[1]).toContain("Answer with the identifier only");
    expect(t.errorsRepo.recent(t.scopeId(project))).toEqual([]);

    completion.answers = [failed("401 invalid api key")];
    expect(await suggest(owner, { name: "Report Writer", kind: "agent" })).toEqual({
      id: "report_writer",
      source: "fallback",
    });
    // A request that failed outright is not repeated.
    expect(completion.prompts).toHaveLength(3);
    const recorded = t.errorsRepo.recent(t.scopeId(project));
    expect(recorded).toHaveLength(1);
    expect(recorded[0]).toMatchObject({ source: "id_suggest", code: "id_suggest_failed" });
    expect(recorded[0]?.message).toContain('agent id for "Report Writer": 401 invalid api key');
  });

  it("answers a dated placeholder for a name neither the model nor the slug can name", async () => {
    // No default model: nothing is asked twice, and the reason says so.
    expect(await suggest(owner, { name: "报告写手", kind: "agent" })).toEqual({
      id: `agent_${stamp()}`,
      source: "placeholder",
      reason: "no_default_model",
    });
    completion.answers = [answered("报告写手"), answered("写手")];
    expect(await suggest(owner, { name: "官网改版", kind: "project" })).toEqual({
      id: `olivia-project_${stamp()}`,
      source: "placeholder",
      reason: "unusable_answer",
    });
    // A name that carries ASCII is repaired rather than discarded: an Agent id starts with a letter.
    expect(await suggest(owner, { name: "3D Viewer", kind: "agent" })).toEqual({
      id: "agent_3d_viewer",
      source: "fallback",
    });
  });

  it("a Project id lives in the caller's namespace and avoids every Project on the server", async () => {
    completion.answers = [answered("research_lab")];
    expect(await suggest(owner, { name: "科研实验室", kind: "project" })).toEqual({
      id: "olivia-research_lab",
      source: "model",
    });
    // The namespace is added to the answer, so the model is told not to add one.
    expect(completion.prompts[0]).toContain("Do not add any prefix of your own");
    expect((await owner.post("/api/projects", { projectId: "olivia-research_lab" })).status).toBe(
      201,
    );
    expect(await suggest(owner, { name: "Research Lab", kind: "project" })).toEqual({
      id: "olivia-research_lab_2",
      source: "fallback",
    });

    // The admin's ids are plain, and another owner's Project is still avoided.
    const admin = t.client(await t.user("admin", { isAdmin: true }));
    completion.answers = [answered("default_project")];
    expect(
      await suggest(
        admin,
        { name: "Default project", kind: "project" },
        "/api/projects/default_project/suggest-id",
      ),
    ).toEqual({ id: "default_project_2", source: "model" });
  });

  it("steps around a folder the create route refuses even when no list shows it", async () => {
    // An Agent folder can lack system_config.yaml, and a Project directory its row.
    await fs.mkdir(path.join(agentsDir(t.root, project), "report_writer"));
    await fs.mkdir(path.join(t.root, "projects", "olivia-research_lab"));
    const agents = (await (
      await owner.get(`/api/projects/${project}/agents`)
    ).json()) as AgentsResponse;
    expect(agents.agents.map((a) => a.agentId)).not.toContain("report_writer");
    const projects = (await (await owner.get("/api/projects")).json()) as ProjectsResponse;
    expect(projects.projects.map((p) => p.projectId)).not.toContain("olivia-research_lab");
    // Neither lists, yet both create routes refuse the name.
    expect(
      (await owner.post(`/api/projects/${project}/agents`, { agentId: "report_writer" })).status,
    ).toBe(409);
    expect((await owner.post("/api/projects", { projectId: "olivia-research_lab" })).status).toBe(
      409,
    );

    expect(await suggest(owner, { name: "Report Writer", kind: "agent" })).toEqual({
      id: "report_writer_2",
      source: "fallback",
    });
    expect(await suggest(owner, { name: "Research Lab", kind: "project" })).toEqual({
      id: "olivia-research_lab_2",
      source: "fallback",
    });
  });

  it("validates the body, and asks nothing of a Project the caller cannot reach", async () => {
    expect((await owner.post(url, { kind: "agent" })).status).toBe(400);
    expect((await owner.post(url, { name: "", kind: "agent" })).status).toBe(400);
    expect((await owner.post(url, { name: "Report" })).status).toBe(400);
    expect((await owner.post(url, { name: "Report", kind: "team" })).status).toBe(400);
    expect((await owner.post(url, { name: "Report", kind: "agent", taken: "x" })).status).toBe(400);
    const stranger = t.client(await t.user("stranger"));
    // Company mode is on, so an `org` or `channel` 404 can only be the membership check's.
    t.serverSettings.setCompanyMode(true);
    for (const kind of ["project", "agent", "org", "channel"]) {
      const res = await stranger.post(url, { name: "Report", kind });
      expect(res.status, kind).toBe(404);
      expect(((await res.json()) as { error: { code: string } }).error.code, kind).toBe(
        "project_not_found",
      );
    }
    expect(completion.prompts).toEqual([]);
  });

  it("org and channel go through the organization service, only while company mode is on", async () => {
    const off = await owner.post(url, { name: "科研公司", kind: "org" });
    expect(off.status).toBe(404);
    expect(((await off.json()) as { error: { code: string } }).error.code).toBe("company_mode_off");
    expect(completion.prompts).toEqual([]);

    t.serverSettings.setCompanyMode(true);
    completion.answers = [answered("research_lab")];
    expect(await suggest(owner, { name: "科研公司", kind: "org" })).toEqual({
      id: "co_research_lab",
      source: "model",
    });
    completion.answers = [answered("site")];
    expect(await suggest(owner, { name: "站点", kind: "channel", taken: ["ch_site"] })).toEqual({
      id: "ch_site_2",
      source: "model",
    });
    expect(completion.prompts[1]).toContain("Those answers are taken, prefix included: ch_site.");
    // A dead end of an org or channel proposal is recorded as the organization's.
    completion.answers = [failed("connect ETIMEDOUT")];
    expect(await suggest(owner, { name: "科研公司", kind: "org" })).toEqual({
      id: `co_org_${stamp()}`,
      source: "placeholder",
      reason: "model_failed",
    });
    expect(t.errorsRepo.recent(t.scopeId(project))[0]).toMatchObject({
      source: "organization",
      code: "id_suggest_failed",
      kind: "expected",
      message: expect.stringContaining("connect ETIMEDOUT"),
    });
  });
});
