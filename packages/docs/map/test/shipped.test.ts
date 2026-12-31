import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { extractAll } from "../../references/src/extract/index";
import type { ExtractedData } from "../../references/src/types";
import { readShipped, withEntries } from "../src/shipped";
import type { Legend, MapEdge } from "../src/types";

const ROOT = path.resolve(import.meta.dirname, "../../../..");
const PRESETS = "packages/core/src/state/builtin-agents.ts";
const presets = `
export function systemAgentPreset() { return { plugins: [] }; }
export function builtinProjectAgentPresets() {
  const support = libraryPlugin("helper");
  return [
    { agentId: DEFAULT_AGENT_ID, preset: { plugins: loadPreinstalledPlugins() } },
    { agentId: SUPPORT_AGENT_ID, preset: { plugins: [support] } },
    { agentId: SYSTEM_AGENT_ID, preset: systemAgentPreset() },
  ];
}`;

let repo = "";
let contributed: { file: string; pkgSub: string; area: string; contributes: object }[] = [];
const write = (file: string, content: unknown) => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  const text = typeof content === "string" ? content : JSON.stringify(content);
  fs.writeFileSync(path.join(repo, file), text);
};
const serverLists = (dependencies: object, devDependencies = {}) =>
  write("packages/server/package.json", { dependencies, devDependencies });
/** A plugin of the repository; `carries` are the slots with something for an Agent. */
const plugin = (short: string, card: object | null, carries: string[] = [], manifest = {}) => {
  write(`plugins/${short}/package.json`, { name: `@penguinharness/${short}`, ...manifest });
  const slots = carries.map((slot) => [`PluginLibraryModule.${slot}`, [{ id: slot }]]);
  const cards = card && [{ title: short, titleZh: `${short}-zh`, ...card }];
  contributed.push({
    file: `plugins/${short}/src/index.ts`,
    pkgSub: short,
    area: "plugin",
    contributes: {
      ...(cards && { "PluginLibraryModule.cards": cards }),
      ...Object.fromEntries(slots),
    },
  });
};
const page = (dir: string, fields: object) =>
  contributed.push({
    file: `${dir}/src/web/module.ts`,
    pkgSub: path.basename(dir),
    area: dir.split("/")[0]!,
    contributes: { "WebAppModule.pages": [fields] },
  });
const read = () =>
  readShipped(repo, { modules: [], components: contributed } as unknown as ExtractedData);
const groups = () =>
  Object.fromEntries(
    Object.entries(read().shipped).map(([group, items]) => [group, items.map(({ id }) => id)]),
  );
const CODE = { main: "./dist/index.js" };

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), "map-shipped-"));
  contributed = [];
  write(PRESETS, presets);
  serverLists({ "@penguinharness/helper": "workspace:*", "@penguinharness/writer": "workspace:*" });
  plugin("helper", { preinstall: false }, ["skills"]);
  plugin("writer", {}, ["skills"]);
});
afterEach(() => fs.rmSync(repo, { recursive: true }));

describe("where the official plugins take effect", () => {
  it("puts each in the group its card and its content decide", () => {
    plugin("wall", { preinstall: false }, [], CODE);
    plugin("keeper", { preinstall: true }, [], CODE);
    page("library/shop", { title: "Shop", titleZh: "商店", app: { order: 20 } });
    page("library/till", { title: "Till", app: { order: 10 } });
    page("library/plain", { title: "Plain" });
    expect(read().errors).toEqual([]);
    expect(groups()).toEqual({
      "default-agent": ["writer"],
      "system-agent": ["till", "shop"],
      "support-agent": ["helper"],
      "every-project": ["keeper"],
      "on-demand": ["wall"],
    });
  });

  it("names a plugin under the default Agent and not as a module, and its app under the system Agent", () => {
    serverLists({ "@penguinharness/both": "workspace:*", "@penguinharness/helper": "workspace:*" });
    plugin("both", { preinstall: true }, ["hooks"], CODE);
    page("plugins/both", { title: "Both", app: { order: 1 } });
    expect(groups()).toMatchObject({
      "default-agent": ["both"],
      "system-agent": ["both"],
      "every-project": [],
    });
  });

  it("does not give the default Agent what the library does not offer", () => {
    plugin("tester", {}, ["skills"], CODE);
    expect(groups()["on-demand"]).toEqual(["tester"]);
  });

  it("reads a plugin of another repository from its installed package", () => {
    const from = "https://github.com/Some/apps/releases/download/v1/guide-1.tgz";
    serverLists(
      { "@penguinharness/helper": "workspace:*" },
      {
        "@penguinharness/guide": from,
      },
    );
    expect(read().errors).toEqual([expect.stringContaining("guide")]);
    const dir = "packages/server/node_modules/@penguinharness/guide";
    write(`${dir}/package.json`, {});
    write(`${dir}/ifaces.json`, {
      modules: {
        Guide: {
          contributes: {
            "PluginLibraryModule.cards": [{ title: "Guide", titleZh: "指南" }],
            "PluginLibraryModule.skills": [{ id: "a" }],
          },
        },
      },
    });
    const { shipped, errors } = read();
    expect(errors).toEqual([]);
    expect(shipped["default-agent"]).toContainEqual({
      id: "guide",
      title: { zh: "指南", en: "Guide" },
      entries: ["extensions/plugins/guide"],
    });
  });

  it("gives each what it has in the trees: its folder, its Skills and the commands it brings", () => {
    page("library/till", { title: "Till", app: { order: 1 } });
    const entry = (id: string) => ({ id, name: id, size: 1 });
    const commands = {
      ...entry("entrances/cli/write"),
      children: [entry("entrances/cli/write/a")],
    };
    const legends = [
      { id: "files", total: 1, entries: [entry("extensions/plugins/writer")] },
      { id: "cli", total: 1, entries: [commands, entry("entrances/cli/other")] },
    ] as Legend[];
    const { shipped } = read();
    const uses = (from: string, to: string) => ({ from, to, kind: "uses" }) as MapEdge;
    const { "default-agent": writer, "system-agent": till } = withEntries(shipped, legends, [
      uses("entrances/cli/write", "extensions/plugins/writer"),
      uses("entrances/cli/other", "libraries/other"),
      uses("engine/server", "extensions/plugins/writer"),
    ]);
    expect(writer!.map(({ entries }) => entries)).toEqual([
      ["extensions/plugins/writer", "entrances/cli/write"],
    ]);
    // It is not in these trees.
    expect(till!.map(({ entries }) => entries)).toEqual([[]]);
  });

  it("says so when a public plugin comes with no installation", () => {
    plugin("draft", {}, ["skills"]);
    plugin("secret", {}, ["skills"], { private: true });
    expect(read().omissions).toEqual([expect.stringContaining("draft")]);
  });

  it.each([
    ["a card that is missing", () => plugin("bare", null, [], CODE)],
    ["a card that says something new", () => plugin("odd", { preinstall: "later" }, [], CODE)],
    ["a plugin that is listed and gone", () => serverLists({ "@penguinharness/gone": "1" })],
    ["another built-in Agent", () => write(PRESETS, presets.replace("SYSTEM_AGENT_ID", "MORE"))],
    [
      "a system Agent with plugins",
      () => write(PRESETS, presets.replace("plugins: []", "plugins: [x]")),
    ],
    ["presets written another way", () => write(PRESETS, "export const presets = [];")],
  ])("fails on %s", (_, change) => {
    change();
    expect(read().errors).not.toEqual([]);
  });
});

describe("the official plugins of this repository", () => {
  it("are all that the build puts into an installation", async () => {
    const script = (name: string) => import(pathToFileURL(path.join(ROOT, "scripts", name)).href);
    const { pluginPackages } = await script("build-plugins.mjs");
    const { externalPins } = await script("lib/external-plugins.mjs");
    const { readPnpmLock } = await script("lib/locked-prefix.mjs");
    const { offlineCandidates } = await script("lib/offline-archives.mjs");
    const server = JSON.parse(
      fs.readFileSync(path.join(ROOT, "packages/server/package.json"), "utf8"),
    ) as { dependencies: Record<string, string> };
    const prefix: { name: string }[] = await pluginPackages(ROOT);
    const archives: { name: string }[] = await offlineCandidates({
      pluginsSrc: path.join(ROOT, "plugins"),
      indexFile: path.join(ROOT, "library/plugin/src/builtin-index.json"),
      shipped: new Set(prefix.map(({ name }) => name)),
    });
    const pins: { name: string }[] = externalPins(ROOT, readPnpmLock(ROOT));
    const built = [...prefix, ...archives, ...pins]
      .map(({ name }) => name)
      .concat(Object.keys(server.dependencies))
      .filter((name) => name.startsWith("@penguinharness/"))
      .map((name) => name.slice("@penguinharness/".length));

    const { shipped, errors, omissions } = readShipped(ROOT, extractAll(ROOT));
    expect([...errors, ...omissions]).toEqual([]);
    const { "system-agent": apps, ...plugins } = shipped;
    const listed = Object.values(plugins).flatMap((items) => items.map(({ id }) => id));
    expect(listed).toEqual(expect.arrayContaining(built));
    expect(new Set(listed).size).toBe(listed.length);
    expect(apps.map(({ id }) => id)).toContain("task-manager");
  }, 60_000);
});
