/**
 * The data root's relocation record (state/relocation/), and the cross-system path rules it is
 * applied by:
 *
 * - A Linux path under the old data root lands under a Windows data root, in Windows' spelling,
 *   and back again; the user name and the drive may differ.
 * - Windows paths match without regard to letter case and with either separator.
 * - The most specific move wins; a path under no move, or one that only shares a prefix with a
 *   moved folder, stays exactly as written.
 * - In a document, each spelling is rewritten in place: a Windows path in a double-quoted string
 *   keeps its doubled backslashes, one in a single-quoted string its single ones.
 * - Given a data root whose record holds two relocations, a path recorded before both is found
 *   where the second put it, and it reads as relocated; a path recorded after them, or in a data
 *   root with no record, stays as written and does not.
 * - Given a message naming recorded paths, each path in it is moved — in a Markdown link, in
 *   backticks, before a space — and the rest of the text, links included, is left as written.
 * - Given a record that cannot be read, nothing is moved.
 */
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appendRelocation,
  isRelocated,
  movedPathAcross,
  readRelocations,
  relocatedPath,
  relocatedText,
  RELOCATIONS_FILE,
  rewriteTextPathsAcross,
} from "../src/state/data-root.js";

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

describe("a data root's relocation record", () => {
  let root: string;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-relocation-"));
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  const aliceRoot = "C:\\Users\\alice\\AppData\\Roaming\\PenguinHarness\\data";
  const aliceSite = "C:\\Users\\alice\\code\\site";

  /** Moved from alice's Windows computer to /srv/one, then from /srv/one to this data root. */
  async function movedTwice(): Promise<string> {
    const site = path.join(root, "site");
    await appendRelocation(root, {
      at: "2026-12-01T09:00:00.000Z",
      from: "win32",
      to: "posix",
      moves: [
        { from: aliceRoot, to: "/srv/one/data" },
        { from: aliceSite, to: "/srv/one/site" },
      ],
    });
    await appendRelocation(root, {
      at: "2026-12-14T09:00:00.000Z",
      from: "posix",
      to: path.sep === "\\" ? "win32" : "posix",
      moves: [
        { from: "/srv/one/data", to: root },
        { from: "/srv/one/site", to: site },
      ],
    });
    return site;
  }

  it("finds a path recorded before two relocations where the second put it", async () => {
    const site = await movedTwice();
    expect(readRelocations(root).map((r) => r.at)).toEqual([
      "2026-12-01T09:00:00.000Z",
      "2026-12-14T09:00:00.000Z",
    ]);
    expect(relocatedPath(root, `${aliceSite}\\index.html`)).toBe(path.join(site, "index.html"));
    expect(relocatedPath(root, `${aliceRoot}\\projects\\p`)).toBe(path.join(root, "projects", "p"));
    expect(isRelocated(root, aliceSite)).toBe(true);
  });

  it("leaves a path recorded after the relocations, or under no move, as written", async () => {
    const site = await movedTwice();
    expect(relocatedPath(root, site)).toBe(site);
    expect(isRelocated(root, site)).toBe(false);
    expect(relocatedPath(root, "D:\\other")).toBe("D:\\other");
  });

  it("moves nothing in a data root with no record, or with one it cannot read", async () => {
    expect(relocatedPath(root, aliceSite)).toBe(aliceSite);
    expect(isRelocated(root, aliceSite)).toBe(false);
    await fs.writeFile(path.join(root, RELOCATIONS_FILE), "{ not json");
    expect(readRelocations(root)).toEqual([]);
    expect(relocatedPath(root, aliceSite)).toBe(aliceSite);
  });

  it("moves each recorded path a message names and leaves the rest of the text as written", async () => {
    const site = await movedTwice();
    const text = [
      `Saved [the page](${aliceSite}\\index.html) and \`${aliceSite}\\style.css\`.`,
      `Open ${aliceSite}\\docs\\guide.md then preview at http://localhost:3000/a//b.`,
      "Nothing else: C:\\Users\\alicia\\notes.md stays.",
    ].join("\n");
    expect(relocatedText(root, text)).toBe(
      [
        `Saved [the page](${path.join(site, "index.html")}) and \`${path.join(site, "style.css")}\`.`,
        `Open ${path.join(site, "docs", "guide.md")} then preview at http://localhost:3000/a//b.`,
        "Nothing else: C:\\Users\\alicia\\notes.md stays.",
      ].join("\n"),
    );
  });
});
