/**
 * A build is taken from an earlier job only when nothing that goes into it differs (scripts/ci-built.mjs).
 *
 * - Given a change to the lockfile, a build script, a Web App source, a test of a library, the server
 *   or a plugin, a Skill's text, any file nobody has named, or the workflow and the action that make
 *   the build, then the name is another one.
 * - Given another selection, or a build with declarations, then it is another one too.
 * - Given a change to a test, a changelog entry, a site or another workflow, then it stays.
 * - Given the artifacts of a pull request's run, of a fork, or expired ones, or an origin that can't
 *   be read, then they are never taken.
 * - Given what a build has left, then it is packed, and node_modules and the commit's files are not.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test, { after } from "node:test";
import { artifactName, built, trusted } from "../ci-built.mjs";

const cwd = mkdtempSync(path.join(tmpdir(), "ci-built-"));
after(() => rmSync(cwd, { recursive: true, force: true }));
const git = (...args) =>
  execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@example.test", ...args], { cwd });
const write = (file, text) => {
  mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
  writeFileSync(path.join(cwd, file), text);
};
const JS = { PENGUIN_BUILD_JS_ONLY: "1" };
const name = (kind = "a...", env = JS) => artifactName(kind, { cwd, env });

const INPUTS = [
  "pnpm-lock.yaml",
  "package.json",
  "scripts/ci-build.mjs",
  "scripts/lib/plugin-packs.mjs",
  "library/session/src/web/page.tsx",
  // The interface tables of the server and the CLI are made of these too.
  "library/session/test/session.test.ts",
  "packages/server/test/routes.test.ts",
  "plugins/plan/src/web/panel.tsx",
  "plugins/goal/skills/goal/SKILL.md",
  "plugins/goal/test/goal.test.ts",
  "packages/core/README.md",
  "packages/docs/content/a.md",
  "packages/web/src/test-ids.ts",
  "a-file-nobody-has-named",
  ".github/workflows/kit-checks.yml",
  ".github/actions/setup/action.yml",
];
const NO_INPUTS = [
  "packages/web/test/page.test.ts",
  "packages/web/e2e/page.spec.mjs",
  "library/session/src/web/test/page.test.tsx",
  "scripts/test/ci-build.test.mjs",
  "changelog/unreleased/a.md",
  "packages/landing/src/a.md",
  "packages/ui-gallery/src/app.tsx",
  ".agents/skills/a/SKILL.md",
  ".github/workflows/throwaway-specs.yml",
];

git("init", "-q");
for (const file of [...INPUTS, ...NO_INPUTS]) write(file, "one");
git("add", ".");
git("commit", "-qm", "one");

/** Whether the name is another one once the commit has this file with other text. */
function renames(file) {
  const before = name();
  write(file, `${file} two`);
  git("commit", "-qam", "two");
  return name() !== before;
}

test("a change to anything a build may read gives another name", () => {
  for (const file of INPUTS) assert.equal(renames(file), true, file);
});

test("a change to what no build reads keeps it", () => {
  for (const file of NO_INPUTS) assert.equal(renames(file), false, file);
});

test("a file that goes, or another selection or kind of build, gives another name", () => {
  const before = name();
  assert.equal(name(), before);
  assert.notEqual(name("a...,./plugins/**"), before);
  assert.notEqual(name("web"), before);
  assert.notEqual(name("a...", {}), before);
  git("rm", "-q", "a-file-nobody-has-named");
  git("commit", "-qm", "three");
  assert.notEqual(name(), before);
});

test("only a build that a push to this repository has made is taken, and the newest", async () => {
  const own = { repository_id: 1, head_repository_id: 1 };
  const of = (id, more) => ({ id, expired: false, workflow_run: { id, ...own }, ...more });
  const run = (event = "push", repository = "me/app", head = "me/app") => ({
    event,
    repository: { full_name: repository },
    head_repository: { full_name: head },
  });
  const taken = async (artifacts, runs = {}) =>
    (await trusted(artifacts, "me/app", async (id) => (id in runs ? runs[id] : run())))?.artifact
      .id;

  assert.equal(await taken([of(8, { expired: true }), of(7), of(6)]), 7);
  assert.equal(await taken([of(7), of(6)], { 7: run("workflow_dispatch") }), 7);
  const fork = { workflow_run: { id: 9, repository_id: 1, head_repository_id: 2 } };
  assert.equal(await taken([of(9, fork)]), undefined);
  for (const other of [
    run("pull_request"),
    run("pull_request_target"),
    run("workflow_run"),
    run("push", "me/app", "them/app"),
    run("push", "them/app", "them/app"),
    {},
    null,
    { event: "push", repository: { full_name: "me/app" }, head_repository: null },
  ]) {
    assert.equal(await taken([of(7)], { 7: other }), undefined);
    assert.equal(await taken([of(7), of(6)], { 7: other }), 6);
  }
  for (const unread of [
    { id: 7 },
    { id: 7, expired: false },
    { id: 7, workflow_run: { id: 7, ...own } },
  ])
    assert.equal(await taken([unread]), undefined);
  assert.equal(await taken([]), undefined);
});

test("what a build has left is packed, and nothing else", () => {
  write(".gitignore", "dist/\nnode_modules/\n");
  git("add", ".gitignore");
  git("commit", "-qm", "four");
  for (const file of [
    "packages/web/dist/a.js",
    "packages/web/dist/runtime/types/node_modules/react/index.d.ts",
    "packages/web/node_modules/b/dist/b.js",
    "packages/web/node_modules/b/dist/types/node_modules/e.d.ts",
    "library/session/dist/c.js",
    "node_modules/d.js",
  ])
    write(file, "built");
  const files = (kind) => built(kind, cwd).split("\0").filter(Boolean).sort();
  const web = [
    "packages/web/dist/a.js",
    "packages/web/dist/runtime/types/node_modules/react/index.d.ts",
  ];
  assert.deepEqual(files("a..."), ["library/session/dist/c.js", ...web]);
  assert.deepEqual(files("web"), web);
});
