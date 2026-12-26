#!/usr/bin/env node
/**
 * Files the result of a scheduled Nightly run on the issue tracker: one rolling issue per
 * workflow, labelled `nightly-failure`. A failing run opens the issue, or comments on the one
 * already open; the next fully green run comments that it passes again and closes it.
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

/** What to do on the tracker, given the run's verdict and the workflow's open issue, if any. */
export function decide(verdict, openIssue) {
  if (verdict === "failure") return openIssue ? "comment" : "open";
  if (verdict === "capacity") return openIssue ? "note" : "none";
  return openIssue ? "close" : "none";
}

/** The first informative error lines of a job log: failing tests, errors, totals, step errors. */
export function errorLines(log, max = 10) {
  const buckets = { tests: [], errors: [], totals: [], steps: [] };
  const caps = { tests: 4, errors: 3, totals: 1, steps: 2 };
  const seen = new Set();
  for (const raw of log.split(/\r?\n/)) {
    const line = raw
      .replace(/^\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "")
      .replace(/\x1b\[[0-9;]*m/g, "")
      .trimEnd();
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

/** The Markdown of a failing run: header facts, failed jobs, capacity misses, error excerpts. */
export function renderRun({ run, repoUrl, failures, capacity, excerpts = {} }) {
  const sha = run.head_sha;
  const platforms = [...new Set(failures.map(osOf))].sort().join(", ") || "none";
  const out = [
    `- Run: [${run.name} #${run.run_number}, attempt ${run.run_attempt ?? 1}](${run.html_url})`,
    `- Commit: [\`${sha.slice(0, 10)}\`](${repoUrl}/commit/${sha}) on \`${run.head_branch}\``,
    `- Platforms with failures: ${platforms}`,
    "",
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

  const run = JSON.parse(gh(["api", `repos/${repo}/actions/runs/${runId}`]));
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
  const { verdict, failures, capacity } = classify(jobs, annotations, {
    ignore: list(env.REPORT_IGNORE_JOBS),
    aggregates: list(env.REPORT_AGGREGATE_JOBS),
  });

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
  const action = decide(verdict, open);
  summary(
    `## Nightly report\n\nRun ${run.html_url}: \`${verdict}\`; action: \`${action}\`${open ? ` on #${open.number}` : ""}${dryRun ? " (dry run)" : ""}.`,
  );

  const excerpts = {};
  if (verdict === "failure") {
    for (const job of failures) {
      try {
        excerpts[job.id] = errorLines(jobLog(repo, job.id));
      } catch (err) {
        const detail = err.stderr || err.message;
        const reason = String(detail).trim().split("\n")[0];
        excerpts[job.id] = [`(log unavailable: ${reason})`];
      }
    }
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
        renderRun({ run, repoUrl, failures, capacity, excerpts }),
        "",
        "---",
        "Filed by the Nightly `report` job (`scripts/nightly-report.mjs`). Each later failing run adds a comment; the first fully green run closes this issue.",
      ].join("\n"),
    };
  } else if (action === "comment") {
    write = {
      args: ["issue", "comment", String(open.number), "--repo", repo],
      body: [
        `Still failing in ${runLink}.`,
        "",
        renderRun({ run, repoUrl, failures, capacity, excerpts }),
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
