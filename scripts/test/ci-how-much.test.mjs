/**
 * How much of Kit Checks a push gets (scripts/ci-how-much.mjs).
 *
 * - Given a push to the line, then everything runs, whatever the message says.
 * - Given a push to a topic branch whose last commit has `Final: yes` or `Check: yes` on a line of
 *   its own, then everything runs; the words inside a sentence ask for nothing.
 * - Given any other push, then only the first job runs, and it says how to ask for the rest.
 * - Given a run started by hand, then everything runs.
 * - Given the workflow, then every other job waits for this answer, and the first job checks the
 *   rules itself when it is the only one.
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { everything, HOW_TO_ASK } from "../ci-how-much.mjs";

const push = (branch, message) => everything({ event: "push", branch, message });

test("the line is checked in full, with or without a mark", () => {
  for (const branch of ["ui-rewrite", "kit/next"])
    for (const message of ["merge: a", "merge: a\n\nFinal: yes", undefined])
      assert.equal(push(branch, message), true);
});

test("a topic branch is checked in full only for a commit that asks", () => {
  for (const mark of ["Final: yes", "Check: yes", "final: YES", "  Check:yes  "]) {
    assert.equal(
      push("kit/a", `fix: a\n\nWhy.\n\n${mark}\nCo-Authored-By: B <b@example.test>`),
      true,
    );
    assert.equal(push("kit/a", `fix: a\r\n\r\n${mark}\r\n`), true);
  }
  for (const message of [
    "fix: a",
    "",
    undefined,
    "fix: a\n\nFinal: no",
    "ci: a push without `Final: yes` gets the rules",
    "fix: a\n\nIt waits until Check: yes stands in it.",
    "fix: a\n\nFinal: yes, once b is in",
    "fix: a\n\nNot-Final: yes",
  ])
    assert.equal(push("kit/a", message), false, message);
  // A name that only begins like the line's.
  assert.equal(push("kit/next-steps", "fix: a"), false);
});

test("a run started by hand checks everything", () => {
  assert.equal(everything({ event: "workflow_dispatch", branch: "kit/a" }), true);
});

test("the job's answer and what it says", () => {
  const dir = mkdtempSync(join(tmpdir(), "how-much-"));
  try {
    const run = (event, branch, name = "push") => {
      const files = { event: join(dir, "event"), out: join(dir, "out"), summary: join(dir, "sum") };
      writeFileSync(files.event, JSON.stringify(event));
      for (const file of [files.out, files.summary]) writeFileSync(file, "");
      const log = execFileSync(
        process.execPath,
        [fileURLToPath(new URL("../ci-how-much.mjs", import.meta.url))],
        {
          encoding: "utf8",
          env: {
            GITHUB_EVENT_NAME: name,
            GITHUB_REF_NAME: branch,
            GITHUB_EVENT_PATH: files.event,
            GITHUB_OUTPUT: files.out,
            GITHUB_STEP_SUMMARY: files.summary,
          },
        },
      );
      return [readFileSync(files.out, "utf8"), readFileSync(files.summary, "utf8"), log];
    };
    const [out, summary, log] = run({ head_commit: { message: "fix: a" } }, "kit/a");
    assert.equal(out, "everything=false\n");
    assert.equal(summary, `${HOW_TO_ASK}\n`);
    assert.match(log, /^::notice title=[^\n]*Check: yes[^\n]*\n$/);
    for (const [event, branch, name] of [
      [{ head_commit: { message: "fix: a\n\nCheck: yes" } }, "kit/a"],
      [{ head_commit: null }, "kit/next"],
      [{ inputs: null }, "kit/a", "workflow_dispatch"],
    ])
      assert.deepEqual(run(event, branch, name).slice(0, 2), ["everything=true\n", ""]);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("the workflow asks before every job, and the first one checks the rules when it is alone", () => {
  const file = new URL("../../.github/workflows/kit-checks.yml", import.meta.url);
  const [first, ...others] = readFileSync(file, "utf8")
    .split(/^jobs:\n/m)[1]
    .split(/^(?= {2}[\w-]+:\n)/m)
    .filter((part) => /^ {2}[\w-]+:\n/.test(part));
  assert.equal(others.length, 3);
  assert.match(first, /run: node scripts\/ci-how-much\.mjs\n/);
  assert.match(
    first,
    /steps\.much\.outputs\.everything != 'true'\n +uses: \.\/\.github\/actions\/kit-rules/,
  );
  for (const job of others) {
    assert.match(job, /\n {4}needs: first\n/);
    assert.match(job, /needs\.first\.outputs\.everything == 'true'/);
  }
});
