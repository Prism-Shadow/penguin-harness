/**
 * One commit pushed to several branches is checked once (scripts/ci-same-hash.mjs).
 *
 * - Given a green run of every job for the commit, older or newer, then the checks are left out; its
 *   pictures count only when it kept a set.
 * - Given a green run that left something out, then it counts for nothing, on whatever branch; a
 *   whole one behind it does.
 * - Given a red or a cancelled one, or none, then everything runs.
 * - Given an earlier unfinished one, then its result is waited for: green leaves the checks out,
 *   red or cancelled runs them. A later one is never waited for, nor one that will leave something
 *   out.
 * - Given the workflow, then its jobs and the steps that say what is left out have the names that
 *   are asked for.
 * - Given no answer, a list without this run, or a run that never ends, then everything runs.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { JOBS, LEFT_OUT, sameHash } from "../ci-same-hash.mjs";

const ME = 20;
const run = (id, status, conclusion = null, { branch = "kit/next", message = "", jobs } = {}) => ({
  id,
  status,
  conclusion,
  event: "push",
  head_branch: branch,
  head_commit: { message },
  jobs: jobs ?? JOBS.map((name) => job(name)),
  html_url: `https://example.test/${id}`,
});
const job = (name, conclusion = "success", steps = []) => ({ name, conclusion, steps });
const without = (...names) => JOBS.filter((name) => !names.includes(name)).map((name) => job(name));
const mine = run(ME, "in_progress");
const done = (id, conclusion, more) => run(id, "completed", conclusion, more);

/** Asks with these answers, one after the other, the last one again; says what came out and how often it waited. */
async function asked(answers, { artifacts = [], ...rest } = {}) {
  let at = 0;
  let waits = 0;
  let last;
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
      const [, one] = /^actions\/runs\/(\d+)\/jobs/.exec(path) ?? [];
      if (one) return { jobs: last.find(({ id }) => id === Number(one)).jobs };
      assert.match(path, /kit-checks\.yml\/runs\?head_sha=abc&/);
      const answer = answers[Math.min(at++, answers.length - 1)];
      if (answer instanceof Error) throw answer;
      last = answer;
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

const SEES = [1, 2, 3].map((machine) => `What the owner sees ${machine}`);
const said = (what) => [{ name: `${LEFT_OUT} ${what}`, conclusion: "success" }];

test("a green run that left out What the owner sees does not leave it out on the line", async () => {
  // As GitHub shows a job that was skipped as a whole, and as a run that lacks it.
  const skipped = [
    ...without(...SEES),
    job("What the owner sees ${{ matrix.machine }}", "skipped"),
  ];
  const one = [...without(SEES[1])];
  const marked = JOBS.map((name) =>
    job(name, "success", name === "Types and app" ? said(SEES[0]) : []),
  );
  for (const jobs of [skipped, without(...SEES), one, without("Gallery and pictures"), marked])
    assert.deepEqual(await asked([[mine, done(10, "success", { branch: "kit/topic", jobs })]]), {
      ...ALL_RUNS,
      waits: 0,
    });
});

test("a job that ran nothing, or a run that was itself left out, counts for nothing", async () => {
  const emptied = JOBS.map((name) =>
    job(name, "success", name === "Web 1" ? said("this suite") : []),
  );
  assert.deepEqual(await asked([[mine, done(10, "success", { jobs: emptied })]]), {
    ...ALL_RUNS,
    waits: 0,
  });
  // The specs of one branch in the place of all, though every other job ran in full.
  const few = JOBS.map((name) =>
    job(name, "success", SEES.includes(name) ? said("the other specs") : []),
  );
  assert.deepEqual(await asked([[mine, done(10, "success", { jobs: few })]]), {
    ...ALL_RUNS,
    waits: 0,
  });
  const second = done(11, "success", {
    jobs: [job("What to check"), job("Gallery and pictures")],
  });
  assert.deepEqual(await asked([[mine, second]]), { ...ALL_RUNS, waits: 0 });
  // The one that did the work is behind it.
  assert.equal((await asked([[mine, second, done(10, "success")]])).green, true);
  // A step that says what would be left out, but did not have to.
  const not = [{ name: `${LEFT_OUT} this suite`, conclusion: "skipped" }];
  const all = JOBS.map((name) => job(name, "success", not));
  assert.equal((await asked([[mine, done(10, "success", { jobs: all })]])).green, true);
});

test("a topic's run is waited for only when its commit asks for everything", async () => {
  const topic = (message) => run(10, "in_progress", null, { branch: "kit/topic", message });
  assert.deepEqual(await asked([[mine, topic("fix: a")]]), { ...ALL_RUNS, waits: 0 });
  for (const mark of ["Final: yes", "Check: yes"]) {
    const message = `fix: a\n\n${mark}\nCo-Authored-By: B`;
    const green = done(10, "success", { branch: "kit/topic", message });
    assert.deepEqual(
      await asked([
        [mine, topic(message)],
        [mine, green],
      ]),
      { green: true, pictures: false, waits: 1 },
    );
  }
});

test("the workflow has the jobs and the steps that are asked for", () => {
  const file = new URL("../../.github/workflows/kit-checks.yml", import.meta.url);
  const text = readFileSync(file, "utf8");
  const suites = [...text.matchAll(/^ +- suite: (.+)$/gm)].map(([, name]) => name);
  assert.match(text, /name: What the owner sees \$\{\{ matrix\.machine \}\}\n/);
  assert.match(text, /\n {8}machine: \[1, 2, 3\]\n/);
  assert.ok(text.includes("owner-sees.mjs ${{ matrix.machine }}/3 "));
  assert.match(text, /\n {4}name: Gallery and pictures\n/);
  assert.deepEqual([...suites, ...SEES, "Gallery and pictures"].sort(), [...JOBS].sort());
  assert.equal(text.split(`name: "${LEFT_OUT} `).length - 1, 3);
  // No other job but the first, which asks.
  assert.equal(text.match(/^ {4}runs-on:/gm).length, 4);
});
