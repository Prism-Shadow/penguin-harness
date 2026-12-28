/** The diagram of the code: where a path belongs, how the libraries stand in rows, what lights up. */
import { describe, expect, it } from "vitest";
import type { MapEdge, Tree, TreeEntry } from "../../docs/map/src/types";
import { readAddress } from "../src/lib/map/address";
import {
  boxAt,
  linesByBox,
  markedIn,
  markIn,
  readArchitecture,
  rowsByLayer,
  usesByBox,
} from "../src/lib/map/architecture";

const entry = (id: string, name: string, size?: number, children?: TreeEntry[]): TreeEntry => ({
  id,
  name,
  ...(size === undefined ? {} : { size }),
  ...(children ? { children } : {}),
});
const tree = (id: Tree["id"], entries: TreeEntry[]): Tree => ({
  id,
  root: id,
  entries,
  count: entries.length,
  unserved: [],
});
const trees = [
  tree("repo", [
    entry("packages", "packages/", undefined, [
      entry("engine/core", "core/", 400),
      entry("engine/web", "web/", 600),
      entry("engine/newcomer", "newcomer/", 5),
    ]),
    entry("libraries", "library/", undefined, [
      entry("libraries/session", "session/", 300),
      entry("libraries/toolchain", "toolchain/", 50),
    ]),
  ]),
  tree("skills", [
    entry("extensions/plugins/goal", "goal/"),
    entry("extensions/plugins/storage", "storage/", 40),
    entry("libraries/folders/agents/dev", "dev/"),
  ]),
];
const architecture = readArchitecture(trees);
const ids = (boxes: readonly { id: string }[]) => boxes.map(({ id }) => id);

describe("the bands", () => {
  it("hold the packages and libraries of the repository, each once", () => {
    expect(ids(architecture.entrances)).toEqual(["engine/web"]);
    expect(ids(architecture.engine)).toEqual(["engine/core"]);
    expect(ids(architecture.libraries)).toEqual(["libraries/session"]);
  });

  it("leave a package they do not know apart, beside what builds the product", () => {
    expect(ids(architecture.aside)).toEqual(["libraries/toolchain", "engine/newcomer"]);
  });

  it("take the plugins from their own tree, and no other Skill", () => {
    expect(ids(architecture.plugins)).toEqual([
      "extensions/plugins/storage",
      "extensions/plugins/goal",
    ]);
  });
});

describe("the box of a path", () => {
  it("is the package, library or plugin it lies in", () => {
    expect(boxAt("library/session/src/web/chat", architecture.folders)).toBe("libraries/session");
    expect(boxAt("packages/core", architecture.folders)).toBe("engine/core");
    expect(boxAt("plugins/goal/skills/x.md", architecture.folders)).toBe("extensions/plugins/goal");
  });

  it("is none for another folder, and for one whose name only begins the same", () => {
    expect(boxAt("scripts/session/run.mjs", architecture.folders)).toBeUndefined();
    expect(boxAt("library/session-extra/index.ts", architecture.folders)).toBeUndefined();
  });

  it("gathers the lines of all its paths", () => {
    const code = [
      { path: "library/session/src/runtime", lines: 30 },
      { path: "packages/web/src/lib/a.ts", lines: 7 },
      { path: "library/session/src/cli", lines: 12 },
    ];
    expect([...linesByBox(code, architecture.folders)]).toEqual([
      ["libraries/session", 42],
      ["engine/web", 7],
    ]);
  });
});

describe("the rows of the libraries", () => {
  const rows = (layers: Record<string, number>, count: number) =>
    rowsByLayer(
      Object.keys(layers).map((id) => ({ id, name: id })),
      (id) => layers[id]!,
      count,
    ).map(ids);

  it("go from the highest layer down and are as equal as whole layers allow", () => {
    expect(rows({ db: 0, http: 1, sys: 0, model: 2, session: 3, platform: 9 }, 3)).toEqual([
      ["platform", "session"],
      ["model", "http"],
      ["db", "sys"],
    ]);
  });

  it("never split a layer, however large it is", () => {
    expect(rows({ a: 0, b: 0, c: 0, d: 0, top: 1 }, 3)).toEqual([["top"], ["a", "b", "c", "d"]]);
  });
});

describe("what a box uses", () => {
  it("is what its code depends on among the boxes drawn, not what it serves or ships", () => {
    const edges: MapEdge[] = [
      { from: "web", to: "core", kind: "uses" },
      { from: "web", to: "elsewhere", kind: "uses" },
      { from: "web", to: "session", kind: "serves" },
    ];
    const uses = usesByBox(edges, new Set(["web", "core", "session"]));
    expect([...uses].map(([from, to]) => [from, ...to])).toEqual([["web", "core"]]);
  });
});

describe("the chosen component in the address", () => {
  const features = new Set(["capabilities/chat", "capabilities/browser"]);

  it("is the one a list marks, too", () => {
    expect(markedIn("?mark=chat", features)).toBe("capabilities/chat");
    expect(markedIn("?tree=code&mark=browser", features)).toBe("capabilities/browser");
  });

  it("is none for what is no component", () => {
    for (const search of ["", "?mark=", "?tree=cli&mark=unserved", "?mark=session/x"])
      expect(markedIn(search, features), search).toBeNull();
  });

  it("shows the picture of the code, lit or not", () => {
    for (const [feature, mark] of [
      ["capabilities/browser", "capabilities/browser"],
      [null, null],
    ] as const) {
      const { pathname, search } = new URL(markIn(feature), "https://example.com");
      expect(readAddress(pathname, search).view).toBe("architecture");
      expect(markedIn(search, features)).toBe(mark);
    }
  });
});
