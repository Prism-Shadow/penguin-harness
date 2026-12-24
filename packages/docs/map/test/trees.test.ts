import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readDataPaths } from "../src/extract/files";
import type { FoundPlace } from "../src/extract/found";
import { buildTrees, walk } from "../src/trees";
import type { Budget, MapNode, NodeKind, Tree } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });

const place = (id: string, kind: NodeKind, rest: Partial<MapNode> = {}): MapNode => ({
  id,
  kind,
  parent: null,
  title: text(id.split("/").at(-1)!),
  line: text(id),
  status: "shipped",
  weight: 2,
  ...rest,
});

const budgets = (["libraries", "packages", "commands", "skills"] as const).map(
  (key): Budget & { value: number } => ({ key, limit: 9, value: 1, reason: "" }),
);

/** The trees of these places, with `file` as what defines the ones that are commands. */
function grow(
  nodes: MapNode[],
  { wires = {}, commands = [] }: { wires?: Record<string, string[]>; commands?: string[] } = {},
) {
  const found = new Map(
    nodes.flatMap((node) =>
      node.source === undefined
        ? []
        : [
            [
              node.source,
              { source: node.source, code: node.code ?? [], file: node.code?.[0]?.path },
            ] as unknown as [string, FoundPlace],
          ],
    ),
  );
  return buildTrees(nodes, found, new Map(Object.entries(wires)), commands, budgets);
}

const tree = (trees: readonly Tree[], id: Tree["id"]) => trees.find((item) => item.id === id)!;
const names = (item: Tree) => [...walk(item.entries)].map((entry) => entry.name);

describe("the trees", () => {
  it("nest a command by its words, and count what can be typed below it", () => {
    const { trees } = grow([place("cli/config", "command", { source: "command:config" })], {
      commands: ["config lang", "config model add", "config model list", "run"],
    });
    const [config] = tree(trees, "cli").entries;
    expect(names(tree(trees, "cli"))).toEqual(["config", "lang", "model", "add", "list"]);
    expect(config).toMatchObject({ size: 3 });
    expect(config!.children![1]).toMatchObject({ id: "cli/config/model", place: "cli/config" });
  });

  it("hang a path from the longest other path it lies in", () => {
    const { trees } = grow([
      place("disk/project", "file", { source: "file:projects/<project>", title: text("x/") }),
      place("disk/traces", "file", {
        source: "file:projects/<project>/agents/<agent>/traces",
        title: text("traces/"),
      }),
    ]);
    const [project] = tree(trees, "data").entries;
    expect(project!.name).toBe("projects/<project>/");
    expect(project!.children!.map((entry) => entry.name)).toEqual(["agents/<agent>/traces/"]);
  });

  it("put a plugin and its only Skill on one line, and wire that line", () => {
    const { trees, wires } = grow(
      [
        place("chat", "capability"),
        place("plugins/one", "plugin", { source: "plugin:one" }),
        place("skills/one", "skill", { source: "skill:one/one", parent: "plugins/one" }),
        place("plugins/two", "plugin", { source: "plugin:two" }),
        place("skills/a", "skill", { source: "skill:two/a", parent: "plugins/two" }),
        place("skills/b", "skill", { source: "skill:two/b", parent: "plugins/two" }),
      ],
      { wires: { chat: ["skill:one/one", "skill:two/b"] } },
    );
    expect(names(tree(trees, "skills"))).toEqual(["one/", "two/", "a", "b"]);
    expect(wires.map((wire) => wire.entry)).toEqual(["plugins/one", "skills/b"]);
  });
});

describe("the wires", () => {
  const command = (word: string, rest: Partial<MapNode> = {}) =>
    place(`cli/${word}`, "command", {
      source: `command:${word}`,
      code: [{ path: `${word}.ts`, role: text("") }],
      ...rest,
    });
  const code = (word: string) => [{ path: `${word}.ts`, role: text("") }];

  it("come from the code a capability names, and before what a part of another names", () => {
    const { wires } = grow([
      command("run"),
      command("goal"),
      place("cost", "capability"),
      place("cost/part", "part", { parent: "cost", code: [...code("run"), ...code("goal")] }),
      place("chat", "capability", { code: code("run") }),
    ]);
    expect(wires).toEqual([
      { feature: "chat", entry: "cli/run" },
      { feature: "cost", entry: "cli/goal" },
    ]);
  });

  it("stand once on a branch, at the highest entry they are written for", () => {
    const { wires } = grow(
      [command("agent"), place("agent", "capability"), place("plugins", "capability")],
      {
        commands: ["agent ls", "agent plugin add"],
        wires: { agent: ["command:agent", "command:agent ls"], plugins: ["command:agent plugin"] },
      },
    );
    expect(wires).toEqual([
      { feature: "agent", entry: "cli/agent" },
      { feature: "plugins", entry: "cli/agent/plugin" },
    ]);
  });

  it("leave entries that serve no capability, named by the highest one", () => {
    const { trees } = grow(
      [
        command("run"),
        command("lost"),
        command("server", { base: true }),
        place("chat", "capability", { code: code("run") }),
      ],
      { commands: ["lost here", "lost there"] },
    );
    expect(tree(trees, "cli").unserved).toEqual(["cli/lost"]);
  });

  it("refuse an entry that is gone, one that is shared by all, and one that everything names", () => {
    const capabilities = ["a", "b", "c", "d", "e", "f"].map((id) => place(id, "capability"));
    const { errors } = grow([command("run"), command("server", { base: true }), ...capabilities], {
      wires: {
        ...Object.fromEntries(capabilities.map(({ id }) => [id, ["command:run"]])),
        a: ["command:run", "command:gone", "command:server"],
      },
    });
    expect(errors).toEqual([
      "a: command:gone is in none of the trees",
      "a: command:server is marked as shared by all, so it takes no wire",
      expect.stringContaining("cli/run: 6 capabilities name it"),
    ]);
  });
});

describe("the data folder in the code", () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  it("has what a source joins to the root, by name or by constant", () => {
    const file = path.join(repo, "library/x/src/a.ts");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      `const NEW_DIR = "new-folder";
export const a = (root: string) => path.join(root, "note.json");
export const b = (deps: { root: string }) => path.join(deps.root, NEW_DIR, "x");
export const c = (elsewhere: string) => path.join(elsewhere, "not-this");`,
    );
    const paths = readDataPaths(repo);
    expect(paths.get("note.json")).toMatchObject([{ path: "library/x/src/a.ts", line: 2 }]);
    expect(paths.has("new-folder")).toBe(true);
    expect(paths.has("not-this")).toBe(false);
  });

  it("names a folder of folders by the id it is filled with", () => {
    const paths = [...readDataPaths(repo).keys()];
    expect(paths).toContain("projects/<project>/agents/<agent>");
    expect(paths).not.toContain("projects/<project>/agents");
  });
});
