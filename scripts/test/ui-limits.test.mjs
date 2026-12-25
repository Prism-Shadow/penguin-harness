/**
 * A number of the UI limits is raised only where somebody can see it.
 *
 * - Given a branch, when a number rises or an entry is new, then it is named with its commit until a
 *   commit message says why; a change that is not committed is named too.
 * - Given the reason in a later commit, an empty one as well, then it covers what was raised before
 *   it, and nothing raised after it.
 * - Given the line lowered a number or raised one with a reason, when a branch takes the line in,
 *   then nothing is said of the branch.
 * - Given a merge that sets a number higher than both of its sides, then it is named.
 * - Given a raised number that was lowered again, then nothing is said.
 * - Given a checkout without the history, then the answer is "unknown", not "nothing".
 * - Given a list, then a new line of it is a raised number.
 * - Given a branch older than this check that takes it in, then its earlier work counts too.
 * - Given several lines a branch may have begun from, then the nearest one counts.
 * - Given limits higher than what was counted, or for what is gone, then each is named; one that is
 *   met or passed is not.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, beforeEach, test } from "node:test";
import { loose, raised, whereItBegan } from "../lib/ui-limits.mjs";

const TMP = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ui-limits-")));
after(() => fs.rmSync(TMP, { recursive: true }));

let root;
const git = (...args) =>
  execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const write = (limits) =>
  fs.writeFileSync(path.join(root, "limits.json"), JSON.stringify(limits, null, 2));
const commit = (message, limits) => {
  if (limits) write(limits);
  git("add", "-A");
  git("commit", "-q", "--allow-empty", "-m", message);
  return git("rev-parse", "HEAD").trim();
};
const found = () => raised(root, "limits.json", { mains: ["main"], rule: "check" });

let n = 0;
beforeEach(() => {
  root = path.join(TMP, String(n++));
  fs.mkdirSync(root);
  git("init", "-q", "-b", "main");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.com");
  git("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(root, "check"), "");
  commit("start", { app: { box: 2, size: 5 } });
  git("switch", "-q", "-c", "work");
});

test("a raised number and a new entry are named with their commit", () => {
  const by = commit("more", { app: { box: 3, size: 4 }, kit: { svg: 1 } });
  assert.deepEqual(found(), [
    { name: "app box", from: 2, to: 3, commit: by },
    { name: "kit svg", from: 0, to: 1, commit: by },
  ]);
});

test("a raised number that is not committed is named", () => {
  write({ app: { box: 3, size: 5 } });
  assert.deepEqual(found(), [{ name: "app box", from: 2, to: 3 }]);
});

test("a commit says why, itself or later, and not for what comes after", () => {
  const first = commit("more", { app: { box: 3, size: 5 } });
  commit("agreed\n\nLimits: a figure\nof the data\n\nCo-Authored-By: Test <test@example.com>");
  assert.deepEqual(found(), [
    { name: "app box", from: 2, to: 3, commit: first, reason: "a figure of the data" },
  ]);
  const second = commit("still more", { app: { box: 4, size: 5 } });
  assert.deepEqual(found(), [{ name: "app box", from: 3, to: 4, commit: second }]);
});

test("what the line lowered or agreed to is nothing the branch did", () => {
  commit("own work", { app: { box: 2, size: 5 }, note: { box: 0 } });
  git("switch", "-q", "main");
  commit("Limits: fine", { app: { box: 9, size: 1 } });
  git("switch", "-q", "work");
  git("merge", "-q", "-X", "theirs", "main");
  assert.deepEqual(found(), []);
});

test("a merge that sets a number higher than both sides is named", () => {
  commit("own work", { app: { box: 1, size: 5 } });
  git("switch", "-q", "main");
  commit("line", { app: { box: 0, size: 5 } });
  git("switch", "-q", "work");
  git("merge", "-q", "--no-commit", "-X", "ours", "main");
  const by = commit("merge", { app: { box: 4, size: 5 } });
  assert.deepEqual(found(), [{ name: "app box", from: 1, to: 4, commit: by }]);
});

test("a number that is lowered again is over", () => {
  commit("more", { app: { box: 3, size: 5 } });
  commit("less", { app: { box: 2, size: 5 } });
  assert.deepEqual(found(), []);
});

test("a new line in a list is named, and one that moved within it is not", () => {
  commit("Limits: the start", { allowed: { "a.tsx box": ["<b>", "<i>"] } });
  const by = commit("one more", { allowed: { "a.tsx box": ["<i>", "<b>", "<b>"] } });
  assert.deepEqual(
    found().filter(({ reason }) => reason === undefined),
    [{ name: "allowed a.tsx box <b>", from: 1, to: 2, commit: by }],
  );
});

test("where main has no such check yet, it begins with the commit that brought it", () => {
  git("rm", "-q", "check");
  git("commit", "-q", "-m", "none");
  git("branch", "-f", "main");
  const before = commit("before", { app: { box: 3, size: 5 } });
  git("switch", "-q", "-c", "line", "main");
  commit("on the line", { app: { box: 2, size: 7 } });
  fs.writeFileSync(path.join(root, "check"), "");
  commit("the check");
  assert.deepEqual(found(), []);
  git("switch", "-q", "work");
  git("merge", "-q", "-X", "ours", "line");
  const [rise, ...more] = found();
  assert.deepEqual(rise, { name: "app box", from: 2, to: 3, commit: before });
  assert.deepEqual(more, []);
});

test("without the history the answer is unknown", () => {
  assert.equal(raised(root, "limits.json", { mains: ["origin/main"] }), undefined);
  assert.equal(whereItBegan(root, ["origin/main"]), undefined);
});

test("the nearest line is the one a branch began from", () => {
  const line = commit("on the line");
  git("branch", "line");
  commit("own work");
  assert.deepEqual(whereItBegan(root, ["main", "line", "gone"]), {
    line: "line",
    commit: line,
    ahead: 1,
  });
});

test("a limit with room is named, by folder and kind or by name", () => {
  const limits = { app: { box: 3, size: 5, svg: 1 }, gone: { role: 2 } };
  assert.deepEqual(loose(limits, { app: { box: 3, size: 4, svg: 2 }, kit: { box: 1 } }), [
    { name: "app size", limit: 5, n: 4 },
    { name: "gone role", limit: 2, n: 0 },
  ]);
  assert.deepEqual(loose({ toastError: 7, layer: 3 }, { toastError: 7 }), [
    { name: "layer", limit: 3, n: 0 },
  ]);
});
