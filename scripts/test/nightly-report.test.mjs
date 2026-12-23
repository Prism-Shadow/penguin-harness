/**
 * Given a finished scheduled Nightly run, when the report job files it:
 * - a failed or timed-out job is a failure, named with its OS, and opens the issue;
 * - every failed test is listed, the ones that did not fail the night before first; with the issue
 *   open and nothing new, no comment is written;
 * - a job that never got a hosted runner is runner capacity, never a failure, and alone neither
 *   opens nor closes the issue;
 * - an aggregate job (summary, the CI gate) counts only when nothing else explains the red run;
 * - a fully green run closes the open issue, and does nothing when none is open;
 * - the issue body links the run and the commit and quotes the first error lines of each job.
 */
import assert from "node:assert/strict";
import { it } from "node:test";
import {
  classify,
  compare,
  decide,
  errorLines,
  failedTests,
  findOpenIssue,
  issueTitle,
  outcomes,
  renderComparison,
  renderRun,
  unmatched,
} from "../nightly-report.mjs";

let nextId = 1;
function job(name, conclusion, { os = "ubuntu-latest", ran = true } = {}) {
  const id = nextId++;
  return {
    id,
    name,
    status: "completed",
    conclusion,
    labels: [os],
    runner_name: ran ? `GitHub Actions ${id}` : "",
    steps: ran ? [{ name: "Set up job" }] : [],
    html_url: `https://github.example/o/r/actions/runs/1/job/${id}`,
  };
}
const options = { ignore: ["report"], aggregates: ["summary", "full-ci / ci"] };
const notAcquired = [
  {
    annotation_level: "failure",
    message: "The job was not acquired by Runner of type hosted even after multiple attempts",
  },
];

it("reports failed and timed-out jobs as failures with the OS they ran on", () => {
  const e2e = job("e2e-full (1of4, 1/4)", "failure");
  const win = job("full-ci / test-windows (core)", "cancelled", { os: "windows-latest" });
  const result = classify(
    [job("resolve", "success"), e2e, win, job("summary", "failure"), job("report", "failure")],
    {},
    options,
  );
  assert.equal(result.verdict, "failure");
  assert.deepEqual(
    result.failures.map((j) => j.name),
    [e2e.name, win.name],
  );
  assert.equal(decide(result.verdict, undefined), "open");
  assert.equal(decide(result.verdict, { number: 7 }, 1), "comment");
});

it("lists a job that never got a runner as capacity, not as a failure", () => {
  const unacquired = job("full-ci / test-macos (core)", "failure", { os: "macos-latest" });
  const runnerless = job("full-ci / runtime (macos-latest, --mac)", "cancelled", {
    os: "macos-latest",
    ran: false,
  });
  const result = classify(
    [unacquired, runnerless, job("full-ci / ci", "failure"), job("summary", "failure")],
    { [unacquired.id]: notAcquired },
    options,
  );
  assert.equal(result.verdict, "capacity");
  assert.deepEqual(result.failures, []);
  assert.deepEqual(
    result.capacity.map((j) => j.name),
    [unacquired.name, runnerless.name],
  );
  // Capacity alone neither opens nor closes: an open issue gets a note, otherwise nothing.
  assert.equal(decide(result.verdict, undefined), "none");
  assert.equal(decide(result.verdict, { number: 7 }), "note");
});

it("keeps a real failure a failure when capacity misses share the run", () => {
  const macos = job("full-ci / test-macos (core)", "failure", { os: "macos-latest", ran: false });
  const linux = job("full-ci / test (core)", "failure");
  const result = classify([macos, linux], {}, options);
  assert.equal(result.verdict, "failure");
  assert.deepEqual(result.failures, [linux]);
  assert.deepEqual(result.capacity, [macos]);
});

it("falls back to the aggregate job when it is the only red job, so a red run never closes", () => {
  const summary = job("summary", "failure");
  const result = classify([job("resolve", "success"), summary], {}, options);
  assert.equal(result.verdict, "failure");
  assert.deepEqual(result.failures, [summary]);
});

it("closes the open issue on a fully green run and does nothing without one", () => {
  const result = classify(
    [job("resolve", "success"), job("e2e-full (1of4, 1/4)", "success"), job("report", "failure")],
    {},
    options,
  );
  assert.equal(result.verdict, "green");
  assert.equal(decide(result.verdict, { number: 7 }), "close");
  assert.equal(decide(result.verdict, undefined), "none");
});

it("finds the workflow's own open issue by title, newest first, and ignores test issues", () => {
  const issues = [
    { number: 3, title: issueTitle("", "Nightly", "2026-12-01") },
    { number: 9, title: issueTitle("[test] ", "Nightly", "2026-12-09") },
    { number: 5, title: issueTitle("", "Nightly", "2026-12-04") },
    { number: 6, title: issueTitle("", "Desktop packages", "2026-12-04") },
  ];
  assert.equal(findOpenIssue(issues, "", "Nightly").number, 5);
  assert.equal(findOpenIssue(issues, "[test] ", "Nightly").number, 9);
  assert.equal(findOpenIssue(issues, "", "Other"), undefined);
});

it("quotes failing tests, errors and step errors from a log, without timestamps or colour", () => {
  const log = [
    "2026-12-09T04:05:34.0000000Z ##[group]Run pnpm test",
    "2026-12-09T04:05:35.1026739Z   \x1b[31m✘\x1b[39m   1 e2e/files-images.spec.mjs:51:3 › SVG is visible (327ms)",
    "2026-12-09T04:05:35.1026739Z   ✘   1 e2e/files-images.spec.mjs:51:3 › SVG is visible (327ms)",
    "2026-12-09T04:05:36.0000000Z   ✓   2 e2e/ok.spec.mjs:1:1 › passes (10ms)",
    "2026-12-09T04:21:41.1306864Z     Error: expect(received).toBeTruthy()",
    "2026-12-09T04:21:42.0000000Z   28 failed",
    "2026-12-09T04:21:43.0000000Z ##[error]Process completed with exit code 1.",
  ].join("\n");
  assert.deepEqual(errorLines(log), [
    "✘   1 e2e/files-images.spec.mjs:51:3 › SVG is visible (327ms)",
    "Error: expect(received).toBeTruthy()",
    "28 failed",
    "Process completed with exit code 1.",
  ]);
});

/** One night: `failed` maps each red job to its log; `missed` jobs found no runner. */
function night({ failed = {}, green = [], missed = [] }) {
  const logs = {};
  const jobs = [
    ...Object.entries(failed).map(([name, log]) => {
      const red = job(name, "failure");
      logs[red.id] = log;
      return red;
    }),
    ...green.map((name) => job(name, "success")),
    ...missed.map((name) => job(name, "cancelled", { os: "macos-latest", ran: false })),
  ];
  return outcomes(jobs, classify(jobs), logs);
}
const cross = (n, line, title) => `  ✘  ${n} e2e/${line} › ${title} (1.5m)`;

it("names a failed test the same whatever its line, its number, its duration or its shard", () => {
  assert.deepEqual(
    failedTests(
      [
        "2026-12-09T04:05:35.1026739Z   \x1b[31m✘\x1b[39m   7 e2e/files.spec.mjs:51:3 › panel › opens (viewBox) (327ms)",
        "  ✓   8 e2e/ok.spec.mjs:1:1 › passes (10ms)",
        "     × is retried 31053ms (retry x2)",
        " FAIL  test/lock.test.ts > server lock > refuses a second server",
        " FAIL  test/lock.test.ts > server lock > refuses a second server",
      ].join("\n"),
    ),
    [
      "e2e/files.spec.mjs › panel › opens (viewBox)",
      "test/lock.test.ts > server lock > refuses a second server",
    ],
  );
  const last = night({ failed: { "e2e-full (1of4, 1/4)": cross(3, "a.spec.mjs:10:1", "a") } });
  const tonight = night({ failed: { "e2e-full (2of3, 2/3)": cross(9, "a.spec.mjs:44:1", "a") } });
  assert.deepEqual(compare(tonight, [last]).fresh, []);
});

it("tells new failures from old ones and from those that stopped, and is silent without new ones", () => {
  const e2e = "e2e-full (1of4, 1/4)";
  const a = cross(1, "a.spec.mjs:1:1", "a");
  const b = cross(2, "b.spec.mjs:1:1", "b");
  const last = night({ failed: { [e2e]: a } });
  const more = compare(night({ failed: { [e2e]: `${a}\n${b}` } }), [last]);
  assert.deepEqual(more, {
    fresh: [{ group: "e2e-full", test: "e2e/b.spec.mjs › b" }],
    still: [{ group: "e2e-full", test: "e2e/a.spec.mjs › a" }],
    fixed: [],
  });
  const body = renderComparison(more, { html_url: "https://github.example/runs/1" });
  assert.ok(body.indexOf("b.spec.mjs") < body.indexOf("a.spec.mjs"), "new failures come first");
  assert.equal(decide("failure", { number: 7 }, more.fresh.length), "comment");

  const same = compare(last, [last]);
  assert.equal(decide("failure", { number: 7 }, same.fresh.length), "none");
  assert.equal(decide("failure", undefined, same.fresh.length), "open");

  const mended = compare(night({ green: [e2e] }), [last]);
  assert.deepEqual(mended.fixed, more.still);
});

it("compares a job with the last night it ran, past the nights it found no runner", () => {
  const macos = "full-ci / test-macos (rest)";
  const red = night({ failed: { [macos]: " FAIL  test/a.test.ts > a" } });
  const without = night({ missed: [macos] });
  assert.deepEqual(unmatched(red, [without]), ["full-ci / test-macos (rest)"]);
  assert.deepEqual(unmatched(red, [without, red]), []);
  assert.deepEqual(compare(red, [without, red]).fresh, []);
  assert.deepEqual(compare(without, [red]), { fresh: [], still: [], fixed: [] });
});

it("counts a failed job that names no test as a failure of its own", () => {
  const build = "full-ci / typecheck";
  const red = night({ failed: { [build]: "error TS2322: nope" } });
  assert.equal(compare(red, [night({ green: [build] })]).fresh.length, 1);
  assert.equal(compare(red, [red]).fresh.length, 0);
});

it("keeps a log excerpt short however many tests failed", () => {
  const log = Array.from({ length: 50 }, (_, i) => `  ✘  ${i} e2e/a.spec.mjs:${i}:1 › t${i}`).join(
    "\n",
  );
  assert.equal(errorLines(log).length, 4);
});

it("renders the run, the commit, the failed jobs with OS, capacity misses and excerpts", () => {
  const failed = job("e2e-full (2of4, 2/4)", "failure");
  const missed = job("full-ci / test-macos (rest)", "failure", { os: "macos-latest", ran: false });
  const run = {
    name: "Nightly",
    run_number: 42,
    run_attempt: 1,
    html_url: "https://github.example/o/r/actions/runs/1",
    head_sha: "a1163e7015f8255f2d17a650e5854c30295ceaea",
    head_branch: "main",
  };
  const body = renderRun({
    run,
    repoUrl: "https://github.example/o/r",
    failures: [failed],
    capacity: [missed],
    excerpts: { [failed.id]: ["Error: ```boom```"] },
  });
  assert.match(
    body,
    /\[Nightly #42, attempt 1\]\(https:\/\/github\.example\/o\/r\/actions\/runs\/1\)/,
  );
  assert.match(
    body,
    /\(https:\/\/github\.example\/o\/r\/commit\/a1163e7015f8255f2d17a650e5854c30295ceaea\)/,
  );
  assert.match(body, /Platforms with failures: Linux/);
  assert.match(
    body,
    new RegExp(
      `\\| \\[e2e-full \\(2of4, 2/4\\)\\]\\(${failed.html_url}\\) \\| Linux \\| \`failure\` \\|`,
    ),
  );
  assert.match(body, /### Not run: runner capacity[\s\S]*test-macos \(rest\)[\s\S]*\(macOS\)/);
  // A fence inside a log line must not end the quoted block early.
  assert.match(body, /```text\nError: '''boom'''\n```/);
});
