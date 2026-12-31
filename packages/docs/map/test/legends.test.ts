import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { measureDataFolder } from "../src/extract/data-folder";
import { isSource, linesOf } from "../src/extract/lines";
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
    bytes: { "server.lock": 100, "agents/<agent>": 200, "agents/<agent>/traces": 300 },
  },
  source: new Map([
    ["build.mjs", 4],
    ["scripts/a.mjs", 6],
    ["library/index.ts", 1],
    ["library/session/src/a.ts", 100],
    ["library/session/src/files/c.ts", 20],
    ["library/lost/d.ts", 9],
  ]),
  help: { run: 50, agent: 10, "agent ls": 5, "agent file": 7 },
  skills: new Map([
    ["skills/draw", skill(40)],
    ["skills/a", skill(20)],
    ["skills/b", skill(30)],
  ]),
  prompt: [
    { id: "prompt/template", title: { zh: "基础", en: "Base" }, size: 60 },
    {
      id: "prompt/files",
      title: { zh: "文件", en: "Files" },
      size: 9,
      capability: "files",
      children: [{ id: "prompt/files/a", name: "a", size: 5 }],
    },
  ],
};

const { legends, reach, omissions } = buildLegends(sources);
const legend = (id: LegendId) => legends.find((item) => item.id === id)!;

describe("the four trees", () => {
  it("measure a new installation's data, empty places too, without what the server keeps for itself", () => {
    expect(legend("data")).toEqual({
      id: "data",
      measured: "2026-12-30",
      total: 500,
      entries: [
        {
          id: "disk/agent",
          name: "agents/<agent>/",
          size: 500,
          children: [
            { id: "disk/traces", name: "traces/", size: 300 },
            { id: "disk/drafts", name: "drafts/", size: 0 },
          ],
        },
      ],
    });
  });

  it("count every line of code once, in its folder or in the root", () => {
    expect(legend("files")).toEqual({
      id: "files",
      total: 140,
      entries: [
        {
          id: "libraries",
          name: "library/",
          size: 130,
          children: [
            { id: "libraries/session", name: "session/", size: 120 },
            { id: "files/library/lost", name: "lost/", size: 9 },
          ],
        },
        { id: "libraries/scripts", name: "scripts/", size: 6 },
        { id: "files/root", name: "./", size: 4 },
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
        id: "prompt",
        name: "system_prompt",
        title: { zh: "默认系统提示词", en: "Default system prompt" },
        size: 69,
        children: [
          { id: "prompt/template", name: "Base", title: { zh: "基础", en: "Base" }, size: 60 },
          {
            id: "prompt/files",
            name: "Files",
            title: { zh: "文件", en: "Files" },
            size: 9,
            children: [{ id: "prompt/files/a", name: "a", size: 5 }],
          },
        ],
      },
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
      files: { size: 100, entries: ["libraries/session"] },
      data: { size: 300, entries: ["disk/traces"] },
      cli: { size: 15, entries: ["cli/agent", "cli/agent/ls"] },
      skills: { size: 30, entries: ["skills/b"] },
    });
    expect(reach.files).toMatchObject({
      files: { size: 20, entries: ["libraries/session"] },
      cli: { size: 7, entries: ["cli/agent/file"] },
      skills: { size: 9, entries: ["prompt/files", "prompt/files/a"] },
    });
  });
});

describe("what is measured", () => {
  let root: string;
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
  });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  };

  it("is, in a data folder, each file for the place that says the most of its path, a link for none", () => {
    write("agents/a/traces/1.jsonl", "12345");
    write("agents/b/traces/x/2.jsonl", "12");
    write("agents/a/new", "1");
    fs.symlinkSync("agents", path.join(root, "old"));
    expect(measureDataFolder(root, ["agents/<agent>", "agents/<agent>/traces", "<any>"])).toEqual({
      "agents/<agent>": 1,
      "agents/<agent>/traces": 7,
    });
  });

  it("is, in the repository, what people write there and run, without empty lines and links", () => {
    write("a.ts", "one();\n\n  \ntwo();\n");
    fs.symlinkSync("a.ts", path.join(root, "b.ts"));
    expect([...linesOf(root, ["a.ts", "b.ts"])]).toEqual([["a.ts", 2]]);
    const code = ["src/client.py", "site/index.astro", "a.mjs"];
    const other = ["README.md", "types.d.ts", "a.test.ts", "tests/run.py", "app/dist/index.js"];
    expect([...code, ...other].filter(isSource)).toEqual(code);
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
