#!/usr/bin/env node
/**
 * Label every pull request that edits an RFC document with `request-for-comments` and its
 * per-RFC labels (`PRFC-NNNN`, scripts/rfcs/labels.mjs), then refresh the offline PR status
 * snapshot (`src/lib/rfc-pr-status.json` + `node_modules/.cache/penguin-rfcs/pr-status.json`).
 *
 * New pull requests are labeled as they open by .github/workflows/label-rfc-prs.yml; this script
 * catches up the history. It labels by the paths a pull request changes only — an old title may
 * quote a number from the retired design repository's own numbering. Implementation pull
 * requests that predate the workflow take their `PRFC-NNNN` label by hand.
 *
 * Usage:
 *   node scripts/label-rfc-prs.mjs [--dry-run]
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import {
  RFC_LABEL_COLOR,
  RFC_NUMBER_LABEL_COLOR,
  rfcLabelsFor,
  RFC_LABEL,
} from "./rfcs/labels.mjs";
import {
  CACHE_FILE,
  refreshRfcPrStatusCache,
  REPO_NAME,
  REPO_OWNER,
  runGithubGraphql,
  SEED_FILE,
} from "./rfcs/pr-status.mjs";

const dryRun = process.argv.includes("--dry-run");

const repoSlug = `${REPO_OWNER}/${REPO_NAME}`;

function ensureLabel(name, existing) {
  if (existing.has(name)) return;
  existing.add(name);
  const isDoc = name === RFC_LABEL;
  if (dryRun) {
    console.log(`[dry-run] create label '${name}' on ${repoSlug}`);
    return;
  }
  execFileSync(
    "gh",
    [
      "label",
      "create",
      name,
      "--repo",
      repoSlug,
      "--color",
      isDoc ? RFC_LABEL_COLOR : RFC_NUMBER_LABEL_COLOR,
      "--description",
      isDoc ? "Pull request that edits an RFC document" : `Related to ${name}`,
    ],
    { stdio: "ignore" },
  );
}

/** Every pull request with the labels its changed RFC documents call for and lacks. */
function findRfcPrsToLabel() {
  let cursor = null;
  const toLabel = [];
  for (;;) {
    const after = cursor ? `, after: ${JSON.stringify(cursor)}` : "";
    const query = `{
      repository(owner: ${JSON.stringify(REPO_OWNER)}, name: ${JSON.stringify(REPO_NAME)}) {
        pullRequests(states: [OPEN, MERGED, CLOSED], first: 100, orderBy: {field: CREATED_AT, direction: DESC}${after}) {
          pageInfo { hasNextPage endCursor }
          nodes {
            number
            labels(first: 30) { nodes { name } }
            files(first: 100) { nodes { path } }
          }
        }
      }
    }`;
    const data = runGithubGraphql(query);
    const conn = data?.repository?.pullRequests;
    for (const pr of conn?.nodes ?? []) {
      const wanted = rfcLabelsFor({ paths: (pr.files?.nodes ?? []).map((f) => f.path) });
      const have = new Set((pr.labels?.nodes ?? []).map((l) => l.name));
      const missing = wanted.filter((label) => !have.has(label));
      if (missing.length > 0) toLabel.push({ number: pr.number, missing });
    }
    if (!conn?.pageInfo?.hasNextPage) break;
    cursor = conn.pageInfo.endCursor;
  }
  return toLabel.sort((a, b) => a.number - b.number);
}

const existing = new Set(
  JSON.parse(
    execFileSync("gh", ["label", "list", "--repo", repoSlug, "--limit", "500", "--json", "name"], {
      encoding: "utf8",
    }),
  ).map((label) => label.name),
);
const toLabel = findRfcPrsToLabel();
console.log(`[label-rfc-prs] ${repoSlug}: ${toLabel.length} pull requests to label`);

for (const { number, missing } of toLabel) {
  for (const label of missing) ensureLabel(label, existing);
  if (dryRun) {
    console.log(`[dry-run] add ${missing.join(", ")} to #${number}`);
    continue;
  }
  // The REST endpoint, not `gh pr edit`: some gh releases fail that command on any repository
  // over the retired Projects (classic) field.
  execFileSync(
    "gh",
    [
      "api",
      "-X",
      "POST",
      `repos/${repoSlug}/issues/${number}/labels`,
      ...missing.flatMap((l) => ["-f", `labels[]=${l}`]),
    ],
    { stdio: "ignore" },
  );
  console.log(`[label-rfc-prs] labeled #${number}: ${missing.join(", ")}`);
}

if (!dryRun) {
  const { cache } = refreshRfcPrStatusCache({ force: true, seedAll: true });
  mkdirSync(dirname(SEED_FILE), { recursive: true });
  writeFileSync(SEED_FILE, `${JSON.stringify(cache, null, 2)}\n`);
  mkdirSync(dirname(CACHE_FILE), { recursive: true });
  writeFileSync(CACHE_FILE, `${JSON.stringify(cache, null, 2)}\n`);
  console.log(
    `[label-rfc-prs] wrote ${cache.prs.length} PR status records to src/lib/rfc-pr-status.json`,
  );
}
