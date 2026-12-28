/** What the table of the features makes of their footprints. */
import { describe, expect, it } from "vitest";
import { commandGroups, inContext, missingFor, pathOf, sizesOf } from "../src/lib/map/footprint";
import { arrange, Wiring } from "../src/lib/map/wiring";
import type { FootprintSummary, Tree } from "../../docs/map/src/types";

const both = (text: string) => ({ zh: text, en: text });
const print = (documents: Partial<FootprintSummary["documents"]>): FootprintSummary => ({
  lines: 0,
  code: [],
  commands: [],
  skills: [],
  data: [],
  usage: { person: both("Sidebar"), agent: null },
  documents: { person: 0, agent: 0, developer: 0, ...documents },
});

describe("what Skills put into the context", () => {
  it("leaves out the files beside them, which are read one by one", () => {
    const skill = { id: "a", name: "a", always: 200, used: 9_000, further: 14_000 };
    expect(inContext([skill, { ...skill, id: "b", always: 300 }])).toBe(18_500);
  });
});

describe("what some features are made of", () => {
  it("counts a Skill, a command or a file that two of them share once", () => {
    const skill = { id: "a", name: "a", always: 200, used: 9_000, further: 0 };
    const one = { ...print({}), lines: 10, commands: ["run", "cost"], skills: [skill] };
    const two = { ...print({}), lines: 5, commands: ["cost"], skills: [skill], data: ["file"] };
    expect(sizesOf([one, two])).toEqual({ code: 15, cli: 2, skills: 9_200, data: 1 });
  });
});

describe("the documents that are missing", () => {
  it("counts the features without one, for each reader", () => {
    const prints = [print({ person: 2 }), print({ person: 1, agent: 1 })];
    expect(missingFor(prints)).toEqual({ person: 0, agent: 1, developer: 2 });
  });
});

describe("the commands of a feature", () => {
  const lines = (...commands: string[]) =>
    commandGroups(commands).map(({ name, rest }) => [name, ...rest]);

  it("stand on one line when they begin with the same words", () => {
    expect(lines("config model add", "config model ls", "run")).toEqual([
      ["config model", "add", "ls"],
      ["run"],
    ]);
  });

  it("keep their own word when others go on from them", () => {
    expect(lines("storage", "storage clean")).toEqual([["storage", "clean"]]);
    expect(lines("agent plugin add", "agent ls")).toEqual([["agent", "plugin add", "ls"]]);
  });

  it("are split by the next word when they are many, and none is lost", () => {
    const channel = ["create", "join", "leave", "ls", "send"].map((word) => `org channel ${word}`);
    const ticket = ["create", "ls", "move"].map((word) => `org ticket ${word}`);
    expect(lines("org create", ...channel, "org hire", ...ticket)).toEqual([
      ["org", "create", "hire"],
      ["org channel", "create", "join", "leave", "ls", "send"],
      ["org ticket", "create", "ls", "move"],
    ]);
  });
});

describe("a file of the data folder", () => {
  it("is named with the folders it lies in", () => {
    const file = { id: "file", name: "AGENTS.md" };
    const folder = { id: "folder", name: "agents/<agent>/", children: [file] };
    const tree: Tree = { id: "data", root: "", entries: [folder], count: 2, unserved: [] };
    const wiring = new Wiring(arrange([tree], [], []), []);
    expect(pathOf("file", wiring)).toBe("agents/<agent>/AGENTS.md");
  });
});
