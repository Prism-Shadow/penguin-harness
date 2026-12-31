/**
 * A plugin installed in the place of a Skill the Agent has: `replaces` in
 * POST /api/projects/:p/agents/:a/plugins.
 *
 * - One request adds the plugin and takes the old Skill away. The Agent's directory keeps the old
 *   one as a zip the Skill import takes back, with the user's own text in it.
 * - A refused installation leaves the old Skill as it was and saves nothing.
 * - An Agent without the old Skill gets the plugin and nothing else happens.
 * - A name that is no Skill name, or one the plugin itself brings, is refused.
 * - The digest of a Skill is the same for two copies of one release, whatever its frontmatter
 *   says, and another one once its text or a file of it was edited.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import { agentDir, skillsDir, usePushedPluginLibrary } from "@prismshadow/penguin-core";
import type { AgentPluginsInstallResponse, SkillDigestResponse } from "../src/api/types.js";
import { shipHybrids } from "./plugin-fixtures.js";
import { apiClient, createTestApp, loginAdmin } from "./helpers.js";
import type { TestApp } from "./helpers.js";

const AGENT = "/api/projects/default_project/agents/default_agent";
const NEW = { name: "@penguinharness/figures", module: "Figures", skills: ["figures"] };
const SERVER = { name: "figures-api", config: { url: "https://figures.example.com/mcp" } };
const WITH_SERVER = {
  ...NEW,
  contributes: { "PluginLibraryModule.mcpServers": [{ id: "figures.mcp", ...SERVER }] },
};

describe("a plugin that takes the place of a Skill", () => {
  let t: TestApp;
  let admin: ReturnType<typeof apiClient>;
  let old: string;

  beforeEach(async () => {
    t = await createTestApp();
    admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    old = path.join(skillsDir(t.deps.config.root, "default_project", "default_agent"), "drawings");
    await fs.mkdir(path.join(old, "references"), { recursive: true });
    await fs.writeFile(
      path.join(old, "SKILL.md"),
      "---\nname: drawings\nplugin_version: 0.1.0\n---\n\nMy own words.\n",
    );
    await fs.writeFile(path.join(old, "references", "shapes.md"), "A circle.\n");
  });
  afterEach(async () => {
    usePushedPluginLibrary(null);
    await t.cleanup();
  });

  const install = (body: Record<string, unknown>) =>
    admin.post(`${AGENT}/plugins`, { names: ["figures"], skipModules: true, ...body });
  const skills = async () =>
    (
      (await (await admin.get(`${AGENT}/plugins`)).json()) as AgentPluginsInstallResponse
    ).skills.map((s) => s.name);
  const saved = async () =>
    (
      await fs
        .readdir(
          path.join(agentDir(t.deps.config.root, "default_project", "default_agent"), "snapshots"),
        )
        .catch((): string[] => [])
    ).filter((name) => name.endsWith(".zip"));
  const digest = async () =>
    ((await (await admin.get(`${AGENT}/skills/drawings/digest`)).json()) as SkillDigestResponse)
      .digest;

  it("adds the plugin and removes the old Skill in one request, and its saved zip brings the user's text back", async () => {
    await shipHybrids(t, NEW);
    const res = await install({ replaces: "drawings" });
    expect(res.status).toBe(201);
    const { replaced } = (await res.json()) as AgentPluginsInstallResponse;
    expect(replaced?.skill).toBe("drawings");
    expect(await skills()).toContain("figures");
    expect(await skills()).not.toContain("drawings");

    const zip = await fs.readFile(
      path.join(
        agentDir(t.deps.config.root, "default_project", "default_agent"),
        replaced!.savedAs,
      ),
    );
    const back = await admin.post(`${AGENT}/skills/archive`, {
      dataBase64: zip.toString("base64"),
    });
    expect(back.status).toBe(201);
    expect(await fs.readFile(path.join(old, "SKILL.md"), "utf8")).toContain("My own words.");
    expect(await fs.readFile(path.join(old, "references", "shapes.md"), "utf8")).toBe(
      "A circle.\n",
    );
  });

  it("leaves the old Skill as it was when the installation is refused", async () => {
    await shipHybrids(t, WITH_SERVER);
    const own = [{ name: SERVER.name, config: { url: "https://own.example.com/mcp" } }];
    expect((await admin.put(`${AGENT}/config`, { config: { mcpServers: own } })).status).toBe(200);
    expect((await install({ replaces: "drawings" })).status).toBe(409);
    expect(await fs.readFile(path.join(old, "SKILL.md"), "utf8")).toContain("My own words.");
    expect(await skills()).not.toContain("figures");
    expect(await saved()).toEqual([]);
  });

  it("installs as ever on an Agent that does not have the old Skill", async () => {
    await shipHybrids(t, NEW);
    await fs.rm(old, { recursive: true });
    const res = await install({ replaces: "drawings" });
    expect(res.status).toBe(201);
    expect((await res.json()) as AgentPluginsInstallResponse).not.toHaveProperty("replaced");
    expect(await saved()).toEqual([]);
  });

  it.each(["../memory", "figures"])("refuses to replace %j", async (replaces) => {
    await shipHybrids(t, NEW);
    expect((await install({ replaces })).status).toBe(400);
    expect(await skills()).not.toContain("figures");
  });

  it("tells an edited Skill from another copy of the same release", async () => {
    const released = await digest();
    await fs.writeFile(
      path.join(old, "SKILL.md"),
      "---\nname: drawings\nplugin_version: 0.2.0\nshort_description: Draw.\n---\n\nMy own words.\n",
    );
    // Written by another build of the release.
    await fs.writeFile(path.join(old, "check.mjs"), "export {};\n");
    expect(await digest()).toBe(released);
    await fs.appendFile(path.join(old, "references", "shapes.md"), "A square.\n");
    expect(await digest()).not.toBe(released);
    expect((await admin.get(`${AGENT}/skills/unknown/digest`)).status).toBe(404);
  });
});
