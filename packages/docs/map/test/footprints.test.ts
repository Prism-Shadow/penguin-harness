import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Workspace } from "../src/extract/workspaces";
import { buildFootprints, measureSkills } from "../src/footprints";
import { countTokens } from "../src/tokens";
import type { MapNode, NodeKind, Tree, TreeEntry, WrittenNode } from "../src/types";

const text = (value: string) => ({ zh: value, en: value });
const place = (id: string, kind: NodeKind, rest: Partial<MapNode> = {}): MapNode => ({
  id,
  kind,
  parent: null,
  title: text(id),
  line: text(id),
  status: "shipped",
  weight: 1,
  ...rest,
});

const DEV = ".agents/skills/penguin-harness-dev/reference/components";
const USE = "plugins/agent-development/skills/penguin-orchestration/reference";
const told = { more: text("More."), begin: [text("Open it.")] };

describe("what a capability consists of", () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
    for (const id of ["chat", "files"])
      for (const folder of [DEV, USE]) write(`${folder}/${id}.md`, "# How\n");
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  const write = (file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    fs.writeFileSync(path.join(repo, file), content);
  };
  const nothing = { person: [], agent: [], developer: [] };
  const usage = { person: text("Side panel"), agent: null };
  type Written = Pick<WrittenNode, "owns" | "usage" | "guides" | "documents">;
  const guidesOf = (id: string) => ({ developer: `${DEV}/${id}.md`, agent: `${USE}/${id}.md` });

  /** The footprints of `chat` and `files`, with these files of code, trees and wires. */
  function build(
    written: Record<string, Written>,
    {
      sources = {},
      nodes = [],
      chat: about = told,
      trees = {},
      wires = [],
    }: {
      sources?: Record<string, number>;
      nodes?: MapNode[];
      /** What the place of `chat` tells a person. */
      chat?: Partial<MapNode>;
      trees?: Partial<Record<Tree["id"], TreeEntry[]>>;
      wires?: [feature: string, entry: string][];
    } = {},
  ) {
    for (const file of Object.keys(sources)) write(file, "");
    const errors: string[] = [];
    const places = [
      place("chat", "capability", about),
      place("files", "capability", told),
      ...nodes,
    ];
    const { footprints, lines } = buildFootprints(
      repo,
      new Map(
        ["chat", "files"].map(
          (id) =>
            [id, { usage, guides: guidesOf(id), documents: nothing, ...written[id] }] as const,
        ),
      ),
      places,
      [{ sources: new Map(Object.entries(sources)) } as Workspace],
      {
        trees: Object.entries(trees).map(([id, entries]) => ({ id, entries }) as unknown as Tree),
        wires: wires.map(([feature, entry]) => ({ feature, entry })),
        skills: measureSkills(repo, places, errors),
      },
      errors,
    );
    return { chat: footprints.chat!, files: footprints.files!, lines, errors };
  }

  it("counts a file for the longest path that covers it, and the rest as shared", () => {
    const { chat, files, lines, errors } = build(
      {
        chat: { owns: ["library/session"] },
        files: { owns: ["library/session/src/files", "library/session/src/tree.ts"] },
      },
      {
        sources: {
          "library/session/src/a.ts": 100,
          "library/session/src/files/b.ts": 20,
          "library/session/src/files-of-chat.ts": 3,
          "library/session/src/tree.ts": 50,
          "library/http/src/c.ts": 7,
        },
      },
    );
    expect(chat.lines).toBe(103);
    expect(files.code).toEqual([
      { path: "library/session/src/tree.ts", lines: 50 },
      { path: "library/session/src/files", lines: 20 },
    ]);
    expect(lines).toEqual({ shared: 7, all: 180 });
    expect(errors).toEqual([]);
  });

  it("refuses a path that is gone, has two owners, or holds no source", () => {
    write("library/session/README.md", "");
    const { errors } = build(
      {
        chat: { owns: ["library/session/src", "library/gone"] },
        files: { owns: ["library/session/src", "library/session/README.md"] },
      },
      { sources: { "library/session/src/a.ts": 1 } },
    );
    expect(errors).toEqual([
      "chat: it owns library/gone, which does not exist",
      "files: library/session/src is owned by chat already",
      "files: it owns library/session/README.md, which adds no line of source",
    ]);
  });

  it("takes commands and data from the nearest wire, and none below a shared entry", () => {
    const entry = (id: string, children?: TreeEntry[], rest: Partial<TreeEntry> = {}) => ({
      id,
      name: id,
      ...(children && { children }),
      ...rest,
    });
    const { chat, files } = build(
      {},
      {
        trees: {
          cli: [entry("agent", [entry("ls"), entry("file", [entry("add"), entry("rm")])])],
          data: [
            entry("project", [
              entry("traces"),
              entry("uploads"),
              entry("config", [entry("part")], { base: true }),
            ]),
          ],
        },
        wires: [
          ["chat", "agent"],
          ["files", "file"],
          ["chat", "project"],
          ["chat", "uploads"],
          ["files", "uploads"],
        ],
      },
    );
    expect(chat.commands).toEqual(["agent ls"]);
    expect(files.commands).toEqual(["agent file add", "agent file rm"]);
    expect(chat.data).toEqual(["project", "traces", "uploads"]);
    expect(files.data).toEqual(["uploads"]);
  });

  it("measures a Skill by what the model gets to read, and when", () => {
    write(
      "plugins/kit/skills/draw/SKILL.md",
      '---\nname: draw\ndescription: "Draw it"\n---\n中文 ok\n',
    );
    write("plugins/kit/skills/draw/scripts/run.mjs", "draw();");
    write("plugins/kit/skills/draw/reference/pens.md", "Two pens.");
    const { chat, errors } = build(
      {},
      {
        nodes: [place("skills/draw", "skill", { source: "skill:kit/draw", parent: "plugins/kit" })],
        trees: { skills: [{ id: "plugins/kit", name: "kit/" }] },
        wires: [["chat", "plugins/kit"]],
      },
    );
    expect(chat.skills).toEqual([
      {
        id: "skills/draw",
        name: "draw",
        always: countTokens("- `draw` — Draw it\n"),
        used: countTokens("中文 ok\n"),
        further: countTokens("Two pens."),
      },
    ]);
    expect(errors).toEqual([]);
  });

  it("opens a document, or the one section of it that is about the capability", () => {
    write(
      "packages/docs/content/chat.en.md",
      '---\ntitle: "Chat"\n---\n## Start\n\n```\n## no heading\n```\n\n### Your `files`\n\nDrop them.\n\n## End\n',
    );
    write(
      "packages/docs/content/chat.zh.md",
      "---\ntitle: 对话\n---\n## 开始\n\n### 你的文件\n\n## 结束\n",
    );
    write("library/session/README.md", "# Session\n\n## How it `runs` — here\n\nSo.\n");
    const { files } = build({
      files: {
        documents: {
          person: ["chat", "chat#your-files"],
          agent: [],
          developer: ["library/session/README.md#How it runs — here"],
        },
      },
    });
    const [page, section] = files.documents.person;
    expect(page).toMatchObject({ title: { zh: "对话", en: "Chat" }, href: text("/docs/chat/") });
    expect(section).toEqual({
      title: { zh: "对话：你的文件", en: "Chat: Your files" },
      section: { zh: "你的文件", en: "Your files" },
      href: { zh: "/docs/chat/#你的文件", en: "/docs/chat/#your-files" },
      size: "### Your `files`\n\nDrop them.".length,
    });
    expect(files.documents.developer[0]!.href.en).toMatch(
      /\/blob\/main\/library\/session\/README\.md#how-it-runs--here$/,
    );
  });

  it("opens a Skill of a plugin from another repository where its place links to", () => {
    write(
      "packages/server/node_modules/@penguinharness/kit/skills/draw/SKILL.md",
      "---\nname: draw\n---\nDraw.\n",
    );
    const documents = { ...nothing, agent: ["skill:kit/draw", "skill:kit/gone"] };
    const links = [{ label: text("Source"), href: "https://example.com/draw" }];
    const { chat, errors } = build(
      { chat: { documents } },
      { nodes: [place("extensions/skills/kit/draw", "skill", { links })] },
    );
    expect(chat.documents.agent).toEqual([
      { title: text("draw"), href: text("https://example.com/draw"), size: "Draw.\n".length },
    ]);
    expect(errors).toEqual([expect.stringContaining("skill:kit/gone is not in plugins/")]);
  });

  it("refuses a document or a section that is gone, and a way of use that is missing or long", () => {
    write("packages/docs/content/chat.en.md", "## Start\n");
    write("packages/docs/content/chat.zh.md", "## 开始\n");
    const { errors } = build({
      chat: {
        usage: { person: { zh: "右".repeat(21), en: "Side panel" }, agent: text("") },
        documents: { person: ["chat#gone", "lost"], agent: ["library/x/README.md"], developer: [] },
      },
      files: { usage: undefined, guides: undefined, documents: undefined },
    });
    expect(errors).toEqual([
      "chat: how a person uses it takes 42 columns in zh, not 1 to 40",
      "chat: how an Agent uses it takes 0 columns in zh, not 1 to 40",
      "chat: how an Agent uses it takes 0 columns in en, not 1 to 44",
      'chat: chat has no section "gone"',
      "chat: there is no page lost in both languages",
      "chat: there is no file library/x/README.md",
      "files: `usage` is missing",
      "files: `guides` is missing",
      "files: `documents` is missing",
    ]);
  });

  it("gives each reader one document to begin with, and says how long it is", () => {
    const { chat, errors } = build(
      {},
      { chat: { more: { zh: "你说，它做。", en: "You ask, it does." }, begin: [text("Go.")] } },
    );
    expect(errors).toEqual([]);
    // For a person the place itself: characters without spaces in zh, words in en.
    expect(chat.guides.person).toEqual({
      href: text("/map/chat/"),
      size: {
        zh: "chat你说，它做。Go.".length,
        en: "chat You ask, it does. Go.".split(" ").length,
      },
    });
    expect(chat.guides.developer).toMatchObject({ path: `${DEV}/chat.md`, size: { zh: 5, en: 5 } });
    expect(chat.guides.agent).toMatchObject({ path: `${USE}/chat.md` });
  });

  it("refuses a document that is too long to be read each time, or is not the component's own", () => {
    write(`${DEV}/chat.md`, "x".repeat(6001));
    write(`${USE}/chat.md`, "x".repeat(4001));
    const { errors } = build(
      { files: { guides: { developer: `${DEV}/chat.md`, agent: `${USE}/gone.md` } } },
      { chat: { more: { zh: "长".repeat(400), en: "Short." } } },
    );
    expect(errors).toEqual([
      "chat: `begin` is missing",
      "chat: a person reads 404 characters in zh, the limit is 350",
      `chat: ${USE}/chat.md has 4001 characters, the limit is 4000`,
      `chat: ${DEV}/chat.md has 6001 characters, the limit is 6000`,
      `files: there is no file ${USE}/gone.md`,
      `files: what a coding agent reads about it is ${DEV}/files.md, not ${DEV}/chat.md`,
      `files: ${DEV}/chat.md has 6001 characters, the limit is 6000`,
    ]);
  });
});
