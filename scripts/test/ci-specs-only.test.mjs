/**
 * When a topic branch changes browser specs alone (scripts/ci-specs-only.mjs), and which of them run
 * (packages/web/e2e/owner-sees.mjs).
 *
 * - Given specs and changelog entries, then the specs are named, a renamed one under both names.
 * - Given anything else beside them, no spec at all, or a list that GitHub may have cut, then nothing.
 * - Given the names, then the two machines share exactly those that are there, listed or not; given
 *   none, every spec of the list.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { OWNER_SEES } from "../../packages/web/e2e/owner-sees.mjs";
import { specsOnly } from "../ci-specs-only.mjs";

const spec = (name) => ({ filename: `packages/web/e2e/${name}.spec.mjs` });
const entry = { filename: "changelog/unreleased/2026-12-24-a.zh.md" };

test("specs and changelog entries alone", () => {
  assert.deepEqual(specsOnly([spec("dock"), entry, spec("page-fold")]), ["dock", "page-fold"]);
  const renamed = { ...spec("fold"), previous_filename: spec("page-fold").filename };
  assert.deepEqual(specsOnly([renamed]), ["fold", "page-fold"]);
});

test("anything else and everything runs", () => {
  for (const filename of [
    "packages/web/e2e/auth.mjs",
    "packages/web/e2e/owner-sees.mjs",
    "packages/web/e2e/deep/dock.spec.mjs",
    "packages/ui-gallery/e2e/dock.spec.mjs",
    "packages/web/src/app.tsx",
    "changelog/unreleased/a.mjs",
  ])
    assert.deepEqual(specsOnly([spec("dock"), { filename }]), [], filename);
  const moved = { ...spec("dock"), previous_filename: "packages/web/src/dock.ts" };
  assert.deepEqual(specsOnly([moved]), []);
  assert.deepEqual(specsOnly([entry]), []);
  assert.deepEqual(specsOnly([]), []);
  assert.deepEqual(specsOnly(Array.from({ length: 300 }, (_, i) => spec(`a${i}`))), []);
});

test("the two machines share the named specs", () => {
  const program = fileURLToPath(new URL("../../packages/web/e2e/owner-sees.mjs", import.meta.url));
  const both = (...names) =>
    ["1/2", "2/2"].map((part) =>
      execFileSync(process.execPath, [program, part, ...names], { encoding: "utf8" }).trim(),
    );
  // "dock" is in no list, "gone" is no file.
  const some = both("page-fold", "dock", "gone").join(" ").split(" ").sort();
  assert.deepEqual(some, ["e2e/dock.spec", "e2e/page-fold.spec"]);
  assert.deepEqual(both("dock").sort(), ["", "e2e/dock.spec"]);
  assert.ok(both().join(" ").split(" ").length >= OWNER_SEES.filter((s) => !s.comesWith).length);
});
