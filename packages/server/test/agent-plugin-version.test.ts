/**
 * An Agent's copy of a plugin records the plugin's npm version (05「插件库」, 2026-12-08).
 *
 * - Given a library plugin `@acme/kit` at npm version 1.2.0 that ships Skills, a hook package, an
 *   MCP server and a workbench, when it is installed on an Agent, then each part's own record on
 *   disk carries 1.2.0 (SKILL.md `plugin_version`, hooks.json `plugin_version`, the workbench
 *   receipt's and the MCP entry's `pluginVersion`), and the Agent's plugin listing names it on
 *   every part. The parts' dated versions are what they were.
 * - Given a copy written before the record (none of those fields on disk), the listing reads every
 *   part as before, without a version.
 * - Given the library moves to 1.3.0, reinstalling records 1.3.0.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hooksDir, skillsDir, systemConfigPath, workbenchesDir } from "@prismshadow/penguin-core";
import type { AgentPluginsInstallResponse } from "../src/api/types.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { contentTable, writePrefixPackage } from "./plugin-fixtures.js";

const PROJECT = "owner_v-plugin_version";
const HOST_KEY = "@prismshadow/penguin-server#WorkbenchHost";
const MAIN_KEY = "@prismshadow/penguin-server#WorkbenchMain";
const DATED = "2026.12.08.1";

const skill = (name: string) =>
  `---\nname: ${name}\ndescription: Do ${name}.\nversion: ${DATED}\n---\n\nBody.\n`;

/** `@acme/kit` at `version`: two Skills, a hook package, an MCP server and a workbench. */
const kit = (version: string) => ({
  "package.json": JSON.stringify({ name: "@acme/kit", version }),
  "ifaces.json": contentTable("@acme/kit", {
    skills: ["kit-guide", "kit-notes"],
    hooks: { version: DATED, stop: [{ command: "stop.mjs" }] },
    mcpServers: [
      { name: "kit-api", config: { transport: "http", url: "https://kit.invalid/mcp" } },
    ],
    workbenches: ["kitboard"],
  }),
  "skills/kit-guide/SKILL.md": skill("kit-guide"),
  "skills/kit-notes/SKILL.md": skill("kit-notes"),
  "hooks/stop.mjs": "process.exit(0);\n",
  "workbenches/kitboard/package.json": JSON.stringify({
    name: "kitboard",
    version: "1.0.0",
    type: "module",
    penguin: {
      version: DATED,
      modules: [
        {
          name: "Workbench",
          requires: { host: { iface: HOST_KEY, from: "Host" } },
          provides: { main: MAIN_KEY },
          contributes: {},
          children: [],
        },
      ],
    },
  }),
  "workbenches/kitboard/index.ts": "export default { modules: {} };\n",
});

describe(
  "an Agent's copy of a plugin records the plugin's npm version",
  { timeout: 30_000 },
  () => {
    let t: TestApp;
    let owner: ReturnType<typeof apiClient>;
    let agents = 0;

    beforeAll(async () => {
      t = await createTestApp();
      owner = apiClient(t.app, (await provisionUser(t.app, "owner_v")).cookie);
      const created = await owner.post("/api/projects", { projectId: PROJECT, name: "versions" });
      expect(created.status, await created.text()).toBe(201);
      await writePrefixPackage(t.root, "@acme/kit", kit("1.2.0"));
    });
    afterAll(async () => {
      await t.cleanup();
    });

    /** A fresh Agent with kit installed; answers its id and plugin route. */
    const agentWithKit = async () => {
      agents += 1;
      const agentId = `agent_${agents}`;
      const made = await owner.post(`/api/projects/${PROJECT}/agents`, {
        agentId,
        defaultPlugins: false,
      });
      expect(made.status, await made.text()).toBe(201);
      const route = `/api/projects/${PROJECT}/agents/${agentId}/plugins`;
      const installed = await owner.post(route, { names: ["kit"] });
      expect(installed.status, await installed.text()).toBe(201);
      return { agentId, route };
    };
    const listing = async (route: string) =>
      (await (await owner.get(route)).json()) as AgentPluginsInstallResponse;
    /** The version each kit part names in the listing, by kind and part. */
    const versionsOf = (body: AgentPluginsInstallResponse) => ({
      skills: body.skills
        .filter((s) => s.name.startsWith("kit-"))
        .map((s) => [s.name, s.version, s.pluginVersion]),
      hooks: body.hooks.map((h) => [h.name, h.version, h.pluginVersion]),
      mcpServers: body.mcpServers.map((m) => [m.name, m.plugin, m.pluginVersion]),
      workbenches: (body.workbenches ?? []).map((w) => [w.name, w.plugin, w.pluginVersion]),
    });
    const files = (agentId: string) => ({
      skill: path.join(skillsDir(t.root, PROJECT, agentId), "kit-guide", "SKILL.md"),
      hooks: path.join(hooksDir(t.root, PROJECT, agentId), "kit", "hooks.json"),
      receipt: path.join(workbenchesDir(t.root, PROJECT, agentId), "kitboard", ".plugin.json"),
      config: systemConfigPath(t.root, PROJECT, agentId),
    });

    it("writes the version into every part's record, and the listing names it on each", async () => {
      const { agentId, route } = await agentWithKit();
      const at = files(agentId);
      expect(await fs.readFile(at.skill, "utf8")).toMatch(/^plugin_version: 1\.2\.0$/m);
      expect(JSON.parse(await fs.readFile(at.hooks, "utf8"))).toMatchObject({
        version: DATED,
        plugin_version: "1.2.0",
      });
      expect(JSON.parse(await fs.readFile(at.receipt, "utf8"))).toMatchObject({
        plugin: "kit",
        version: DATED,
        pluginVersion: "1.2.0",
      });
      expect(await fs.readFile(at.config, "utf8")).toMatch(/pluginVersion: 1\.2\.0/);

      expect(versionsOf(await listing(route))).toEqual({
        skills: [
          ["kit-guide", DATED, "1.2.0"],
          ["kit-notes", DATED, "1.2.0"],
        ],
        hooks: [["kit", DATED, "1.2.0"]],
        mcpServers: [["kit-api", "kit", "1.2.0"]],
        workbenches: [["kitboard", "kit", "1.2.0"]],
      });
    });

    it("reads a copy written before the record as before, without a version", async () => {
      const { agentId, route } = await agentWithKit();
      const at = files(agentId);
      // What an older build wrote: the same records, none of them naming the npm version.
      for (const name of ["kit-guide", "kit-notes"]) {
        const file = path.join(skillsDir(t.root, PROJECT, agentId), name, "SKILL.md");
        await fs.writeFile(file, skill(name));
      }
      const hooks = JSON.parse(await fs.readFile(at.hooks, "utf8")) as Record<string, unknown>;
      delete hooks.plugin_version;
      await fs.writeFile(at.hooks, JSON.stringify(hooks));
      const receipt = JSON.parse(await fs.readFile(at.receipt, "utf8")) as Record<string, unknown>;
      delete receipt.pluginVersion;
      await fs.writeFile(at.receipt, JSON.stringify(receipt));
      const config = await fs.readFile(at.config, "utf8");
      await fs.writeFile(at.config, config.replace(/^[ \t]*pluginVersion: .*\n/m, ""));

      expect(versionsOf(await listing(route))).toEqual({
        skills: [
          ["kit-guide", DATED, undefined],
          ["kit-notes", DATED, undefined],
        ],
        hooks: [["kit", DATED, undefined]],
        mcpServers: [["kit-api", "kit", undefined]],
        workbenches: [["kitboard", "kit", undefined]],
      });
    });

    it("records the library's new version when the plugin is installed again", async () => {
      const { agentId, route } = await agentWithKit();
      await writePrefixPackage(t.root, "@acme/kit", kit("1.3.0"));
      try {
        expect((await owner.post(route, { names: ["kit"] })).status).toBe(201);
        expect(await fs.readFile(files(agentId).skill, "utf8")).toMatch(
          /^plugin_version: 1\.3\.0$/m,
        );
        const versions = versionsOf(await listing(route));
        expect(
          new Set(
            [
              ...versions.skills,
              ...versions.hooks,
              ...versions.mcpServers,
              ...versions.workbenches,
            ].map((part) => part[2]),
          ),
        ).toEqual(new Set(["1.3.0"]));
      } finally {
        await writePrefixPackage(t.root, "@acme/kit", kit("1.2.0"));
      }
    });
  },
);
