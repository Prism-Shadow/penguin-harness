import { describe, expect, it } from "vitest";
import { repositoryWires } from "../src/extract/repositories";
import { buildLegends } from "../src/legends";
import type { LegendSources } from "../src/legends";
import type { Footprint, LegendId, MapNode, NodeKind, Tree } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });
const place = (id: string, kind: NodeKind, rest: Partial<MapNode> = {}): MapNode => ({
  id,
  kind,
  parent: null,
  title: text(id.split("/").at(-1)!),
  line: text(id),
  status: "shipped",
  weight: 1,
  ...rest,
});
const skill = (used: number) => ({ id: "", name: "", always: 1, used, further: 0 });
const footprint = (code: Footprint["code"], skills: number[] = []) =>
  ({
    lines: code.reduce((all, { lines }) => all + lines, 0),
    code,
    skills: skills.map((used) => ({ used })),
  }) as Footprint;

/** `chat` owns a library but for one folder of it, which is `files`'s; `lone` has nothing. */
const sources: LegendSources = {
  nodes: [
    place("chat", "capability"),
    place("files", "capability"),
    place("lone", "capability"),
    place("repositories/penguin-harness", "repository"),
    place("repositories/apps", "repository"),
    place("repositories/empty", "repository"),
    place("libraries/session", "library", { source: "library:session" }),
    place("libraries/scripts", "part", { source: "folder:scripts" }),
    place("skills/draw", "skill", { parent: "plugins/kit" }),
    place("skills/a", "skill", { parent: "plugins/two" }),
    place("skills/b", "skill", { parent: "plugins/two" }),
  ],
  trees: [
    { id: "repo", entries: [{ id: "libraries", name: "library/" }] },
    {
      id: "cli",
      entries: [
        { id: "cli/run", name: "run" },
        {
          id: "cli/agent",
          name: "agent",
          children: [
            { id: "cli/agent/ls", name: "ls" },
            { id: "cli/agent/file", name: "file" },
          ],
        },
      ],
    },
    {
      id: "skills",
      entries: [
        { id: "plugins/kit", name: "kit/" },
        {
          id: "plugins/two",
          name: "two/",
          children: [
            { id: "skills/a", name: "a" },
            { id: "skills/b", name: "b" },
          ],
        },
        { id: "plugins/none", name: "none/" },
      ],
    },
  ] as Tree[],
  wires: [
    { feature: "chat", entry: "cli/agent" },
    { feature: "files", entry: "cli/agent/file" },
    { feature: "chat", entry: "skills/b" },
  ],
  footprints: {
    chat: footprint([{ path: "library/session", lines: 100 }], [30]),
    files: footprint([{ path: "library/session/src/files", lines: 20 }]),
    lone: footprint([]),
  },
  lines: 500,
  snapshot: {
    measured: "2026-12-30",
    repositories: { apps: { commit: "a", lines: 900 }, empty: { commit: "b", lines: 0 } },
  },
  tracked: [
    "README.md",
    "scripts/a.mjs",
    "library/README.md",
    "library/session/src/a.ts",
    "library/session/src/b.png",
    "library/session/src/files/c.ts",
    "library/lost/d.ts",
  ],
  help: { run: 50, agent: 10, "agent ls": 5, "agent file": 7 },
  skills: new Map([
    ["skills/draw", skill(40)],
    ["skills/a", skill(20)],
    ["skills/b", skill(30)],
  ]),
  repositories: new Map([["chat", ["apps"]]]),
};

const { legends, reach, omissions } = buildLegends(sources);
const legend = (id: LegendId) => legends.find((item) => item.id === id)!;

describe("the four trees", () => {
  it("show repositories by their lines, this one as built, and none without any", () => {
    expect(legend("repositories")).toEqual({
      id: "repositories",
      measured: "2026-12-30",
      total: 1_400,
      entries: [
        { id: "repositories/apps", name: "apps", size: 900 },
        { id: "repositories/penguin-harness", name: "penguin-harness", size: 500 },
      ],
    });
  });

  it("count every tracked file once, in its folder or in the root", () => {
    expect(legend("files")).toEqual({
      id: "files",
      total: sources.tracked.length,
      entries: [
        {
          id: "libraries",
          name: "library/",
          size: 5,
          children: [
            { id: "libraries/session", name: "session/", size: 3 },
            { id: "files/library/lost", name: "lost/", size: 1 },
          ],
        },
        { id: "files/root", name: "./", size: 1 },
        { id: "libraries/scripts", name: "scripts/", size: 1 },
      ],
    });
  });

  it("count a command's own help and that of its subcommands", () => {
    expect(legend("cli")).toMatchObject({
      total: 72,
      entries: [
        { name: "run", size: 50 },
        { name: "agent", size: 22, children: [{ name: "file" }, { name: "ls" }] },
      ],
    });
  });

  it("put a plugin and its only Skill on one line, and leave out a plugin without", () => {
    expect(legend("skills").entries).toEqual([
      {
        id: "plugins/two",
        name: "two",
        size: 50,
        children: [
          { id: "skills/b", name: "b", size: 30 },
          { id: "skills/a", name: "a", size: 20 },
        ],
      },
      { id: "plugins/kit", name: "kit", size: 40 },
    ]);
  });

  it("report a command without a length, a length without a command, and an uncounted repository", () => {
    expect(omissions).toEqual([]);
    const { agent: _agent, ...help } = sources.help;
    const stale = buildLegends({
      ...sources,
      help: { ...help, gone: 3 },
      snapshot: { ...sources.snapshot, repositories: { empty: { commit: "b", lines: 0 } } },
    });
    expect(stale.omissions).toEqual([
      expect.stringMatching(/^repositories\/apps is not counted yet/),
      expect.stringMatching(/^`penguin agent` is not in .*cli-help\.json/),
      expect.stringMatching(/^`penguin gone` is only in .*cli-help\.json/),
    ]);
  });
});

describe("what a component lights", () => {
  it("is what is its own, without the folders around it", () => {
    expect(reach.chat).toEqual({
      repositories: { size: 100, entries: ["repositories/apps", "repositories/penguin-harness"] },
      files: { size: 2, entries: ["libraries/session"] },
      cli: { size: 15, entries: ["cli/agent", "cli/agent/ls"] },
      skills: { size: 30, entries: ["skills/b"] },
    });
    expect(reach.files).toMatchObject({
      files: { size: 1, entries: ["libraries/session"] },
      cli: { size: 7, entries: ["cli/agent/file"] },
    });
  });

  it("is always this repository, even when nothing is its own", () => {
    expect(reach.lone).toEqual({
      repositories: { size: 0, entries: ["repositories/penguin-harness"] },
      files: { size: 0, entries: [] },
      cli: { size: 0, entries: [] },
      skills: { size: 0, entries: [] },
    });
  });
});

describe("a wire to another repository", () => {
  it("is kept apart from those to the trees, and refused when it leads nowhere", () => {
    const errors: string[] = [];
    const split = repositoryWires(
      sources.nodes,
      new Map([
        ["chat", ["plugin:kit", "repository:apps", "repository:gone"]],
        ["libraries/session", ["repository:apps"]],
      ]),
      errors,
    );
    expect(split.elsewhere.get("chat")).toEqual(["apps", "gone"]);
    expect(split.written.get("chat")).toEqual(["plugin:kit"]);
    expect(errors).toEqual([
      "chat: there is no repository gone on the map",
      "libraries/session: only a capability has a wire to a repository",
    ]);
  });
});
