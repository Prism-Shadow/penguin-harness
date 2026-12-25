/** What the table of the features makes of their footprints. */
import { describe, expect, it } from "vitest";
import { commandGroups, inContext, missingFor, pathOf, short } from "../src/lib/map/footprint";
import { arrange, Wiring } from "../src/lib/map/wiring";
import type { Footprint, MapDocument, Tree } from "../../docs/map/src/types";

const both = (text: string) => ({ zh: text, en: text });
const page: MapDocument = { title: both("Chat"), href: both("/docs/chat/"), size: 1 };
const print = (documents: Partial<Footprint["documents"]>): Footprint => ({
  lines: 0,
  code: [],
  commands: [],
  skills: [],
  data: [],
  usage: { person: both("Sidebar"), agent: null },
  documents: { person: [], agent: [], developer: [], ...documents },
});

describe("a number of characters", () => {
  it("is exact below a thousand, then rounded to what one can take in", () => {
    expect([0, 836, 7_480, 20_000, 99_940, 99_960, 154_600].map(short)).toEqual([
      "0",
      "836",
      "7.5K",
      "20K",
      "99.9K",
      "100K",
      "155K",
    ]);
  });
});

describe("what Skills put into the context", () => {
  it("leaves out the files beside them, which are read one by one", () => {
    const skill = { id: "a", name: "a", always: 200, used: 9_000, further: 14_000 };
    expect(inContext([skill, { ...skill, id: "b", always: 300 }])).toBe(18_500);
  });
});

describe("the documents that are missing", () => {
  it("counts the features without one, for each reader", () => {
    const prints = [print({ person: [page, page] }), print({ person: [page], agent: [page] })];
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
