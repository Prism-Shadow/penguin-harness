import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { countSource, isSource } from "../src/extract/repositories";

describe("the lines of another repository", () => {
  let repo: string;
  beforeEach(() => {
    repo = fs.mkdtempSync(path.join(os.tmpdir(), "harness-map-"));
  });
  afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

  it("are those of code people write there, in any of its languages", () => {
    const code = ["src_ts/client.ts", "src_py/client.py", "site/src/pages/index.astro", "a.mjs"];
    const other = [
      "README.md",
      "src/types.d.ts",
      "src/client.test.ts",
      "tests/run.py",
      "src/test_client.py",
      "works/game/dist/index.js",
      "works/game/three.min.js",
      "works/game/assets/index-BxYz12_3.js",
    ];
    expect([...code, ...other].filter(isSource)).toEqual(code);
  });

  it("leave out empty lines, and links to other files", () => {
    fs.writeFileSync(path.join(repo, "a.ts"), "one();\n\n  \ntwo();\n");
    fs.symlinkSync("a.ts", path.join(repo, "b.ts"));
    expect(countSource(repo, ["a.ts", "b.ts"])).toBe(2);
  });
});
