#!/usr/bin/env node
/**
 * Add the existing `request-for-comments` label to a pull request when it edits an RFC document
 * under `rfcs/` (scripts/rfcs/labels.mjs). Run by .github/workflows/label-rfc-prs.yml on the base
 * branch's checkout. Never creates new labels and only adds `request-for-comments`.
 *
 * Usage: node scripts/label-rfc-pr.mjs <pr-number> [--repo owner/name] [--dry-run]
 */
import { execFileSync } from "node:child_process";
import { rfcLabelsFor } from "./rfcs/labels.mjs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const repoIdx = args.indexOf("--repo");
const repo =
  repoIdx >= 0
    ? args[repoIdx + 1]
    : (process.env.GITHUB_REPOSITORY ?? "Prism-Shadow/penguin-harness");
const number = args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== "--repo");
if (!number) {
  console.error("usage: label-rfc-pr.mjs <pr-number> [--repo owner/name] [--dry-run]");
  process.exit(2);
}

const gh = (argv) => execFileSync("gh", argv, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });

const pr = JSON.parse(gh(["api", `repos/${repo}/pulls/${number}`]));
const paths = JSON.parse(
  gh(["api", "--paginate", "--slurp", `repos/${repo}/pulls/${number}/files?per_page=100`]),
)
  .flat()
  .map((file) => file.filename);
const have = new Set(pr.labels.map((label) => label.name));
const wanted = rfcLabelsFor({ paths });
const missing = wanted.filter((label) => !have.has(label));

console.log(`[label-rfc-pr] ${repo}#${number}: wants ${wanted.join(", ") || "nothing"}`);
if (missing.length === 0 || dryRun) {
  if (missing.length > 0) console.log(`[dry-run] would add ${missing.join(", ")}`);
  process.exit(0);
}

// The REST endpoint, not `gh pr edit`: some gh releases fail that command on any repository
// over the retired Projects (classic) field.
gh([
  "api",
  "-X",
  "POST",
  `repos/${repo}/issues/${number}/labels`,
  ...missing.flatMap((label) => ["-f", `labels[]=${label}`]),
]);
console.log(`[label-rfc-pr] added ${missing.join(", ")}`);
