/**
 * Whose colours count (scripts/lib/kit-use.mjs).
 *
 * Given one screen with a colour, a drawing and a card box of its own,
 * When it stands in a folder of apps that Agents wrote,
 * Then the colour and the drawing are the app's own look, and the box still counts, for that folder;
 * And anywhere else on the kit's site all three count.
 */
import assert from "node:assert/strict";
import test from "node:test";

import { areaOf, countHands, isOwnLook, readSome, surfaceOf } from "../lib/kit-use.mjs";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const SCREEN = `export const Shop = () => (
  <div className="rounded-xl border p-4">
    <p className="bg-[#ffcf3f]">3</p>
    <svg viewBox="0 0 9 9"><path d="M0 0L9 9L0 9Z" /></svg>
  </div>
)
`;
const APPS = [
  "packages/kit-site/src/home/apps",
  "plugins/agent-development/skills/penguin-plugin/examples",
];

function kindsOf(t, path) {
  const root = mkdtempSync(join(tmpdir(), "kit-use-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, dirname(path)), { recursive: true });
  writeFileSync(join(root, path), SCREEN);
  execFileSync("git", ["init", "-q"], { cwd: root });
  return countHands(readSome(root, [path]).groups)
    .flatMap((group) => group.hands)
    .map((hand) => hand.kind)
    .sort();
}

test("an app an Agent wrote has colours and drawings of its own, and no card box", (t) => {
  for (const folder of APPS) {
    assert.deepEqual(kindsOf(t, `${folder}/shop/app.tsx`), ["box"]);
    assert.equal(areaOf(`${folder}/shop/app.tsx`), folder);
    assert.ok(isOwnLook(`${folder}/shop/app.tsx`, "fixed-color"));
  }
});

test("the page around the apps is held to the site's rules", (t) => {
  assert.deepEqual(kindsOf(t, "packages/kit-site/src/home/shop.tsx"), ["box", "color", "svg"]);
  assert.ok(!isOwnLook("packages/kit-site/src/home/shop.tsx", "fixed-color"));
});

test("the apps on the kit's site are held to every rule of the site but their own look", () => {
  const app = "packages/kit-site/src/home/apps/shop/app.tsx";
  assert.equal(surfaceOf(app), surfaceOf("packages/kit-site/src/home/shop.tsx"));
  assert.ok(!isOwnLook(app, "raw-z-index"));
});
