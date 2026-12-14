/**
 * Moving recorded paths between two computers' spellings (state/root-paths/path-flavor.ts), as a
 * restore from a backup does (PRFC-0049):
 *
 * - A Linux path under the old data root lands under a Windows data root, in Windows' spelling,
 *   and back again; the user name and the drive may differ.
 * - Windows paths match without regard to letter case and with either separator.
 * - The most specific move wins; a path under no move, or one that only shares a prefix with a
 *   moved folder, stays exactly as written.
 * - In a document, each spelling is rewritten in place: a Windows path in a double-quoted string
 *   keeps its doubled backslashes, one in a single-quoted string its single ones.
 */
import { describe, expect, it } from "vitest";
import { movedPathAcross, rewriteTextPathsAcross } from "../src/index.js";

const linuxRoot = "/home/alice/.penguin/data";
const windowsRoot = "D:\\Users\\bob\\PenguinData";

describe("a recorded path moved between systems", () => {
  it("takes a Linux path under the old data root to the same place under a Windows one", () => {
    const moves = [{ from: linuxRoot, to: windowsRoot }];
    expect(
      movedPathAcross(`${linuxRoot}/projects/default_project/agents/a1`, moves, "posix", "win32"),
    ).toBe("D:\\Users\\bob\\PenguinData\\projects\\default_project\\agents\\a1");
    expect(movedPathAcross(linuxRoot, moves, "posix", "win32")).toBe(windowsRoot);
  });

  it("takes a Windows path, in any letter case and with either separator, back to Linux", () => {
    const moves = [{ from: windowsRoot, to: "/home/carol/.penguin/data" }];
    for (const recorded of [
      "D:\\Users\\bob\\PenguinData\\projects\\p",
      "d:\\users\\BOB\\penguindata\\projects\\p",
      "D:/Users/bob/PenguinData/projects/p",
    ]) {
      expect(movedPathAcross(recorded, moves, "win32", "posix")).toBe(
        "/home/carol/.penguin/data/projects/p",
      );
    }
  });

  it("uses the most specific move, and leaves a path under none as it was", () => {
    const moves = [
      { from: "/home/alice", to: "C:\\Users\\bob" },
      { from: "/home/alice/code/site", to: "E:\\sites\\main" },
    ];
    expect(movedPathAcross("/home/alice/code/site/src", moves, "posix", "win32")).toBe(
      "E:\\sites\\main\\src",
    );
    expect(movedPathAcross("/home/alice/notes", moves, "posix", "win32")).toBe(
      "C:\\Users\\bob\\notes",
    );
    expect(movedPathAcross("/home/alicia/notes", moves, "posix", "win32")).toBeNull();
    expect(movedPathAcross("/srv/data", moves, "posix", "win32")).toBeNull();
  });
});

describe("a document's recorded paths rewritten between systems", () => {
  it("writes a Linux path as a Windows one that a TOML double-quoted string can hold", () => {
    const text = [
      "# my defaults",
      `workspace = "/home/alice/code/site"`,
      `literal = '/home/alice/code/site/docs'`,
      `other = "/home/alicia/code"`,
      "",
    ].join("\n");
    const out = rewriteTextPathsAcross(
      text,
      [{ from: "/home/alice/code/site", to: "C:\\Users\\bob\\code\\site" }],
      "posix",
      "win32",
    );
    expect(out).toBe(
      [
        "# my defaults",
        `workspace = "C:\\\\Users\\\\bob\\\\code\\\\site"`,
        `literal = 'C:\\Users\\bob\\code\\site\\docs'`,
        `other = "/home/alicia/code"`,
        "",
      ].join("\n"),
    );
  });

  it("reads each way Windows paths are written and writes them as Linux paths", () => {
    const text = [
      `a = "C:\\\\Users\\\\alice\\\\data\\\\projects\\\\p"`,
      `b = 'c:\\users\\alice\\data\\projects\\q'`,
      `c: C:/Users/alice/data/projects/r`,
      "",
    ].join("\n");
    const out = rewriteTextPathsAcross(
      text,
      [{ from: "C:\\Users\\alice\\data", to: "/home/bob/.penguin/data" }],
      "win32",
      "posix",
    );
    expect(out).toBe(
      [
        `a = "/home/bob/.penguin/data/projects/p"`,
        `b = '/home/bob/.penguin/data/projects/q'`,
        `c: /home/bob/.penguin/data/projects/r`,
        "",
      ].join("\n"),
    );
  });
});
