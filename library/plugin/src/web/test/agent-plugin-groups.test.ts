/**
 * An Agent's plugins, and which plugin each of its parts belongs to, as the Agent settings
 * Plugins tab lists them (library/plugin/src/web/agent-plugin-groups.ts).
 *
 * - Given a library plugin, its Skills (by name), its hook package (by the plugin's name), its MCP
 *   entries (by their `plugin`) and its workbenches (by their receipts) are listed under it; a
 *   Skill, hook package or workbench nothing names is the user's own, and an MCP entry the user
 *   added is listed nowhere.
 * - Given a plugin an admin removed from the library, the parts its records name stay under it,
 *   marked "not in library"; its Skills can no longer be told apart and are the user's, and a hook
 *   package named after nothing anyone knows is the user's too.
 * - A plugin the server lists the Agent as behind on reads "update"; one it lists the Agent's copy
 *   as newer than the library on reads "ahead"; one missing a part reads "incomplete"; one with
 *   every part reads "installed". "update" and "ahead" carry the library's version, what
 *   reinstalling brings: its npm version as the row shows it, or the content version the server
 *   named when the library entry has none; the others carry none.
 * - Given a plugin missing one Skill, it names that Skill as missing and nothing else.
 * - Given a library plugin the Agent carries nothing of, it is available under the category its
 *   group gave it; a package of server modules alone is not.
 */
import { describe, expect, it } from "vitest";
import type {
  AgentMcpServerItem,
  AgentPluginsInstallResponse,
  PluginGroupItem,
  PluginItem,
  WorkbenchInfo,
} from "@prismshadow/penguin-server/api";
import { agentPluginGroups } from "@prismshadow/penguin-library-plugin/web/agent-plugin-groups";

const skill = (name: string) => ({ name, description: "", version: "1" });
const hook = (name: string) => ({ name, description: "", version: "1", events: ["stop"] });
const mcp = (name: string, plugin?: string): AgentMcpServerItem => ({
  name,
  transport: "http",
  target: `https://${name}.example`,
  ...(plugin !== undefined ? { plugin } : {}),
  missingKeys: [],
  signIn: false,
});
const workbench = (id: string) => ({ id, name: id }) as WorkbenchInfo;

const CHARTS = {
  name: "charts",
  skills: [skill("chart"), skill("plot")],
  hooks: ["stop"],
  mcpServers: [{ name: "chart-api" }],
  workbenches: [{ name: "board", version: "1" }],
} as unknown as PluginItem;

const NOTES_KIT = {
  name: "notes-kit",
  skills: [skill("jot")],
  hooks: [],
  mcpServers: [],
  workbenches: [],
} as unknown as PluginItem;

/** A package of server modules alone: nothing of it goes on an Agent. */
const SANDBOX = {
  name: "sandbox-box",
  skills: [],
  hooks: [],
  mcpServers: [],
  workbenches: [],
} as unknown as PluginItem;

/** The library as the server answers it: plugins under their category. */
const lib = (...groups: Array<[string, PluginItem[]]>): PluginGroupItem[] =>
  groups.map(([id, plugins]) => ({ id, title: id, plugins }) as PluginGroupItem);

const installed = (
  over: Partial<AgentPluginsInstallResponse> = {},
): AgentPluginsInstallResponse => ({
  skills: [skill("chart"), skill("plot"), skill("notes")],
  hooks: [hook("charts"), hook("mine")],
  mcpServers: [mcp("chart-api", "charts"), mcp("my-api")],
  workbenches: [{ name: "board", plugin: "charts", version: "1" }],
  ...over,
});

const names = (parts: { skills: { name: string }[]; hooks: { name: string }[] }) => ({
  skills: parts.skills.map((s) => s.name),
  hooks: parts.hooks.map((h) => h.name),
});

describe("an Agent's parts by plugin", () => {
  it("lists a library plugin's parts under it, and what nothing names as the user's own", () => {
    const { groups, own } = agentPluginGroups(
      lib(["visual", [CHARTS]]),
      installed(),
      [workbench("board"), workbench("todo")],
      [],
    );
    expect(groups.map((g) => g.name)).toEqual(["charts"]);
    const [charts] = groups;
    expect(names(charts!.parts)).toEqual({ skills: ["chart", "plot"], hooks: ["charts"] });
    expect(charts!.parts.mcpServers.map((m) => m.name)).toEqual(["chart-api"]);
    expect(charts!.parts.workbenches.map((w) => w.id)).toEqual(["board"]);
    expect(names(own)).toEqual({ skills: ["notes"], hooks: ["mine"] });
    expect(own.workbenches.map((w) => w.id)).toEqual(["todo"]);
    expect(own.mcpServers).toEqual([]);
  });

  it("keeps the recorded parts of a plugin gone from the library, and gives its Skills to the user", () => {
    const { groups, own } = agentPluginGroups([], installed(), [workbench("board")], []);
    expect(groups.map((g) => [g.name, g.status, g.plugin])).toEqual([
      ["charts", "not-in-library", null],
    ]);
    expect(names(groups[0]!.parts)).toEqual({ skills: [], hooks: ["charts"] });
    expect(groups[0]!.parts.workbenches.map((w) => w.id)).toEqual(["board"]);
    expect(names(own)).toEqual({ skills: ["chart", "plot", "notes"], hooks: ["mine"] });
  });

  it.each([
    {
      state: "behind the library",
      lists: installed(),
      behind: ["charts"],
      ahead: [],
      status: "update",
      libraryVersion: "2",
    },
    {
      state: "newer than the library",
      lists: installed(),
      behind: [],
      ahead: ["charts"],
      status: "ahead",
      libraryVersion: "0",
    },
    {
      state: "missing a part",
      lists: installed({ skills: [skill("chart")] }),
      behind: [],
      ahead: [],
      status: "incomplete",
      libraryVersion: null,
    },
    {
      state: "whole",
      lists: installed(),
      behind: [],
      ahead: [],
      status: "installed",
      libraryVersion: null,
    },
  ])("reads a plugin $state as $status", ({ lists, behind, ahead, status, libraryVersion }) => {
    const { groups } = agentPluginGroups(
      lib(["visual", [CHARTS]]),
      lists,
      [workbench("board")],
      behind.map((name) => ({ name, version: "2" })),
      ahead.map((name) => ({ name, version: "0" })),
    );
    expect([groups[0]!.status, groups[0]!.libraryVersion]).toEqual([status, libraryVersion]);
  });

  it("names the library's npm version for a plugin behind or ahead of it, as its row shows it", () => {
    const released = { ...CHARTS, version: "0.2.0" } as PluginItem;
    for (const [behind, ahead] of [
      [["charts"], []],
      [[], ["charts"]],
    ] as const) {
      const { groups } = agentPluginGroups(
        lib(["visual", [released]]),
        installed(),
        [workbench("board")],
        behind.map((name) => ({ name, version: "2026.12.08.1" })),
        ahead.map((name) => ({ name, version: "2026.12.06.1" })),
      );
      expect(groups[0]!.libraryVersion).toBe("0.2.0");
    }
  });

  it("names the one Skill a plugin is missing, and nothing else", () => {
    const { groups } = agentPluginGroups(
      lib(["visual", [CHARTS]]),
      installed({ skills: [skill("chart")] }),
      [workbench("board")],
      [],
    );
    expect(groups.map((g) => [g.name, g.status, g.missing])).toEqual([
      ["charts", "incomplete", { skills: ["plot"], hooks: false, mcpServers: [], workbenches: [] }],
    ]);
  });

  it("offers a library plugin the Agent carries nothing of under its category, and never a module-only package", () => {
    const { groups, available } = agentPluginGroups(
      lib(["visual", [CHARTS]], ["writing", [NOTES_KIT, SANDBOX]]),
      installed(),
      [workbench("board")],
      [],
    );
    expect(groups.map((g) => [g.name, g.category])).toEqual([["charts", "visual"]]);
    expect(available.map((g) => [g.name, g.category, g.status])).toEqual([
      ["notes-kit", "writing", "available"],
    ]);
    expect(available[0]!.parts).toEqual({ skills: [], hooks: [], mcpServers: [], workbenches: [] });
  });
});
