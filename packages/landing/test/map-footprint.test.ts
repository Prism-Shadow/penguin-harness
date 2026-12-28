/** What the table of the components makes of their footprints. */
import { describe, expect, it } from "vitest";
import { commandGroups, pathOf } from "../src/lib/map/footprint";
import { arrange, Wiring } from "../src/lib/map/wiring";
import type { Tree } from "../../docs/map/src/types";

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
