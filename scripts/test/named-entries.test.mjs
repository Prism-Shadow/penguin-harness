/**
 * Two builds of the same sources give every file the same name.
 *
 * - Given a list of sources, `namedEntries` names each as tsup would, and refuses one it can't.
 * - No tsup config of the workspace gives several entries as a list: tsup searches for those files
 *   and gets them in any order, by which the shared chunks are named.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { namedEntries } from "../named-entries.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("a source is named by its path under src/", () => {
  assert.deepEqual(namedEntries(["src/index.ts", "src/state/index.ts", "src/a.tsx"]), {
    index: "src/index.ts",
    "state/index": "src/state/index.ts",
    a: "src/a.tsx",
  });
  assert.throws(() => namedEntries(["test/index.ts"]), /test\/index\.ts is no source under src/);
});

test("no package gives tsup several entries as a list", () => {
  const configs = execFileSync("git", ["ls-files", "*tsup.config.ts", "tsup.library.ts"], {
    cwd: ROOT,
    encoding: "utf8",
  });
  const files = configs.trim().split("\n");
  assert.ok(files.length > 40, `only ${files.length} tsup configs found`);
  const listed = files.filter((file) => {
    const text = fs.readFileSync(path.join(ROOT, file), "utf8");
    return [...text.matchAll(/\bentry: (\[[^\]]*\]|\w+[,\s])/g)].some(
      ([, entry]) => !entry.startsWith("[") || (entry.match(/"src\//g) ?? []).length > 1,
    );
  });
  assert.deepEqual(listed, [], "write `entry: namedEntries([…])` (scripts/named-entries.mjs)");
});
