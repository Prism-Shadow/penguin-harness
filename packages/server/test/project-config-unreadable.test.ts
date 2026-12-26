/**
 * A Project whose `.project_config.toml` is not TOML any more (a hand edit gone wrong, a merge
 * marker left in it).
 *
 * - Given such a file, the Project list still answers: the Project carries the file, the line and
 *   the reason, and the other Projects are listed as before.
 * - Given such a file, whatever needs one of its settings is refused with 500
 *   `project_config_unreadable`, naming the file and the line, and never quoting the file: it
 *   holds the API keys.
 * - Given the file is mended, the same requests answer again, without a restart.
 */
import fs from "node:fs/promises";
import { afterAll, beforeAll, expect, it } from "vitest";
import { projectConfigPath } from "@prismshadow/penguin-core";
import type { ProjectsResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const MODEL = { provider: "anthropic", modelId: "claude-sonnet-4-6" };
const BROKEN = "owner-broken";
const SECRET = "sk-ant-do-not-print";
let t: TestApp;
let owner: ReturnType<typeof apiClient>;
let file: string;
let good: string;

beforeAll(async () => {
  t = await createTestApp();
  owner = apiClient(t.app, (await provisionUser(t.app, "owner")).cookie);
  for (const [projectId, name] of [
    [BROKEN, "Broken"],
    ["owner-sound", "Sound"],
  ])
    expect((await owner.post("/api/projects", { projectId, name })).status).toBe(201);
  file = projectConfigPath(t.root, BROKEN);
  good = await fs.readFile(file, "utf8");
}, 60_000);
afterAll(async () => {
  await t.cleanup();
});

const listed = async () =>
  ((await (await owner.get("/api/projects")).json()) as ProjectsResponse).projects;

it("is named with its file and line, on the list and on what needs it, until it is mended", async () => {
  const lines = `[[models]]\napi_key = "${SECRET}" oops\n`;
  await fs.writeFile(file, lines + good);

  const projects = await listed();
  expect(projects.find((p) => p.projectId === "owner-sound")).toMatchObject({ name: "Sound" });
  const fault = { file, line: "2", column: expect.any(String), reason: expect.any(String) };
  expect(projects.find((p) => p.projectId === BROKEN)?.configFault).toEqual(fault);

  const requests = [
    owner.get(`/api/projects/${BROKEN}/chat-defaults`),
    owner.get(`/api/projects/${BROKEN}/models`),
    owner.post(`/api/projects/${BROKEN}/agents/default_agent/sessions`, MODEL),
  ];
  for (const res of await Promise.all(requests)) {
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(JSON.parse(text)).toMatchObject({
      error: { code: "project_config_unreadable", details: fault },
    });
    expect(text).toContain("line 2");
    expect(text).not.toContain(SECRET);
  }

  await fs.writeFile(file, good);
  expect((await listed()).find((p) => p.projectId === BROKEN)).toMatchObject({ name: "Broken" });
  expect((await owner.get(`/api/projects/${BROKEN}/chat-defaults`)).status).toBe(200);
});
