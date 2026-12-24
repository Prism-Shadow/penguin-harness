/**
 * One commit pushed to several branches is checked once (scripts/ci-same-hash.mjs).
 *
 * - Given a green run for the commit, older or newer, then the checks are left out; its pictures
 *   count only when it kept a set.
 * - Given a red or a cancelled one, or none, then everything runs.
 * - Given an earlier unfinished one, then its result is waited for: green leaves the checks out,
 *   red or cancelled runs them. A later one is never waited for.
 * - Given no answer, a list without this run, or a run that never ends, then everything runs.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { sameHash } from "../ci-same-hash.mjs";

const ME = 20;
const run = (id, status, conclusion = null) => ({
  id,
  status,
  conclusion,
  head_branch: `branch-${id}`,
  html_url: `https://example.test/${id}`,
});
const mine = run(ME, "in_progress");
const done = (id, conclusion) => run(id, "completed", conclusion);

/** Asks with these answers, one after the other, the last one again; says what came out and how often it waited. */
async function asked(answers, { artifacts = [], ...rest } = {}) {
  let at = 0;
  let waits = 0;
  const result = await sameHash({
    me: ME,
    sha: "abc",
    workflow: "kit-checks.yml",
    log: () => {},
    rest: async () => void (waits += 1),
    ask: async (path) => {
      if (path.includes("/artifacts")) {
        if (artifacts instanceof Error) throw artifacts;
        return { artifacts };
      }
      assert.match(path, /kit-checks\.yml\/runs\?head_sha=abc&/);
      const answer = answers[Math.min(at++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      return { workflow_runs: answer };
    },
    ...rest,
  });
  return { green: result.green, pictures: result.pictures, waits };
}
const ALL_RUNS = { green: false, pictures: false };

test("a green run, older or newer, leaves the checks out", async () => {
  for (const id of [10, 30])
    assert.deepEqual(await asked([[mine, done(id, "success")]]), {
      green: true,
      pictures: false,
      waits: 0,
    });
});

test("the pictures are left out only with a set that is still kept", async () => {
  const green = [[mine, done(10, "success")]];
  const pictures = async (artifacts) => (await asked(green, { artifacts })).pictures;
  assert.equal(await pictures([{ expired: false }]), true);
  assert.equal(await pictures([{ expired: true }]), false);
  assert.equal(await pictures(new Error("HTTP 502")), false);
});

test("a red or cancelled run, or none, leaves nothing out", async () => {
  for (const conclusion of ["failure", "cancelled", "timed_out", "skipped", "action_required"])
    assert.deepEqual(await asked([[done(10, conclusion), mine]]), { ...ALL_RUNS, waits: 0 });
  assert.deepEqual(await asked([[mine]]), { ...ALL_RUNS, waits: 0 });
});

test("an earlier run's result is waited for", async () => {
  const waiting = [
    [mine, run(10, "queued")],
    [mine, run(10, "in_progress")],
  ];
  assert.deepEqual(await asked([...waiting, [mine, done(10, "success")]]), {
    green: true,
    pictures: false,
    waits: 2,
  });
  for (const conclusion of ["failure", "cancelled"])
    assert.deepEqual(await asked([...waiting, [mine, done(10, conclusion)]]), {
      ...ALL_RUNS,
      waits: 2,
    });
});

test("a later unfinished run is not waited for", async () => {
  assert.deepEqual(await asked([[run(30, "queued"), mine]]), { ...ALL_RUNS, waits: 0 });
});

test("without a clear answer everything runs", async () => {
  assert.deepEqual(await asked([new Error("HTTP 502")]), { ...ALL_RUNS, waits: 4 });
  assert.deepEqual(await asked([[done(10, "success")]]), { ...ALL_RUNS, waits: 4 });
  const forever = await asked([[mine, run(10, "in_progress")]], { tries: 7 });
  assert.deepEqual(forever, { ...ALL_RUNS, waits: 7 });
  // One bad answer in between is asked again.
  const once = await asked([new Error("HTTP 502"), [mine, done(10, "success")]]);
  assert.deepEqual(once, { green: true, pictures: false, waits: 1 });
});
