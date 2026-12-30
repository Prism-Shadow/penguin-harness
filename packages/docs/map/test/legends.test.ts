import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { countDataFiles } from "../src/extract/data-files";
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
    place("repositories/apps", "repository"),
    place("disk/agent", "part", { source: "file:agents/<agent>" }),
    place("disk/traces", "part", { source: "file:agents/<agent>/traces" }),
    place("disk/drafts", "part", { source: "file:agents/<agent>/drafts" }),
    place("disk/lock", "part", { source: "file:server.lock", weight: 3 }),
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
    {
      id: "data",
      entries: [
        { id: "disk/lock", name: "server.lock", base: true },
        {
          id: "disk/agent",
          name: "agents/<agent>/",
          children: [
            { id: "disk/drafts", name: "drafts/" },
            { id: "disk/traces", name: "traces/" },
          ],
        },
      ],
    },
  ] as Tree[],
  wires: [
    { feature: "chat", entry: "cli/agent" },
    { feature: "files", entry: "cli/agent/file" },
    { feature: "chat", entry: "skills/b" },
    { feature: "chat", entry: "disk/traces" },
  ],
  footprints: {
    chat: footprint([{ path: "library/session", lines: 100 }], [30]),
    files: footprint([{ path: "library/session/src/files", lines: 20 }]),
    lone: footprint([]),
  },
  data: {
    measured: "2026-12-30",
    version: "1.0.0",
    files: { "server.lock": 1, "agents/<agent>": 2, "agents/<agent>/traces": 3 },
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
};

const { legends, reach, omissions } = buildLegends(sources);
const legend = (id: LegendId) => legends.find((item) => item.id === id)!;

describe("the four trees", () => {
  it("count a new installation's data, empty places too, without what the server keeps for itself", () => {
    expect(legend("data")).toEqual({
      id: "data",
      measured: "2026-12-30",
      total: 5,
      entries: [
        {
          id: "disk/agent",
          name: "agents/<agent>/",
          size: 5,
          children: [
            { id: "disk/traces", name: "traces/", size: 3 },
            { id: "disk/drafts", name: "drafts/", size: 0 },
          ],
        },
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

  it("report a command without a length, and a length without a command", () => {
    expect(omissions).toEqual([]);
    const { agent: _agent, ...help } = sources.help;
    const stale = buildLegends({
      ...sources,
      help: { ...help, gone: 3 },
    });
    expect(stale.omissions).toEqual([
      expect.stringMatching(/^`penguin agent` is not in .*cli-help\.json/),
      expect.stringMatching(/^`penguin gone` is only in .*cli-help\.json/),
    ]);
  });
});

describe("what a component lights", () => {
  it("is what is its own, without the folders around it", () => {
    expect(reach.chat).toEqual({
      files: { size: 2, entries: ["libraries/session"] },
      data: { size: 3, entries: ["disk/traces"] },
      cli: { size: 15, entries: ["cli/agent", "cli/agent/ls"] },
      skills: { size: 30, entries: ["skills/b"] },
    });
    expect(reach.files).toMatchObject({
      files: { size: 1, entries: ["libraries/session"] },
      cli: { size: 7, entries: ["cli/agent/file"] },
    });
  });
});

describe("the files of a data folder", () => {
  it("count for the place that says the most of their path, a link for none", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
    try {
      for (const file of ["agents/a/traces/1.jsonl", "agents/b/traces/x/2.jsonl", "agents/a/new"]) {
        fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
        fs.writeFileSync(path.join(root, file), "");
      }
      fs.symlinkSync("agents", path.join(root, "old"));
      expect(countDataFiles(root, ["agents/<agent>", "agents/<agent>/traces", "<any>"])).toEqual({
        "agents/<agent>": 1,
        "agents/<agent>/traces": 2,
      });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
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
