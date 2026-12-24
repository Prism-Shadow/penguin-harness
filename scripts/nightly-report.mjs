#!/usr/bin/env node
/**
 * Files the result of a scheduled Nightly run on the issue tracker: one rolling issue per
 * workflow, labelled `nightly-failure`. A failing run opens the issue; while one is open, a run
 * comments only when something fails that did not fail before; the next fully green run comments
 * that it passes again and closes it. What failed is listed test by test, new failures first,
 * against the night before (see `compare`); the run's summary always has the whole comparison.
 *
 * Jobs that never got a hosted runner ("not acquired by Runner", the macOS capacity shortage)
 * are no test result: they are listed apart, never as failures, and a run whose only problem is
 * capacity neither opens nor closes the issue (it leaves a one-line note on an open one).
 *
 * nightly.yml's `report` job runs this with GH_TOKEN set to the job's GITHUB_TOKEN. The pure
 * functions below are exported for scripts/test/nightly-report.test.mjs.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const LABEL = "nightly-failure";
const NOT_ACQUIRED = /not acquired by Runner/i;
const BODY_LIMIT = 60000;
/** How many earlier runs are read, at most, to find each group's last verdict. */
const LOOK_BACK = 7;

/** The OS a job ran on, read from its runner label. */
export function osOf(job) {
  const labels = (job.labels ?? []).join(" ").toLowerCase();
  if (labels.includes("macos")) return "macOS";
  if (labels.includes("windows")) return "Windows";
  if (labels.includes("ubuntu") || labels.includes("linux")) return "Linux";
  return labels || "unknown";
}

/** A job that never started because no hosted runner picked it up. */
export function isCapacity(job, annotations = []) {
  if (annotations.some((a) => NOT_ACQUIRED.test(a.message ?? ""))) return true;
  return !job.runner_name && (job.steps ?? []).length === 0;
}

/**
 * Sorts a run's completed jobs into failures and capacity misses. `ignore` names jobs that are
 * not results (this report job); `aggregates` names jobs that only restate others (summary, the
 * CI gate), counted as failures only when nothing else explains the red run.
 */
export function classify(jobs, annotationsById = {}, { ignore = [], aggregates = [] } = {}) {
  const failures = [];
  const capacity = [];
  const failedAggregates = [];
  for (const job of jobs) {
    if (ignore.includes(job.name)) continue;
    if (job.status !== "completed") continue;
    if (["success", "skipped", "neutral"].includes(job.conclusion)) continue;
    if (isCapacity(job, annotationsById[job.id])) capacity.push(job);
    else if (aggregates.includes(job.name)) failedAggregates.push(job);
    else failures.push(job);
  }
  if (failures.length === 0 && capacity.length === 0) failures.push(...failedAggregates);
  const verdict = failures.length ? "failure" : capacity.length ? "capacity" : "green";
  return { verdict, failures, capacity };
}

/**
 * What to do on the tracker, given the run's verdict, the workflow's open issue, if any, and how
 * many of its failures are new.
 */
export function decide(verdict, openIssue, newFailures = 1) {
  if (verdict === "failure") return !openIssue ? "open" : newFailures > 0 ? "comment" : "none";
  if (verdict === "capacity") return openIssue ? "note" : "none";
  return openIssue ? "close" : "none";
}

const plain = (line) =>
  line.replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "").replace(/\x1b\[[0-9;]*m/g, "");

/**
 * Every test a job log names as failed, once each, by a name that stays the same from night to
 * night: no line number, duration or running number. Playwright marks a failed test with a cross;
 * Vitest repeats it as a FAIL line, and a cross alone may be a test that passed on a retry.
 */
export function failedTests(log) {
  const names = new Set();
  for (const raw of log.split(/\r?\n/)) {
    const line = plain(raw).trim();
    const browser = /^✘\s+\d+ (?:\[[^\]]+\] › )?(\S+?):\d+:\d+ › (.+?)(?: \([\d.]+m?s\))?$/.exec(
      line,
    );
    if (browser) names.add(`${browser[1]} › ${browser[2].replace(/ \([\d.]+m\)$/, "")}`);
    const unit = /^FAIL\s+(.+?)(?: \[ .+ \])?$/.exec(line);
    if (unit) names.add(unit[1]);
  }
  return [...names];
}

/** The job without its shard: a test keeps its group when the shards are cut anew. */
export function groupOf(jobName) {
  return jobName.replace(/ \(\d+of\d+, \d+\/\d+\)$/, "").replace(/-\d+\)$/, ")");
}

/**
 * One run's outcome per group: the failures of each group all of whose jobs ran. `null` is a
 * group with no verdict, one of its jobs having found no runner. A failed job that names no
 * failed test (a build, a timeout) is a failure of its own, under the group's name.
 */
export function outcomes(jobs, { failures, capacity }, logs = {}, ignore = []) {
  const groups = new Map();
  for (const job of jobs) {
    if (job.status !== "completed" || job.conclusion === "skipped") continue;
    if (!ignore.includes(job.name)) groups.set(groupOf(job.name), new Set());
  }
  for (const job of failures) {
    const group = groups.get(groupOf(job.name));
    const tests = failedTests(logs[job.id] ?? "");
    for (const test of tests.length > 0 ? tests : ["(the job failed and names no test)"])
      group.add(test);
  }
  for (const job of capacity) groups.set(groupOf(job.name), null);
  return groups;
}

/**
 * Tonight's failures against the run before: which are new, which failed then too, and which no
 * longer fail. A group is compared with the newest earlier run in which it has a verdict, since a
 * night without a macOS runner says nothing about macOS. With no such run its failures are new.
 */
export function compare(tonight, earlier) {
  const result = { fresh: [], still: [], fixed: [] };
  for (const [group, failed] of tonight) {
    if (failed === null) continue;
    const before = earlier.map((run) => run.get(group)).find((verdict) => verdict) ?? new Set();
    for (const test of failed)
      (before.has(test) ? result.still : result.fresh).push({ group, test });
    for (const test of before) if (!failed.has(test)) result.fixed.push({ group, test });
  }
  return result;
}

/** The groups of tonight that none of the earlier runs read so far has a verdict on. */
export function unmatched(tonight, earlier) {
  return [...tonight]
    .filter(([group, failed]) => failed !== null && !earlier.some((run) => run.get(group)))
    .map(([group]) => group);
}

/** The first informative error lines of a job log: failing tests, errors, totals, step errors. */
export function errorLines(log, max = 10) {
  const buckets = { tests: [], errors: [], totals: [], steps: [] };
  const caps = { tests: 4, errors: 3, totals: 1, steps: 2 };
  const seen = new Set();
  for (const raw of log.split(/\r?\n/)) {
    const line = plain(raw).trimEnd();
    let bucket = null;
    let text = line.trim();
    if (text.startsWith("##[error]")) {
      bucket = "steps";
      text = text.slice("##[error]".length);
    } else if (/^(✘|×|FAIL)\s/.test(text)) bucket = "tests";
    else if (/^\d+ failed\b/.test(text)) bucket = "totals";
    else if (/\b\w*Error:\s|error TS\d+:|ERR_PNPM_\w+/.test(text)) bucket = "errors";
    if (!bucket || !text || seen.has(text)) continue;
    seen.add(text);
    if (buckets[bucket].length < caps[bucket]) {
      buckets[bucket].push(text.length > 240 ? `${text.slice(0, 237)}...` : text);
    }
  }
  return [...buckets.tests, ...buckets.errors, ...buckets.totals, ...buckets.steps].slice(0, max);
}

const fence = (s) => s.replaceAll("```", "'''");
const cell = (s) => String(s).replaceAll("|", "\\|");

/** The Markdown of a comparison: new failures in full view, the rest folded. */
export function renderComparison({ fresh, still, fixed }, before) {
  const against = before ? ` since [the run before](${before.html_url})` : "";
  const items = (list) => {
    const out = [];
    for (const group of new Set(list.map((f) => f.group))) {
      const tests = list.filter((f) => f.group === group).map((f) => f.test);
      out.push(`**${group}** (${tests.length})`, "", "```text", ...tests.map(fence), "```", "");
    }
    return out;
  };
  const folded = (title, list) =>
    list.length === 0
      ? []
      : [`<details><summary>${title} (${list.length})</summary>`, "", ...items(list), "</details>"];
  return [
    `### New failures${against} (${fresh.length})`,
    "",
    ...(fresh.length > 0 ? items(fresh) : ["None.", ""]),
    ...folded("Still failing", still),
    ...folded("No longer failing", fixed),
  ].join("\n");
}

/** The Markdown of a failing run: header facts, failures, jobs, capacity misses, excerpts. */
export function renderRun({ run, repoUrl, failures, capacity, excerpts = {}, comparison = "" }) {
  const sha = run.head_sha;
  const platforms = [...new Set(failures.map(osOf))].sort().join(", ") || "none";
  const out = [
    `- Run: [${run.name} #${run.run_number}, attempt ${run.run_attempt ?? 1}](${run.html_url})`,
    `- Commit: [\`${sha.slice(0, 10)}\`](${repoUrl}/commit/${sha}) on \`${run.head_branch}\``,
    `- Platforms with failures: ${platforms}`,
    "",
    ...(comparison ? [comparison, ""] : []),
    "### Failed jobs",
    "",
    "| Job | OS | Conclusion |",
    "| --- | --- | --- |",
    ...failures.map(
      (j) => `| [${cell(j.name)}](${j.html_url}) | ${osOf(j)} | \`${j.conclusion}\` |`,
    ),
  ];
  if (capacity.length) {
    out.push(
      "",
      "### Not run: runner capacity",
      "",
      "These jobs never got a hosted runner, so they are no test result:",
      "",
      ...capacity.map((j) => `- [${j.name}](${j.html_url}) (${osOf(j)})`),
    );
  }
  const blocks = failures.filter((j) => excerpts[j.id]?.length);
  if (blocks.length) {
    out.push("", "### First error lines");
    for (const j of blocks) {
      out.push(
        "",
        `<details><summary>${j.name}</summary>`,
        "",
        "```text",
        ...excerpts[j.id].map(fence),
        "```",
        "",
        "</details>",
      );
    }
  }
  let body = out.join("\n");
  if (body.length > BODY_LIMIT) body = `${body.slice(0, BODY_LIMIT)}\n\n(truncated)`;
  return body;
}

export function issueTitle(prefix, workflow, date) {
  return `${prefix}Nightly failed: ${workflow} — ${date}`;
}

/** The workflow's open rolling issue: the newest open one whose title carries its prefix. */
export function findOpenIssue(issues, prefix, workflow) {
  const head = issueTitle(prefix, workflow, "");
  return issues.filter((i) => i.title.startsWith(head)).sort((a, b) => b.number - a.number)[0];
}

// --- the side that talks to GitHub -------------------------------------------------------------

function gh(args, input) {
  return execFileSync("gh", args, {
    encoding: "utf8",
    input,
    maxBuffer: 256 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

/**
 * A job's log. Logs carry colour codes, which newer gh refuses to print without
 * --allow-escape-sequences; an older gh that lacks the flag prints them anyway.
 */
function jobLog(repo, id) {
  const path = `repos/${repo}/actions/jobs/${id}/logs`;
  try {
    return gh(["api", "--allow-escape-sequences", path]);
  } catch (err) {
    if (!/unknown flag/.test(String(err.stderr))) throw err;
    return gh(["api", path]);
  }
}

/** A run's jobs sorted, the logs of its failed ones, and its outcome per group. */
function readRun(repo, runId, { ignore, aggregates }) {
  const jobs = JSON.parse(
    gh(["api", "--paginate", "--slurp", `repos/${repo}/actions/runs/${runId}/jobs?per_page=100`]),
  ).flatMap((page) => page.jobs);
  const annotations = {};
  for (const job of jobs) {
    if (job.status !== "completed" || ["success", "skipped"].includes(job.conclusion)) continue;
    try {
      annotations[job.id] = JSON.parse(
        gh(["api", `repos/${repo}/check-runs/${job.id}/annotations`]),
      );
    } catch {
      annotations[job.id] = [];
    }
  }
  const sorted = classify(jobs, annotations, { ignore, aggregates });
  const logs = {};
  for (const job of sorted.failures) {
    try {
      logs[job.id] = jobLog(repo, job.id);
    } catch (err) {
      const reason = String(err.stderr || err.message)
        .trim()
        .split("\n")[0];
      logs[job.id] = `##[error](log unavailable: ${reason})`;
    }
  }
  const skip = [...ignore, ...aggregates.filter((n) => !sorted.failures.some((j) => j.name === n))];
  return { ...sorted, logs, groups: outcomes(jobs, sorted, logs, skip) };
}

/** Finished scheduled runs of the same workflow before this one, newest first. */
function earlierRuns(repo, run) {
  const { workflow_runs: runs } = JSON.parse(
    gh([
      "api",
      `repos/${repo}/actions/workflows/${run.workflow_id}/runs?event=schedule&status=completed&per_page=100`,
    ]),
  );
  return runs
    .filter((r) => r.run_number < run.run_number && r.conclusion !== "cancelled")
    .slice(0, LOOK_BACK);
}

function main(env) {
  const repo = env.GITHUB_REPOSITORY;
  const repoUrl = `${env.GITHUB_SERVER_URL ?? "https://github.com"}/${repo}`;
  const runId = env.REPORT_RUN_ID || env.GITHUB_RUN_ID;
  const workflow = env.REPORT_WORKFLOW || env.GITHUB_WORKFLOW;
  const prefix = env.REPORT_TITLE_PREFIX ?? "";
  const dryRun = env.REPORT_DRY_RUN === "true";
  const list = (s) =>
    (s ?? "")
      .split(",")
      .map((x) => x.trim())
      .filter(Boolean);
  const summary = (text) => {
    console.log(text);
    if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${text}\n`);
  };

  const ignore = list(env.REPORT_IGNORE_JOBS);
  const aggregates = list(env.REPORT_AGGREGATE_JOBS);
  const run = JSON.parse(gh(["api", `repos/${repo}/actions/runs/${runId}`]));
  const { verdict, failures, capacity, logs, groups } = readRun(repo, runId, {
    ignore,
    aggregates,
  });
  const earlier = [];
  let before;
  if (verdict === "failure") {
    for (const past of earlierRuns(repo, run)) {
      if (unmatched(groups, earlier).length === 0) break;
      earlier.push(readRun(repo, past.id, { ignore, aggregates }).groups);
      before ??= past;
    }
  }
  const difference = compare(groups, earlier);

  // A label nobody has used yet lists as []; any other error fails the job rather than risk a
  // duplicate issue.
  const issues = JSON.parse(
    gh([
      "issue",
      "list",
      "--repo",
      repo,
      "--label",
      LABEL,
      "--state",
      "open",
      "--limit",
      "100",
      "--json",
      "number,title",
    ]),
  );
  const open = findOpenIssue(issues, prefix, workflow);
  const action = decide(verdict, open, difference.fresh.length);
  summary(
    `## Nightly report\n\nRun ${run.html_url}: \`${verdict}\`; action: \`${action}\`${open ? ` on #${open.number}` : ""}${dryRun ? " (dry run)" : ""}.`,
  );

  const comparison = renderComparison(difference, before);
  if (verdict === "failure") summary(`\n${comparison}`);
  // The error lines of the jobs with a new failure: the others were quoted the night they broke.
  const excerpts = {};
  for (const job of failures) {
    const tests = failedTests(logs[job.id]);
    const isNew = ({ group, test }) =>
      group === groupOf(job.name) && (tests.length === 0 || tests.includes(test));
    if (difference.fresh.some(isNew)) excerpts[job.id] = errorLines(logs[job.id]);
  }
  const short = run.head_sha.slice(0, 10);
  const runLink = `[${run.name} #${run.run_number}](${run.html_url})`;
  const capacityNote = `${capacity.length} job(s) never got a hosted runner (${[...new Set(capacity.map(osOf))].join(", ")}), so this run is no verdict.`;

  // Each write is `gh <args>` with the Markdown on stdin (`--body-file -`).
  let write = null;
  if (action === "open") {
    const date = (run.run_started_at ?? run.created_at).slice(0, 10);
    const title = issueTitle(prefix, workflow, date);
    write = {
      args: ["issue", "create", "--repo", repo, "--title", title, "--label", LABEL],
      body: [
        `The scheduled **${workflow}** run failed.`,
        "",
        renderRun({ run, repoUrl, failures, capacity, excerpts, comparison }),
        "",
        "---",
        "Filed by the Nightly `report` job (`scripts/nightly-report.mjs`). A later run adds a comment when something new fails; the first fully green run closes this issue.",
      ].join("\n"),
    };
  } else if (action === "comment") {
    write = {
      args: ["issue", "comment", String(open.number), "--repo", repo],
      body: [
        `${difference.fresh.length} new failure(s) in ${runLink}.`,
        "",
        renderRun({ run, repoUrl, failures, capacity, excerpts, comparison }),
      ].join("\n"),
    };
  } else if (action === "note") {
    write = {
      args: ["issue", "comment", String(open.number), "--repo", repo],
      body: `${runLink} on \`${short}\`: no test failed, but ${capacityNote} This issue stays open until a fully green run.`,
    };
  } else if (action === "close") {
    // Comment first, then close: `gh issue close --comment` takes no stdin.
    write = {
      args: ["issue", "comment", String(open.number), "--repo", repo],
      body: `Passing again on [\`${short}\`](${repoUrl}/commit/${run.head_sha}) (${runLink}).`,
      then: ["issue", "close", String(open.number), "--repo", repo, "--reason", "completed"],
    };
  } else if (verdict === "capacity") {
    summary(`\n${capacityNote} No issue is opened for runner capacity.`);
  } else if (verdict === "failure") {
    summary(`\nNothing new fails, so #${open.number} gets no comment.`);
  }
  if (!write) return;

  if (dryRun) {
    const what = [write.args, write.then]
      .filter(Boolean)
      .map((a) => `gh ${a.slice(0, 2).join(" ")}`);
    summary(
      `\n<details><summary>${what.join(", then ")} (dry run, not sent)</summary>\n\n${write.body}\n\n</details>`,
    );
    return;
  }
  if (action === "open") {
    try {
      gh([
        "label",
        "create",
        LABEL,
        "--repo",
        repo,
        "--color",
        "B60205",
        "--description",
        "A scheduled Nightly run failed",
      ]);
    } catch {
      // The label exists already.
    }
  }
  summary(`\n${action}: ${gh([...write.args, "--body-file", "-"], write.body).trim()}`);
  if (write.then) gh(write.then);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.env);
}
