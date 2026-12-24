/** Features and the tree entries made for them: order, folds, lines, and what a choice marks. */
import { describe, expect, it } from "vitest";
import type { Tree, TreeEntry, Wire } from "../../docs/map/src/types";
import { arrange, litBy, openAtFirst, Wiring } from "../src/lib/map/wiring";

const entry = (name: string, rest: Partial<TreeEntry> = {}): TreeEntry => ({
  id: name,
  name,
  ...rest,
});
const tree = (id: Tree["id"], entries: TreeEntry[], unserved: string[] = []): Tree => ({
  id,
  root: id,
  entries,
  count: entries.length,
  unserved,
});
const names = (entries: readonly { name: string }[]) => entries.map(({ name }) => name);

const FEATURES = ["chat", "agent", "cost"];
const WIRES: Wire[] = [
  { feature: "cost", entry: "usage" },
  { feature: "chat", entry: "run" },
  { feature: "agent", entry: "vault" },
  { feature: "agent", entry: "agent" },
];
const cli = tree(
  "cli",
  [
    entry("login", { base: true }),
    entry("extra"),
    entry("usage"),
    entry("config", { children: [entry("models"), entry("vault")] }),
    entry("agent"),
    entry("run"),
  ],
  ["extra"],
);
const wiring = new Wiring(arrange([cli], WIRES, FEATURES), WIRES);
const CLOSED = new Set<string>();
const OPEN = new Set(["config"]);

describe("the order of a tree", () => {
  it("follows the features, then what serves none, then what serves all", () => {
    expect(names(wiring.branches[0]!.entries)).toEqual([
      "run",
      "config",
      "agent",
      "usage",
      "extra",
      "login",
    ]);
  });

  it("gathers in one last line only those files of the data folder that serve no feature", () => {
    const files = ["db", "uploads/", "lock", "cache/"].map((name) => entry(name));
    const folder = entry("projects/", { children: [entry("one")] });
    const wires = [{ feature: "chat", entry: "uploads/" }];
    const [data] = arrange([tree("data", [...files, folder])], wires, FEATURES);
    expect(names(data!.entries)).toEqual(["uploads/", "projects/", "…"]);
    expect(names(data!.entries.at(-1)!.children!)).toEqual(["db", "lock", "cache/"]);
  });
});

describe("the entries that stand open at first", () => {
  it("are the packages with a limit, and the way to an Agent's state", () => {
    const branches = arrange(
      [
        tree("repo", [
          entry("packages/", { limit: 3, children: [entry("core/")] }),
          entry(".agents/", { children: [entry("skills/")] }),
        ]),
        tree("data", [
          entry("machines/", { children: [entry("one")] }),
          entry("projects/", {
            children: [entry("agent_state/", { children: [entry("AGENTS.md")] })],
          }),
        ]),
        cli,
      ],
      [],
      FEATURES,
    );
    expect([...openAtFirst(branches)].sort()).toEqual(["agent_state/", "packages/", "projects/"]);
  });
});

describe("the lines", () => {
  it("end at the folded entry while it hides the one they are for", () => {
    const ends = (open: Set<string>) =>
      wiring
        .lines(open)
        .filter(({ feature }) => feature === "agent")
        .map(({ entry: at }) => at)
        .sort();
    expect(ends(CLOSED)).toEqual(["agent", "config"]);
    expect(ends(OPEN)).toEqual(["agent", "vault"]);
  });

  it("are one where a fold hides several entries of the same feature", () => {
    const wires = [
      { feature: "agent", entry: "vault" },
      { feature: "agent", entry: "models" },
    ];
    const both = new Wiring(arrange([cli], wires, FEATURES), wires);
    expect(both.lines(CLOSED)).toEqual([{ feature: "agent", entry: "config" }]);
    expect(both.lines(OPEN)).toHaveLength(2);
  });
});

describe("what a choice marks", () => {
  it("is every entry made for a feature, also behind a fold", () => {
    const lit = litBy({ feature: "agent" }, wiring, CLOSED)!;
    expect([...lit.entries].sort()).toEqual(["agent", "config", "vault"]);
    expect(lit.line({ feature: "agent", entry: "config" })).toBe(true);
    expect(lit.line({ feature: "chat", entry: "run" })).toBe(false);
  });

  it("leaves the folder on the way readable without marking it", () => {
    const lit = litBy({ feature: "agent" }, wiring, OPEN)!;
    expect(lit.entries.has("config")).toBe(false);
    expect(lit.path.has("config")).toBe(true);
  });

  it("is the features of an entry and of what lies in it", () => {
    expect([...litBy({ entry: "config" }, wiring, OPEN)!.features]).toEqual(["agent"]);
    expect([...litBy({ entry: "vault" }, wiring, OPEN)!.features]).toEqual(["agent"]);
    expect([...litBy({ entry: "extra" }, wiring, OPEN)!.features]).toEqual([]);
  });

  it("is what serves no feature when a tree is asked for that", () => {
    const lit = litBy({ unserved: "cli" }, wiring, OPEN)!;
    expect([...lit.entries]).toEqual(["extra"]);
  });

  it("is nothing while nothing is pointed at", () => {
    expect(litBy(null, wiring, OPEN)).toBeNull();
  });
});
