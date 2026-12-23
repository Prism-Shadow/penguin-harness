/**
 * The Skill routes: the library catalogue, installs into an Agent, zip archives and the Agent
 * list's update badge.
 *
 * - Any signed-in user reads the catalogue (categories with plugin metadata, skills and hook
 *   points, no bodies) and what a plugin ships, keyed by path.
 * - Members install and uninstall; installs land verbatim, the directory goes on uninstall, and
 *   a reinstall restores hand-edited content. An unknown skill is a 404 with nothing half
 *   installed, a malformed body a 400; outsiders and a missing Agent get 404.
 * - default_agent starts with the preinstalled library set (preinstall: false skills stay
 *   manual); a new plain Agent has none; creating an Agent seeds the picked skills, refuses an
 *   unknown one without creating the Agent, and refuses a non-array field.
 * - An archive installs in the nested or the root layout (the directory name winning over the
 *   frontmatter), refuses zip-slip, invalid names, malformed bodies and anything past the
 *   uncompressed caps (read off the central directory), answers 409 skill_exists unless told
 *   to overwrite, and exports byte-identically.
 * - Too many archive entries are refused without installing any files.
 * - Oversized declared entries or totals are refused before inflation, without installing files.
 * - A directory entry is never inflated: a 262 KB zip whose directory entry holds 256 MB of
 *   zeros installs its files without that memory ever being taken.
 * - The Agent list's pluginUpdates names a Skill once the library moves past it (the legacy
 *   version spelling reading as the same version), never one the library does not carry, and
 *   never a directory with no readable SKILL.md.
 *
 * One app and one Project for the file; every case works in plain Agents of its own (removed
 * after it), and the case about default_agent's own set in a Project of its own.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { parseDocument } from "yaml";
import { strToU8, unzipSync, zipSync } from "fflate";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  hooksDir,
  installPlugin,
  libraryPlugin,
  librarySkill,
  loadPreinstalledPlugins,
  pluginContentVersion,
  skillsDir,
  systemConfigPath,
  usePushedPluginLibrary,
} from "@prismshadow/penguin-core";
import type {
  AgentCreateResponse,
  AgentsResponse,
  AgentSkillsResponse,
  PluginFilesResponse,
  PluginLibraryResponse,
  ProjectCreateResponse,
} from "../src/api/types.js";
import { userChannelKey } from "@prismshadow/penguin-library-http/user-channel";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import { contentTable } from "./plugin-fixtures.js";
import type { TestApp } from "./helpers.js";
import { peakRssGrowth, zeroDirectoryZip } from "./zip-bomb-fixtures.js";

describe("skills api", () => {
  let t: TestApp;
  let owner: ReturnType<typeof apiClient>;
  let member: ReturnType<typeof apiClient>;
  let outsider: ReturnType<typeof apiClient>;
  let projectId: string;
  const base = (agentId: string) => `/api/projects/${projectId}/agents/${agentId}/skills`;
  const plugins = (agentId: string) => `/api/projects/${projectId}/agents/${agentId}/plugins`;
  /** The plugins route beside a skills route: library installs go through plugins. */
  const toPlugins = (skillsUrl: string) => skillsUrl.replace(/\/skills$/, "/plugins");
  /** The skill names the preinstalled plugins ship, sorted — the installed-list order. */
  const preinstalledSkillNames = () =>
    loadPreinstalledPlugins()
      .flatMap((p) => p.skills.map((s) => s.name))
      .sort();
  /** The skill names the named library plugins ship, sorted — the installed-list order. */
  const skillNamesOf = (...names: string[]) =>
    names.flatMap((name) => libraryPlugin(name)!.skills.map((s) => s.name)).sort();

  beforeAll(async () => {
    t = await createTestApp();
    const a = await provisionUser(t.app, "owner_s");
    const b = await provisionUser(t.app, "member_s");
    const c = await provisionUser(t.app, "outsider_s");
    owner = apiClient(t.app, a.cookie);
    member = apiClient(t.app, b.cookie);
    outsider = apiClient(t.app, c.cookie);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  let projects = 0;
  /** A Project of the owner's with the member added. */
  const newProject = async (): Promise<string> => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", {
        projectId: `owner_s-skills_${projects}`,
        name: "skills project",
      })
    ).json()) as ProjectCreateResponse;
    expect(
      (
        await owner.post(`/api/projects/${created.project.projectId}/members`, {
          userId: "member_s",
        })
      ).status,
    ).toBe(201);
    return created.project.projectId;
  };

  // The cases share one Project and work in plain Agents of their own, which go with the case
  // (a retry finds their names free). The one case about default_agent's own set takes a
  // Project of its own.
  let shared: string;
  beforeAll(async () => {
    shared = await newProject();
  });
  beforeEach(() => {
    projectId = shared;
  });
  afterEach(async () => {
    const listed = (await (
      await owner.get(`/api/projects/${projectId}/agents`)
    ).json()) as AgentsResponse;
    for (const { agentId } of listed.agents) {
      if (agentId !== "default_agent") {
        await owner.delete(`/api/projects/${projectId}/agents/${agentId}`);
      }
    }
  });

  /** Creates a plain Agent with no Skills preinstalled. */
  async function createPlainAgent(agentId: string): Promise<void> {
    const res = await owner.post(`/api/projects/${projectId}/agents`, { agentId });
    expect(res.status).toBe(201);
  }

  it("reports distinct installed packages for each visible Agent without returning their identities", async () => {
    projectId = await newProject();
    const route = `/api/projects/${projectId}/agents`;
    const created = await owner.post(route, { agentId: "counted", defaultPlugins: false });
    expect(created.status).toBe(201);
    expect(((await created.json()) as AgentCreateResponse).agent.pluginCount).toBe(0);
    const carried = await owner.post(route, {
      agentId: "other_count",
      defaultPlugins: false,
      plugins: ["data-analysis"],
    });
    expect(carried.status).toBe(201);
    expect(((await carried.json()) as AgentCreateResponse).agent.pluginCount).toBe(1);
    const list = async () => ((await (await member.get(route)).json()) as AgentsResponse).agents;
    const summary = async (id: string) => (await list()).find((agent) => agent.agentId === id)!;
    expect(await summary("counted")).toMatchObject({ pluginCount: 0, skillCount: 0 });
    const system = await summary("system_agent");
    expect(system.system).toBe(true);
    expect(typeof system.pluginCount).toBe("number");
    expect(await member.get(plugins("system_agent"))).toHaveProperty("status", 200);
    expect((await outsider.get(route)).status).toBe(404);

    expect((await member.post(plugins("counted"), { names: ["agent-development"] })).status).toBe(
      201,
    );
    const multiSkill = libraryPlugin("agent-development")!;
    expect(multiSkill.skills.length).toBeGreaterThan(1);
    expect(await summary("counted")).toMatchObject({
      pluginCount: 1,
      skillCount: multiSkill.skills.length,
    });
    expect((await member.post(plugins("counted"), { names: ["data-analysis"] })).status).toBe(201);
    const multiple = await summary("counted");
    expect(multiple).toMatchObject({
      pluginCount: 2,
      skillCount: skillNamesOf("agent-development", "data-analysis").length,
    });
    expect(multiple).not.toHaveProperty("mcpPluginNames");
    expect(multiple).not.toHaveProperty("pluginNames");
    expect(await summary("other_count")).toMatchObject({ pluginCount: 1 });

    // Two MCP servers can come from the same package, and the Agent can also configure its own.
    const configPath = systemConfigPath(t.root, projectId, "counted");
    const config = parseDocument(await fs.readFile(configPath, "utf8"));
    const stdio = { command: "unused-for-listing" };
    config.setIn(
      ["tools", "mcpServers"],
      [
        { name: "first", plugin: "detached-package", config: stdio },
        { name: "second", plugin: "detached-package", config: stdio },
        { name: "already-counted", plugin: "agent-development", config: stdio },
        { name: "handwritten", config: stdio },
      ],
    );
    await fs.writeFile(configPath, String(config));
    expect(await summary("counted")).toMatchObject({ pluginCount: 3 });
    expect(await summary("other_count")).toMatchObject({ pluginCount: 1 });
    // A library workbench and Skill installed from the same package add one package.
    expect((await member.post(plugins("counted"), { names: ["use-bento-slides"] })).status).toBe(
      201,
    );
    expect(await summary("counted")).toMatchObject({ pluginCount: 4 });

    // The platform may provision Agent parts on System; project members still cannot mutate it.
    expect(
      (await member.post(plugins("system_agent"), { names: ["agent-development"] })).status,
    ).toBe(409);
    await installPlugin(t.root, projectId, "system_agent", multiSkill);
    expect(await summary("system_agent")).toMatchObject({
      system: true,
      pluginCount: system.pluginCount! + 1,
    });
  });

  it("GET /api/plugins: categories with plugin metadata, skills and hook points, without sending bodies", async () => {
    const res = await member.get("/api/plugins");
    expect(res.status).toBe(200);
    const body = (await res.json()) as PluginLibraryResponse;
    expect(body.groups.length).toBeGreaterThan(0);
    for (const group of body.groups) {
      expect(group.title.length).toBeGreaterThan(0);
      // The Chinese category title is passed through from the plugins package (the UI picks a language).
      expect(group.titleZh).toBeTruthy();
      // Members are name-sorted within their category.
      expect(group.plugins.map((p) => p.name)).toEqual(
        [...group.plugins.map((p) => p.name)].sort(),
      );
    }
    const plugins = body.groups.flatMap((g) => g.plugins);
    // A card reads its Chinese description from the listing; at least one plugin carries one,
    // so the pass-through below is never checked over nothing.
    expect(plugins.some((p) => p.descriptionZh)).toBe(true);
    for (const plugin of plugins) {
      expect(plugin.description.length, plugin.name).toBeGreaterThan(0);
      expect(plugin.descriptionZh, plugin.name).toBe(libraryPlugin(plugin.name)!.descriptionZh);
      // The version a card shows is the plugin's npm version, its package.json's.
      expect(plugin.version, plugin.name).toBe(libraryPlugin(plugin.name)!.version);
      expect(plugin.version, plugin.name).toMatch(/^\d+\.\d+\.\d+/);
      expect(plugin.source, plugin.name).toBe("builtin");
      // Some packages contribute only a server module, such as the native Git engine.
      expect(
        plugin.skills.length > 0 ||
          plugin.hooks.length > 0 ||
          (plugin.workbenches ?? []).length > 0 ||
          plugin.mcpServers.length > 0 ||
          plugin.modules === true,
        plugin.name,
      ).toBe(true);
      for (const skill of plugin.skills) {
        // The short description (preferred in compact spots like cards) is passed through for
        // every returned skill; a skill's icon is its plugin's, sent once on the plugin item;
        // bodies never are. Each skill carries its own dated version.
        expect(skill.shortDescription, skill.name).toBeTruthy();
        expect(skill.shortDescriptionZh, skill.name).toBeTruthy();
        expect(skill.icon, skill.name).toBeUndefined();
        expect(skill.version, skill.name).toMatch(/^\d{4}\.\d{2}\.\d{2}\.\d+$/);
        expect("content" in skill).toBe(false);
      }
      // A plugin with a hook package names its hook points and the package's dated version;
      // one without names none. No item carries the files it ships.
      const hooks = libraryPlugin(plugin.name)!.hooks;
      expect(plugin.hooks.length > 0, plugin.name).toBe(hooks !== undefined);
      if (hooks !== undefined) expect(plugin.hookVersion, plugin.name).toBe(hooks.manifest.version);
      expect("files" in plugin, plugin.name).toBe(false);
    }
  });

  it("GET /api/plugins/:plugin/files: what each library plugin ships, keyed by path — skills' installable files and hook scripts", async () => {
    const library = (await (await member.get("/api/plugins")).json()) as PluginLibraryResponse;
    for (const { name } of library.groups.flatMap((g) => g.plugins)) {
      const res = await member.get(`/api/plugins/${name}/files`);
      expect(res.status, name).toBe(200);
      const files = ((await res.json()) as PluginFilesResponse).files;
      const plugin = libraryPlugin(name)!;
      // Each skill's installable copy (frontmatter stamped, the same text an install writes)
      // under its own directory, its auxiliary files keeping their subdirectory path; the hook
      // package's scripts under hooks/; each workbench's files under its own directory — and
      // nothing else of the package.
      const shipped: Record<string, string> = {};
      for (const skill of plugin.skills) {
        shipped[`skills/${skill.name}/SKILL.md`] = skill.content;
        for (const [rel, text] of Object.entries(skill.files ?? {})) {
          shipped[`skills/${skill.name}/${rel}`] = text;
        }
      }
      for (const [rel, text] of Object.entries(plugin.hooks?.files ?? {})) {
        shipped[`hooks/${rel}`] = text;
      }
      for (const workbench of plugin.workbenches ?? []) {
        for (const [rel, text] of Object.entries(workbench.files)) {
          shipped[`workbenches/${workbench.name}/${rel}`] = text;
        }
      }
      expect(files, name).toEqual(shipped);
    }

    expect((await member.get("/api/plugins/no-such-plugin/files")).status).toBe(404);
  });

  it("members can install and uninstall; installs land verbatim on disk, the directory disappears after uninstall", async () => {
    await createPlainAgent("bare_agent");
    const url = base("bare_agent");

    // Member installs two plugins: 201 returns the updated skill list (sorted by name); a
    // multi-skill plugin lands every one of its skills.
    const res = await member.post(toPlugins(url), {
      names: ["data-analysis", "software-development"],
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AgentSkillsResponse;
    const both = skillNamesOf("data-analysis", "software-development");
    expect(body.skills.map((s) => s.name)).toEqual(both);
    // The installed list likewise passes through the short description and names the icon — the
    // plugin's, written as icon.svg beside SKILL.md on install (a skill has none of its own) —
    // by the route that serves it.
    const installed = body.skills.find((s) => s.name === "web-design")!;
    expect(installed.shortDescription).toBeTruthy();
    const pluginIcon = librarySkill("web-design")!.plugin.icon;
    expect(pluginIcon).toBeDefined();
    expect(installed.icon).toEqual({
      url: expect.stringMatching(
        new RegExp(`^/api/projects/${projectId}/agents/bare_agent/skills/web-design/icon\\?rev=`),
      ),
      tint: true,
    });

    // The on-disk content matches the library's SKILL.md verbatim (including frontmatter),
    // and the icon beside it is the plugin's.
    const skillFile = (name: string) =>
      path.join(skillsDir(t.root, projectId, "bare_agent"), name, "SKILL.md");
    expect(await fs.readFile(skillFile("web-design"), "utf8")).toBe(
      librarySkill("web-design")!.skill.content,
    );
    expect(
      await fs.readFile(
        path.join(skillsDir(t.root, projectId, "bare_agent"), "web-design", "icon.svg"),
      ),
    ).toEqual(Buffer.from(pluginIcon!.bytes));

    // Member uninstalls one skill: 204, the whole skills/<name>/ directory disappears, and the list is updated.
    expect((await member.delete(`${url}/web-design`)).status).toBe(204);
    await expect(fs.access(path.dirname(skillFile("web-design")))).rejects.toThrow();
    const after = (await (await member.get(url)).json()) as AgentSkillsResponse;
    expect(after.skills.map((s) => s.name)).toEqual(both.filter((name) => name !== "web-design"));

    // Deleting a Skill that isn't installed (or was already uninstalled) → 404.
    expect((await member.delete(`${url}/web-design`)).status).toBe(404);
  });

  it("reinstall is an idempotent update: hand-edited on-disk content is restored to the library content", async () => {
    await createPlainAgent("update_agent");
    const url = base("update_agent");
    expect((await owner.post(toPlugins(url), { names: ["agent-development"] })).status).toBe(201);

    // Simulate stale/tampered on-disk content.
    const file = path.join(
      skillsDir(t.root, projectId, "update_agent"),
      "penguin-config",
      "SKILL.md",
    );
    await fs.writeFile(file, "---\nname: penguin-config\nversion: 0\n---\nstale\n", "utf8");

    const res = await owner.post(toPlugins(url), { names: ["agent-development"] });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AgentSkillsResponse;
    expect(body.skills.map((s) => s.name)).toEqual(skillNamesOf("agent-development"));
    expect(await fs.readFile(file, "utf8")).toBe(librarySkill("penguin-config")!.skill.content);
  });

  it("unknown skill 404 unknown_skill, with no half-installed state", async () => {
    await createPlainAgent("strict_agent");
    const url = base("strict_agent");
    const res = await owner.post(toPlugins(url), { names: ["data-analysis", "no-such-skill"] });
    expect(res.status).toBe(404);
    const err = (await res.json()) as { error: { code: string; message: string } };
    expect(err.error.code).toBe("unknown_plugin");
    expect(err.error.message).toContain("no-such-skill");
    // Whole request rejected: even the valid library skill was not written to disk.
    const list = (await (await owner.get(url)).json()) as AgentSkillsResponse;
    expect(list.skills).toEqual([]);
  });

  it("request body validation 400: names missing / empty array / non-string entries", async () => {
    await createPlainAgent("valid_agent");
    const url = base("valid_agent");
    for (const body of [{}, { names: [] }, { names: ["data-analysis", 1] }, { names: [""] }]) {
      expect((await owner.post(toPlugins(url), body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("outsiders always get 404 (read, install, uninstall); a missing Agent is 404", async () => {
    const url = base("default_agent");
    expect((await outsider.get(url)).status).toBe(404);
    expect((await outsider.post(toPlugins(url), { names: ["penguin-sdk"] })).status).toBe(404);
    expect((await outsider.post(`${url}/archive`, { dataBase64: "AAAA" })).status).toBe(404);
    expect((await outsider.get(`${url}/penguin-sdk/archive`)).status).toBe(404);
    expect((await outsider.delete(`${url}/penguin-sdk`)).status).toBe(404);
    // The library catalog isn't scoped under a Project prefix: any logged-in user can read it.
    expect((await outsider.get("/api/plugins")).status).toBe(200);
    // Agent doesn't exist: even a member gets 404.
    expect((await member.get(base("no_such_agent"))).status).toBe(404);
  });

  it("default_agent starts with the preinstalled library set; preinstall:false skills stay manual-install", async () => {
    projectId = await newProject();
    const res = await member.get(base("default_agent"));
    expect(res.status).toBe(200);
    const body = (await res.json()) as AgentSkillsResponse;
    // loadPreinstalledSkills keeps loadLibrarySkills' name sort, matching the installed-list ordering.
    expect(body.skills.map((s) => s.name)).toEqual(preinstalledSkillNames());
    // The externally shipped defaults keep their Skill names. Optional Apps are absent, and so
    // is Firecrawl, which ships with the build but is not preinstalled.
    expect(body.skills.map((s) => s.name)).toEqual(
      expect.arrayContaining(["a2ui", "plugin-porting"]),
    );
    expect(body.skills.map((s) => s.name)).not.toContain("firecrawl");
    expect(body.skills.map((s) => s.name)).not.toContain("remote-claude-code");
    expect(body.skills.map((s) => s.name)).not.toContain("humanizer");
    // The installed list likewise passes through the Chinese and short descriptions
    // (listInstalledSkills parses these from the on-disk frontmatter) and names the icon each
    // install wrote beside SKILL.md — its plugin's.
    for (const skill of body.skills) {
      expect(skill.shortDescription, skill.name).toBeTruthy();
      expect(skill.shortDescriptionZh, skill.name).toBeTruthy();
      expect(skill.icon?.url, skill.name).toContain(`/skills/${skill.name}/icon?rev=`);
    }

    // Optional library Skills still require an explicit install.
    const manual = await member.post(plugins("default_agent"), { names: ["agent-company"] });
    expect(manual.status).toBe(201);
    expect(((await manual.json()) as AgentSkillsResponse).skills.map((s) => s.name)).toContain(
      "company-setup",
    );

    await createPlainAgent("fresh_agent");
    const fresh = (await (await member.get(base("fresh_agent"))).json()) as AgentSkillsResponse;
    expect(fresh.skills).toEqual([]);
    expect((await member.post(plugins("fresh_agent"), { names: ["skill-porting"] })).status).toBe(
      201,
    );
    const aux = "scripts/normalize-skills.mjs";
    const refPath = path.join(skillsDir(t.root, projectId, "fresh_agent"), "plugin-porting", aux);
    expect(await fs.readFile(refPath, "utf8")).toBe(
      librarySkill("plugin-porting")!.skill.files![aux],
    );
  });

  it("agent create seeds the picked library skills; the files land verbatim and the card count follows", async () => {
    const created = await owner.post(`/api/projects/${projectId}/agents`, {
      agentId: "seeded_agent",
      name: "Seeded",
      plugins: ["agent-development", "software-development"],
    });
    expect(created.status).toBe(201);
    const summary = (await created.json()) as AgentCreateResponse;
    const seeded = skillNamesOf("agent-development", "software-development");
    expect(summary.agent.skillCount).toBe(seeded.length);

    // The installed list is the same shape a library install produces (name-sorted):
    // every skill of both merged plugins.
    const listed = (await (await member.get(base("seeded_agent"))).json()) as AgentSkillsResponse;
    expect(listed.skills.map((s) => s.name)).toEqual(seeded);
    // Installed through the same writer as the Skills tab: SKILL.md is the library file verbatim.
    const onDisk = await fs.readFile(
      path.join(skillsDir(t.root, projectId, "seeded_agent"), "penguin-sdk", "SKILL.md"),
      "utf8",
    );
    expect(onDisk).toBe(librarySkill("penguin-sdk")!.skill.content);
  });

  it("agent create with an unknown skill is 404 unknown_skill and creates no Agent", async () => {
    const res = await owner.post(`/api/projects/${projectId}/agents`, {
      agentId: "ghost_agent",
      plugins: ["penguin-sdk", "no-such-plugin"],
    });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("unknown_plugin");
    // Nothing was created: the id is still free, and no directory was left behind.
    await expect(
      fs.stat(path.join(skillsDir(t.root, projectId, "ghost_agent"), "..")),
    ).rejects.toThrow();
    expect(
      (await owner.post(`/api/projects/${projectId}/agents`, { agentId: "ghost_agent" })).status,
    ).toBe(201);
  });

  it("agent create without skills stays a plain Agent; a non-array skills field is 400", async () => {
    await createPlainAgent("plain_seed");
    const plain = (await (await member.get(base("plain_seed"))).json()) as AgentSkillsResponse;
    expect(plain.skills).toEqual([]);
    const bad = await owner.post(`/api/projects/${projectId}/agents`, {
      agentId: "bad_seed",
      plugins: "penguin-sdk",
    });
    expect(bad.status).toBe(400);
  });

  // ---- POST .../skills/archive: install one skill from an uploaded zip ----

  const ZIP_SKILL_MD =
    "---\nname: zip-skill\ndescription: Zip demo skill\nshort_description: Zip demo\nversion: 2026.08.01.2\n---\n\n# Zip skill\nBody.\n";

  /** Builds an in-memory zip and returns it base64-encoded (the request wire format). */
  const zipB64 = (files: Record<string, Uint8Array>): string =>
    Buffer.from(zipSync(files)).toString("base64");

  /**
   * Builds a zip and then rewrites the declared uncompressed size of the named entries, in both
   * the local header and the central-directory record, leaving the compressed payload untouched.
   * That is the shape of a zip bomb: the size a reader allocates comes from the header, not from
   * the bytes that follow it.
   */
  const zipB64Declaring = (
    files: Record<string, Uint8Array>,
    declared: Record<string, number>,
  ): string => {
    const zip = zipSync(files);
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    const decoder = new TextDecoder();
    const entryName = (start: number, lenAt: number, nameAt: number): string =>
      decoder.decode(
        zip.subarray(start + nameAt, start + nameAt + view.getUint16(start + lenAt, true)),
      );
    for (let i = 0; i + 4 <= zip.byteLength; i++) {
      const signature = view.getUint32(i, true);
      // Local file header (PK\3\4): name length at +26, name at +30, uncompressed size at +22.
      if (signature === 0x04034b50) {
        const size = declared[entryName(i, 26, 30)];
        if (size !== undefined) view.setUint32(i + 22, size, true);
      }
      // Central-directory record (PK\1\2): name length at +28, name at +46, size at +24.
      if (signature === 0x02014b50) {
        const size = declared[entryName(i, 28, 46)];
        if (size !== undefined) view.setUint32(i + 24, size, true);
      }
    }
    return Buffer.from(zip).toString("base64");
  };

  it("archive: nested top-dir layout — all files written (subdirs preserved), directory name wins over frontmatter", async () => {
    await createPlainAgent("zip_agent");
    const url = `${base("zip_agent")}/archive`;
    // Frontmatter says zip-skill, but the top-level directory is dir-skill: the directory
    // name is the identity (same rule as listInstalledSkills). The explicit directory
    // entry ("dir-skill/") must be ignored, not treated as a file.
    const res = await member.post(url, {
      dataBase64: zipB64({
        "dir-skill/": new Uint8Array(0),
        "dir-skill/SKILL.md": strToU8(ZIP_SKILL_MD),
        "dir-skill/ref/notes.md": strToU8("notes\n"),
      }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AgentSkillsResponse;
    expect(body.skills.map((s) => s.name)).toEqual(["dir-skill"]);
    expect(body.skills[0]!.version).toBe("2026.08.01.2");
    expect(body.skills[0]!.shortDescription).toBe("Zip demo");
    const dir = path.join(skillsDir(t.root, projectId, "zip_agent"), "dir-skill");
    expect(await fs.readFile(path.join(dir, "SKILL.md"), "utf8")).toBe(ZIP_SKILL_MD);
    expect(await fs.readFile(path.join(dir, "ref", "notes.md"), "utf8")).toBe("notes\n");
  });

  it("archive: root layout takes the name from frontmatter; uninstall works on the archive-installed skill", async () => {
    await createPlainAgent("zip_root_agent");
    const url = base("zip_root_agent");
    const res = await member.post(`${url}/archive`, {
      dataBase64: zipB64({ "SKILL.md": strToU8(ZIP_SKILL_MD) }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AgentSkillsResponse;
    expect(body.skills.map((s) => s.name)).toEqual(["zip-skill"]);
    // Uninstall goes through the same DELETE route as library skills: 204, directory gone.
    expect((await member.delete(`${url}/zip-skill`)).status).toBe(204);
    await expect(
      fs.access(path.join(skillsDir(t.root, projectId, "zip_root_agent"), "zip-skill")),
    ).rejects.toThrow();
    const after = (await (await member.get(url)).json()) as AgentSkillsResponse;
    expect(after.skills).toEqual([]);
  });

  it("archive: zip-slip and unsafe entry paths are rejected with 400, nothing written", async () => {
    await createPlainAgent("zip_slip_agent");
    const url = base("zip_slip_agent");
    const unsafe = ["../evil.md", "/abs.md", "C:/win.md", "a\\b.md"];
    for (const entry of unsafe) {
      const res = await owner.post(`${url}/archive`, {
        dataBase64: zipB64({
          "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD),
          [entry]: strToU8("x"),
        }),
      });
      expect(res.status, entry).toBe(400);
    }
    // A file entry named exactly like the top-level directory leaves an empty path once the
    // prefix is stripped, so the write lands on the skill directory itself (EISDIR) instead of
    // a file inside it — a rejection, not a crash.
    const collision = await owner.post(`${url}/archive`, {
      dataBase64: zipB64({
        "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD),
        "zip-skill": strToU8("x"),
      }),
    });
    expect(collision.status).toBe(400);
    const list = (await (await owner.get(url)).json()) as AgentSkillsResponse;
    expect(list.skills).toEqual([]);
  });

  it("archive: invalid skill names are rejected (top-level dir and frontmatter name)", async () => {
    await createPlainAgent("zip_name_agent");
    const url = `${base("zip_name_agent")}/archive`;
    // Top-level directory name with a space fails SKILL_NAME_PATTERN.
    const badDir = await owner.post(url, {
      dataBase64: zipB64({ "bad name/SKILL.md": strToU8(ZIP_SKILL_MD) }),
    });
    expect(badDir.status).toBe(400);
    // Root layout: the frontmatter name is the skill name and must pass the same rule.
    const badMeta = await owner.post(url, {
      dataBase64: zipB64({
        "SKILL.md": strToU8("---\nname: bad/name\ndescription: d\n---\nbody\n"),
      }),
    });
    expect(badMeta.status).toBe(400);
  });

  it("archive: malformed bodies and layouts are rejected with 400", async () => {
    await createPlainAgent("zip_shape_agent");
    const url = `${base("zip_shape_agent")}/archive`;
    const cases: Array<[string, Record<string, unknown>]> = [
      ["dataBase64 missing", {}],
      ["not a zip", { dataBase64: Buffer.from("not a zip").toString("base64") }],
      [
        "two top-level directories",
        {
          dataBase64: zipB64({
            "one/SKILL.md": strToU8(ZIP_SKILL_MD),
            "two/readme.md": strToU8("x"),
          }),
        },
      ],
      ["no SKILL.md anywhere", { dataBase64: zipB64({ "sub/readme.md": strToU8("x") }) }],
      [
        "frontmatter without name",
        { dataBase64: zipB64({ "SKILL.md": strToU8("no frontmatter here\n") }) },
      ],
    ];
    for (const [label, body] of cases) {
      expect((await owner.post(url, body)).status, label).toBe(400);
    }
  });

  it("archive: too many files are refused without installing any files", async () => {
    await createPlainAgent("zip_limit_agent");
    const url = `${base("zip_limit_agent")}/archive`;
    // > 200 files.
    const many: Record<string, Uint8Array> = { "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD) };
    for (let i = 0; i < 201; i++) many[`zip-skill/f${i}.txt`] = strToU8("x");
    const refused = await owner.post(url, { dataBase64: zipB64(many) });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toMatchObject({
      error: { message: expect.stringContaining("200-file limit") },
    });
    const list = (await (await owner.get(base("zip_limit_agent"))).json()) as AgentSkillsResponse;
    expect(list.skills).toEqual([]);
    await expect(
      fs.stat(path.join(skillsDir(t.root, projectId, "zip_limit_agent"), "zip-skill")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("archive: the uncompressed caps come off the central directory, not off what inflated", async () => {
    await createPlainAgent("zip_declared_agent");
    const url = `${base("zip_declared_agent")}/archive`;
    // Both archives are a few hundred bytes on the wire and inflate to one byte per entry, so
    // caps measured on what came back would pass them — while the reader has already allocated
    // every declared byte to inflate into. These exercise the same size-limit branches as
    // compressing multi-megabyte fixtures, without spending the test's deadline making a ZIP.
    const perFile = zipB64Declaring(
      { "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD), "zip-skill/big.bin": strToU8("x") },
      { "zip-skill/big.bin": 5 * 1024 * 1024 + 1 },
    );
    const oversizedFile = await owner.post(url, { dataBase64: perFile });
    expect(oversizedFile.status).toBe(400);
    expect(await oversizedFile.json()).toMatchObject({
      error: { message: expect.stringContaining("5MB uncompressed limit") },
    });
    // Six entries, each declaring less than the 5MB per-file cap and together more than 20MB.
    const parts: Record<string, Uint8Array> = { "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD) };
    const declared: Record<string, number> = {};
    for (let i = 0; i < 6; i++) {
      parts[`zip-skill/part${i}.bin`] = strToU8("x");
      declared[`zip-skill/part${i}.bin`] = 4 * 1024 * 1024;
    }
    const oversizedTotal = await owner.post(url, {
      dataBase64: zipB64Declaring(parts, declared),
    });
    expect(oversizedTotal.status).toBe(400);
    expect(await oversizedTotal.json()).toMatchObject({
      error: { message: expect.stringContaining("20MB uncompressed limit") },
    });
    const list = (await (
      await owner.get(base("zip_declared_agent"))
    ).json()) as AgentSkillsResponse;
    expect(list.skills).toEqual([]);
    await expect(
      fs.stat(path.join(skillsDir(t.root, projectId, "zip_declared_agent"), "zip-skill")),
    ).rejects.toMatchObject({ code: "ENOENT" });
  });

  it("archive: a directory entry is never inflated: 256 MB of zeros in it cost no memory", async () => {
    await createPlainAgent("zip_dir_bomb_agent");
    const url = `${base("zip_dir_bomb_agent")}/archive`;
    const zip = zeroDirectoryZip(
      { "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD) },
      "zip-skill/pad/",
      256,
    );
    expect(zip.byteLength).toBeLessThan(300 * 1024);
    const dataBase64 = Buffer.from(zip).toString("base64");
    let status = 0;
    const growth = await peakRssGrowth(async () => {
      status = (await owner.post(url, { dataBase64 })).status;
    });
    expect(status).toBe(201);
    // Inflating the entry takes all 256 MB at once, however soon they are dropped again.
    expect(growth).toBeLessThan(128 * 1024 * 1024);
    const dir = path.join(skillsDir(t.root, projectId, "zip_dir_bomb_agent"), "zip-skill");
    expect(await fs.readdir(dir)).toEqual(["SKILL.md"]);
  });

  it("archive: already installed is 409 skill_exists; overwrite replaces the directory (stale files removed)", async () => {
    await createPlainAgent("zip_over_agent");
    const url = `${base("zip_over_agent")}/archive`;
    const first = await member.post(url, {
      dataBase64: zipB64({
        "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD),
        "zip-skill/old.txt": strToU8("old\n"),
      }),
    });
    expect(first.status).toBe(201);

    // Same name again without overwrite: 409 with the name in the message (the web tab
    // reads it from there for the overwrite confirmation copy).
    const again = await member.post(url, {
      dataBase64: zipB64({ "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD) }),
    });
    expect(again.status).toBe(409);
    const err = (await again.json()) as { error: { code: string; message: string } };
    expect(err.error.code).toBe("skill_exists");
    expect(err.error.message).toMatch(/: zip-skill$/);

    // overwrite: true replaces the whole directory: old.txt is gone, new.txt appears.
    const updatedMd = ZIP_SKILL_MD.replace("version: 2026.08.01.2", "version: 2026.08.01.3");
    const res = await member.post(url, {
      dataBase64: zipB64({
        "zip-skill/SKILL.md": strToU8(updatedMd),
        "zip-skill/new.txt": strToU8("new\n"),
      }),
      overwrite: true,
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as AgentSkillsResponse;
    expect(body.skills.find((s) => s.name === "zip-skill")!.version).toBe("2026.08.01.3");
    const dir = path.join(skillsDir(t.root, projectId, "zip_over_agent"), "zip-skill");
    expect(await fs.readFile(path.join(dir, "SKILL.md"), "utf8")).toBe(updatedMd);
    expect(await fs.readFile(path.join(dir, "new.txt"), "utf8")).toBe("new\n");
    await expect(fs.access(path.join(dir, "old.txt"))).rejects.toThrow();
  });

  it("archive export: single-top-dir zip round-trips byte-identically; a non-installed name is 404", async () => {
    await createPlainAgent("zip_export_agent");
    const url = base("zip_export_agent");
    // Install a multi-file skill through the archive route (nested subdir + icon.svg).
    const files: Record<string, Uint8Array> = {
      "zip-skill/SKILL.md": strToU8(ZIP_SKILL_MD),
      "zip-skill/icon.svg": strToU8('<svg viewBox="0 0 24 24"><path d="M2 2h20"/></svg>\n'),
      "zip-skill/ref/notes.md": strToU8("notes\n"),
    };
    expect((await member.post(`${url}/archive`, { dataBase64: zipB64(files) })).status).toBe(201);

    // Export it: a direct binary attachment (application/zip), like the snapshot export.
    // The frontmatter declares a version explicitly, so the filename carries -v<version>.
    const res = await member.get(`${url}/zip-skill/archive`);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''zip-skill-v2026.08.01.2.zip",
    );
    const entries = unzipSync(new Uint8Array(await res.arrayBuffer()));
    // Single-top-dir layout with every installed file, byte-identical to the upload — the
    // export feeds back into the POST archive route unchanged.
    const fileNames = Object.keys(entries).filter((n) => !n.endsWith("/"));
    expect(fileNames.sort()).toEqual(Object.keys(files).sort());
    for (const [name, data] of Object.entries(files)) {
      expect(Buffer.from(entries[name]!)).toEqual(Buffer.from(data));
    }

    // Exporting a skill that isn't installed → 404 (same criterion as uninstall).
    expect((await member.get(`${url}/no-such-skill/archive`)).status).toBe(404);

    // Without an explicit frontmatter version: field the filename stays <name>.zip —
    // parseSkillFrontmatter's defaulted 1 must not be presented as a declared version.
    const noVersion = "---\nname: nover-skill\ndescription: No version field\n---\nbody\n";
    expect(
      (
        await member.post(`${url}/archive`, {
          dataBase64: zipB64({ "SKILL.md": strToU8(noVersion) }),
        })
      ).status,
    ).toBe(201);
    const plain = await member.get(`${url}/nover-skill/archive`);
    expect(plain.status).toBe(200);
    expect(plain.headers.get("content-disposition")).toBe(
      "attachment; filename*=UTF-8''nover-skill.zip",
    );
  });

  /**
   * The Skill-library badge gate. It is computed from the files on disk against the bundled
   * library, so the cases that matter are the three ways a directory can fail to be an update:
   * already current, not in the library at all, and unreadable.
   */
  describe("pluginUpdates on the Agent list", () => {
    const listAgents = async (): Promise<AgentsResponse["agents"]> =>
      ((await (await owner.get(`/api/projects/${projectId}/agents`)).json()) as AgentsResponse)
        .agents;
    /** Rewrites an installed SKILL.md's frontmatter version, which is what "behind" means. */
    const setInstalledVersion = async (agentId: string, name: string, version: string) => {
      const file = path.join(skillsDir(t.root, projectId, agentId), name, "SKILL.md");
      const raw = await fs.readFile(file, "utf8");
      await fs.writeFile(file, raw.replace(/^version:.*$/m, `version: ${version}`), "utf8");
    };

    it("is empty for a freshly installed Skill, and names the library version once it falls behind", async () => {
      await createPlainAgent("bare_updates");
      expect(
        (await owner.post(plugins("bare_updates"), { names: ["agent-development"] })).status,
      ).toBe(201);

      const fresh = (await listAgents()).find((a) => a.agentId === "bare_updates")!;
      expect(fresh.skillCount).toBe(skillNamesOf("agent-development").length);
      expect(fresh.pluginUpdates).toEqual([]);

      // Age one installed copy: the library's same skill now carries a higher version than the
      // disk does. The update is reported once, by PLUGIN, however many of its skills lag, and
      // labelled with the library's content version (its newest part).
      await setInstalledVersion("bare_updates", "penguin-sdk", "2000.01.01.1");
      const behind = (await listAgents()).find((a) => a.agentId === "bare_updates")!;
      expect(behind.pluginUpdates).toEqual([
        {
          name: "agent-development",
          version: pluginContentVersion(librarySkill("penguin-sdk")!.plugin),
        },
      ]);
      // Reinstalling IS the update, so the badge clears with the same request the trail ends on.
      expect(
        (await owner.post(plugins("bare_updates"), { names: ["agent-development"] })).status,
      ).toBe(201);
      expect((await listAgents()).find((a) => a.agentId === "bare_updates")!.pluginUpdates).toEqual(
        [],
      );
    });

    it("reads a copy installed under the legacy version spelling as the same version", async () => {
      await createPlainAgent("legacy_updates");
      expect(
        (await owner.post(plugins("legacy_updates"), { names: ["agent-development"] })).status,
      ).toBe(201);
      // The library skill's own version as it was spelled before the rename: same date, same
      // sequence number, so the installed copy is current and nothing is reported behind.
      const legacy = librarySkill("penguin-sdk")!.skill.version.replace(
        /^(\d{4})\.(\d{2})\.(\d{2})\./,
        "$1-$2-$3.",
      );
      await setInstalledVersion("legacy_updates", "penguin-sdk", legacy);
      const agent = (await listAgents()).find((a) => a.agentId === "legacy_updates")!;
      expect(agent.pluginUpdates).toEqual([]);
    });

    it("never lists a Skill the library does not carry, however old it looks", async () => {
      await createPlainAgent("byo_updates");
      const zip = zipSync({
        "SKILL.md": strToU8(
          "---\nname: byo-skill\ndescription: hand written\nversion: 1\n---\nbody\n",
        ),
      });
      const res = await owner.post(`${base("byo_updates")}/archive`, {
        dataBase64: Buffer.from(zip).toString("base64"),
      });
      expect(res.status).toBe(201);
      const agent = (await listAgents()).find((a) => a.agentId === "byo_updates")!;
      expect(agent.skillCount).toBe(1);
      // Nothing to be behind: there is no library copy to reinstall over it.
      expect(agent.pluginUpdates).toEqual([]);
    });

    it("counts a directory with no readable SKILL.md as neither installed nor an update", async () => {
      await createPlainAgent("broken_updates");
      await fs.mkdir(path.join(skillsDir(t.root, projectId, "broken_updates"), "penguin-sdk"), {
        recursive: true,
      });
      const agent = (await listAgents()).find((a) => a.agentId === "broken_updates")!;
      expect(agent.skillCount).toBe(0);
      expect(agent.pluginUpdates).toEqual([]);
    });
  });

  /**
   * Versions part by part, on a library of one fixture plugin (`sample`: npm 1.0.0, two skills
   * and a hook package, each starting at one date version) that a temp host package holds — so a
   * part can be bumped the way a later release bumps it.
   *
   * - Right after the upgrade, an Agent whose copy the previous release wrote — every part
   *   stamped with the plugin's one date version — is current: nothing is offered.
   * - A newer version of one skill, or of the hook package (its hooks contribution's `version`), is an
   *   update for that plugin, named once; a new npm version alone is not. Reinstalling clears it.
   * - An older version of a part put in the library after the copy was installed leaves the copy
   *   as it was, and the Agent list names the plugin as ahead, with the library's version; a part
   *   behind at the same time makes it an update instead, never both. Reinstalling clears it.
   * - A plugin is installed on and uninstalled from an Agent by the npm package name `penguin
   *   plugin list` prints as well as by its plugin name; a package the library lacks is 404.
   * - On two Agents whose files lay still, a Skill edited, put in and replaced by hand, a plugin
   *   updated and uninstalled, and a Skill uninstalled each show with the next question, in the
   *   Skills and in the plugins answer, and only on their own Agent.
   * - Each install, import, update and uninstall of a plugin, a Skill and a hook package is told
   *   once to everyone who can see the Project and to nobody else, with the Agent it is about, an
   *   update the server makes by itself (company mode's) too; a refused request, and a question,
   *   tell nothing.
   * - The org runtime's per-plugin answer pairs the part that is behind with its library side.
   * - The listing shows the npm version beside each part's dated version.
   * - A library plugin's README.md is served from its package root; none, or no such plugin, is 404.
   */
  describe("versions part by part, on a fixture library", () => {
    let host: string;
    const sampleDir = () => path.join(host, "node_modules", "@penguinharness", "sample");
    const write = async (rel: string, text: string) => {
      await fs.mkdir(path.dirname(path.join(sampleDir(), rel)), { recursive: true });
      await fs.writeFile(path.join(sampleDir(), rel), text);
    };
    const skillMd = (name: string, version: string) =>
      `---\nname: ${name}\ndescription: Do ${name}.\nversion: ${version}\n---\n\n## Before you start\n`;
    /** The sample plugin's package.json (its npm version) and its table (its hook package's dated version). */
    const declare = async (version: string, hooksVersion: string) => {
      await write(
        "package.json",
        JSON.stringify({
          name: "@penguinharness/sample",
          version,
          description: "A sample plugin.",
        }),
      );
      await write(
        "ifaces.json",
        contentTable("@penguinharness/sample", {
          card: { category: "office-productivity" },
          skills: ["one", "two"],
          hooks: { version: hooksVersion, stop: [{ command: "stop.mjs" }] },
        }),
      );
    };
    const listed = async (agentId: string) =>
      (
        (await (await owner.get(`/api/projects/${projectId}/agents`)).json()) as AgentsResponse
      ).agents.find((a) => a.agentId === agentId)!;
    const updatesOf = async (agentId: string) => (await listed(agentId)).pluginUpdates;

    beforeEach(async () => {
      host = await fs.mkdtemp(path.join(t.root, "fixture-library-"));
      await fs.writeFile(
        path.join(host, "package.json"),
        JSON.stringify({ name: "fixture-host", dependencies: { "@penguinharness/sample": "*" } }),
      );
      await declare("1.0.0", "2026.10.04.1");
      await write("skills/one/SKILL.md", skillMd("one", "2026.10.04.1"));
      await write("skills/two/SKILL.md", skillMd("two", "2026.10.04.1"));
      await write("hooks/stop.mjs", "export {};\n");
      usePushedPluginLibrary(host);
    });
    afterEach(async () => {
      usePushedPluginLibrary(null);
      await fs.rm(host, { recursive: true, force: true });
    });

    it("offers nothing right after the upgrade, then names the plugin once a skill moves on", async () => {
      await createPlainAgent("parts_skill");
      expect((await owner.post(plugins("parts_skill"), { names: ["sample"] })).status).toBe(201);
      // What the previous release wrote: every part at the plugin's one date version.
      const installed = path.join(skillsDir(t.root, projectId, "parts_skill"), "two", "SKILL.md");
      expect(await fs.readFile(installed, "utf8")).toContain("version: 2026.10.04.1");
      expect(await updatesOf("parts_skill")).toEqual([]);

      await write("skills/two/SKILL.md", skillMd("two", "2026.10.09.1"));
      expect(await updatesOf("parts_skill")).toEqual([{ name: "sample", version: "2026.10.09.1" }]);

      expect((await owner.post(plugins("parts_skill"), { names: ["sample"] })).status).toBe(201);
      expect(await updatesOf("parts_skill")).toEqual([]);
    });

    it("names the plugin when its hook package moves on, and never for a new npm version alone", async () => {
      await createPlainAgent("parts_hook");
      expect((await owner.post(plugins("parts_hook"), { names: ["sample"] })).status).toBe(201);
      await declare("2.0.0", "2026.10.04.1");
      expect(await updatesOf("parts_hook")).toEqual([]);

      await declare("2.0.0", "2026.10.09.2");
      expect(await updatesOf("parts_hook")).toEqual([{ name: "sample", version: "2026.10.09.2" }]);
      const hooksJson = JSON.parse(
        await fs.readFile(
          path.join(hooksDir(t.root, projectId, "parts_hook"), "sample", "hooks.json"),
          "utf8",
        ),
      ) as { version: string };
      expect(hooksJson.version).toBe("2026.10.04.1");
    });

    it("names the plugin as ahead when an older version goes into the library, and as an update instead once a part is behind", async () => {
      await createPlainAgent("parts_ahead");
      expect((await owner.post(plugins("parts_ahead"), { names: ["sample"] })).status).toBe(201);
      expect(await listed("parts_ahead")).toMatchObject({ pluginUpdates: [], pluginsAhead: [] });

      // The library is given an older skill two: the Agent's copy stays where it was.
      await write("skills/two/SKILL.md", skillMd("two", "2026.10.01.1"));
      const installed = path.join(skillsDir(t.root, projectId, "parts_ahead"), "two", "SKILL.md");
      expect(await fs.readFile(installed, "utf8")).toContain("version: 2026.10.04.1");
      expect(await listed("parts_ahead")).toMatchObject({
        pluginUpdates: [],
        pluginsAhead: [{ name: "sample", version: "2026.10.04.1" }],
      });

      // Skill one moves past the copy as well: reinstalling is an update now, never both.
      await write("skills/one/SKILL.md", skillMd("one", "2026.10.09.1"));
      expect(await listed("parts_ahead")).toMatchObject({
        pluginUpdates: [{ name: "sample", version: "2026.10.09.1" }],
        pluginsAhead: [],
      });

      expect((await owner.post(plugins("parts_ahead"), { names: ["sample"] })).status).toBe(201);
      expect(await fs.readFile(installed, "utf8")).toContain("version: 2026.10.01.1");
      expect(await listed("parts_ahead")).toMatchObject({ pluginUpdates: [], pluginsAhead: [] });
    });

    it("shows a change made by hand or by a request with the next question, on its own Agent alone", async () => {
      const url = (agentId: string, list: string) =>
        `/api/projects/${projectId}/agents/${agentId}/${list}`;
      const at = (agentId: string, name: string) =>
        path.join(skillsDir(t.root, projectId, agentId), name);
      /** Dates an Agent's Skills into the past: files at rest are what an answer may be kept from. */
      const settle = async (agentId: string) => {
        for (const name of await fs.readdir(at(agentId, ""))) {
          for (const file of [...(await fs.readdir(at(agentId, name))), "."])
            await fs.utimes(path.join(at(agentId, name), file), 1_700_000_000, 1_700_000_000);
        }
      };
      /** What both answers say of the Agent's Skills, which must be the same. */
      const shown = async (agentId: string) => {
        const [skills, all] = await Promise.all(
          ["skills", "plugins"].map(
            async (list) =>
              (await (await owner.get(url(agentId, list))).json()) as AgentSkillsResponse,
          ),
        );
        expect(all!.skills).toEqual(skills!.skills);
        return Object.fromEntries(skills!.skills.map((s) => [s.name, [s.description, s.version]]));
      };
      const one = ["Do one.", "2026.10.04.1"];
      const two = ["Do two.", "2026.10.04.1"];
      for (const agentId of ["fresh_a", "fresh_b"]) {
        await createPlainAgent(agentId);
        await owner.post(plugins(agentId), { names: ["sample"] });
        await settle(agentId);
        expect(await shown(agentId)).toEqual({ one, two });
      }

      const file = path.join(at("fresh_a", "one"), "SKILL.md");
      await fs.writeFile(file, (await fs.readFile(file, "utf8")).replace("Do one.", "Go one."));
      expect(await shown("fresh_a")).toEqual({ one: ["Go one.", one[1]], two });

      await fs.cp(at("fresh_a", "two"), at("fresh_a", "three"), { recursive: true });
      expect(await shown("fresh_a")).toEqual({ one: ["Go one.", one[1]], two, three: two });

      await settle("fresh_a");
      await shown("fresh_a");
      await fs.rm(at("fresh_a", "one"), { recursive: true });
      await fs.rename(at("fresh_a", "three"), at("fresh_a", "one"));
      expect(await shown("fresh_a")).toEqual({ one: two, two });

      await write("skills/two/SKILL.md", skillMd("two", "2026.10.09.1"));
      await owner.post(plugins("fresh_a"), { names: ["sample"] });
      expect(await shown("fresh_a")).toEqual({ one, two: ["Do two.", "2026.10.09.1"] });

      expect((await owner.delete(url("fresh_a", "skills/one"))).status).toBe(204);
      expect(Object.keys(await shown("fresh_a"))).toEqual(["two"]);
      expect((await owner.delete(url("fresh_a", "plugins/sample"))).status).toBe(200);
      expect(await shown("fresh_a")).toEqual({});
      expect(await shown("fresh_b")).toEqual({ one, two });
    });

    it("tells the Project's people, and nobody else, that an Agent's installed parts changed", async () => {
      const agentId = "told_agent";
      await createPlainAgent(agentId);
      const of = (list: string) => `/api/projects/${projectId}/agents/${agentId}/${list}`;
      const told: Record<string, unknown[]> = {};
      const leave = ["owner_s", "member_s", "outsider_s"].map((userId) => {
        told[userId] = [];
        return t.deps.channels.get(userChannelKey(userId)).subscribe((evt) => {
          const event = JSON.parse(evt.data) as { type: string };
          if (event.type === "agent_installs_changed") told[userId]!.push(event);
        });
      });
      const zip = (files: Record<string, string>) => ({
        dataBase64: Buffer.from(
          zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, strToU8(v)]))),
        ).toString("base64"),
      });
      const hook = { name: "own", version: "2026.10.04.1", stop: [{ command: "stop.mjs" }] };
      const writes: Array<[number, () => Promise<Response> | Response]> = [
        [201, () => owner.post(of("plugins"), { names: ["sample"] })],
        [201, () => member.post(of("plugins"), { names: ["sample"] })],
        [201, () => member.post(of("skills/archive"), zip({ "SKILL.md": skillMd("own", "1") }))],
        [
          201,
          () =>
            member.post(
              of("hooks/archive"),
              zip({ "hooks.json": JSON.stringify(hook), "stop.mjs": "export {};\n" }),
            ),
        ],
        [204, () => member.delete(of("skills/own"))],
        [204, () => member.delete(of("hooks/own"))],
        [200, () => owner.delete(of("plugins/sample"))],
      ];
      const event = { type: "agent_installs_changed", projectId, agentId };
      for (const [i, [status, write]] of writes.entries()) {
        expect((await write()).status).toBe(status);
        expect(told, `after write ${i}`).toEqual({
          owner_s: Array.from({ length: i + 1 }, () => event),
          member_s: Array.from({ length: i + 1 }, () => event),
          outsider_s: [],
        });
      }

      await t.deps.agentService.updatePlugin(projectId, agentId, "sample");
      expect(told.owner_s).toHaveLength(writes.length + 1);

      expect((await owner.post(of("plugins"), { names: ["no-such-plugin"] })).status).toBe(404);
      expect((await outsider.post(of("plugins"), { names: ["sample"] })).status).toBe(404);
      expect((await member.delete(of("skills/own"))).status).toBe(404);
      expect((await owner.get(of("plugins"))).status).toBe(200);
      expect(told.owner_s).toHaveLength(writes.length + 1);
      for (const off of leave) off();
    });

    it("installs and uninstalls a plugin by the npm package name as well as by its name", async () => {
      await createPlainAgent("by_package");
      const skillNames = async () =>
        (await fs.readdir(skillsDir(t.root, projectId, "by_package")).catch(() => [])).sort();
      expect(
        (await owner.post(plugins("by_package"), { names: ["@penguinharness/sample"] })).status,
      ).toBe(201);
      expect(await skillNames()).toEqual(["one", "two"]);

      const removed = await owner.delete(
        `${plugins("by_package")}/${encodeURIComponent("@penguinharness/sample")}`,
      );
      expect(removed.status).toBe(200);
      expect(
        ((await removed.json()) as { removed: { skills: string[] } }).removed.skills.sort(),
      ).toEqual(["one", "two"]);
      expect(await skillNames()).toEqual([]);

      const unknown = await owner.post(plugins("by_package"), { names: ["@acme/nowhere"] });
      expect(unknown.status).toBe(404);
      expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
        "unknown_plugin",
      );
    });

    it("answers the org runtime with the part that is behind, paired with its library side", async () => {
      await createPlainAgent("parts_org");
      expect((await owner.post(plugins("parts_org"), { names: ["sample"] })).status).toBe(201);
      const ask = () => t.deps.agentService.pluginVersion(projectId, "parts_org", "sample");
      // Current: the library side is no newer, so a pass leaves it alone.
      expect(await ask()).toEqual({ installed: "2026.10.04.1", library: "2026.10.04.1" });

      await write("skills/one/SKILL.md", skillMd("one", "2026.10.09.3"));
      expect(await ask()).toEqual({ installed: "2026.10.04.1", library: "2026.10.09.3" });
      // An Agent carrying none of it has nothing installed to compare.
      expect(await t.deps.agentService.pluginVersion(projectId, "default_agent", "sample")).toEqual(
        {
          installed: null,
          library: "2026.10.09.3",
        },
      );
    });

    it("lists the npm version beside each part's dated version", async () => {
      const body = (await (await member.get("/api/plugins")).json()) as PluginLibraryResponse;
      const sample = body.groups.flatMap((g) => g.plugins).find((p) => p.name === "sample")!;
      expect(sample).toMatchObject({ version: "1.0.0", hookVersion: "2026.10.04.1" });
      expect(sample.skills.map((s) => s.version)).toEqual(["2026.10.04.1", "2026.10.04.1"]);
    });

    it("serves a library plugin's README.md, and 404 without one or for no such plugin", async () => {
      const readme = `/api/plugins/sample/readme`;
      const missing = await member.get(readme);
      expect(missing.status).toBe(404);
      expect(((await missing.json()) as { error: { code: string } }).error.code).toBe(
        "readme_not_found",
      );

      await write("README.md", "# Sample\n\nWhat it does.\n");
      const found = await member.get(readme);
      expect(found.status).toBe(200);
      expect(await found.json()).toEqual({ name: "sample", readme: "# Sample\n\nWhat it does.\n" });

      const unknown = await member.get("/api/plugins/no-such-plugin/readme");
      expect(unknown.status).toBe(404);
      expect(((await unknown.json()) as { error: { code: string } }).error.code).toBe(
        "unknown_plugin",
      );
    });
  });
});
