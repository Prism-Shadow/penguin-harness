#!/usr/bin/env node
/**
 * Label one pull request with the RFC labels its title and changed paths call for
 * (scripts/rfcs/labels.mjs), creating a missing label first. Run by
 * .github/workflows/label-rfc-prs.yml on the base branch's checkout, so the RFC numbers it
 * recognises are the documents under `rfcs/` there. It only adds labels.
 *
 * Usage: node scripts/label-rfc-pr.mjs <pr-number> [--repo owner/name] [--dry-run]
 */
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  RFC_LABEL,
  RFC_LABEL_COLOR,
  RFC_NUMBER_LABEL_COLOR,
  rfcLabelsFor,
  rfcNumbersInPaths,
} from "./rfcs/labels.mjs";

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

const RFCS_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "rfcs");
const knownNumbers = existsSync(RFCS_DIR)
  ? rfcNumbersInPaths(readdirSync(RFCS_DIR).map((file) => `rfcs/${file}`))
  : [];

const pr = JSON.parse(gh(["api", `repos/${repo}/pulls/${number}`]));
const paths = JSON.parse(
  gh(["api", "--paginate", "--slurp", `repos/${repo}/pulls/${number}/files?per_page=100`]),
)
  .flat()
  .map((file) => file.filename);
const have = new Set(pr.labels.map((label) => label.name));
const wanted = rfcLabelsFor({ title: pr.title, paths, knownNumbers });
const missing = wanted.filter((label) => !have.has(label));

console.log(`[label-rfc-pr] ${repo}#${number}: wants ${wanted.join(", ") || "nothing"}`);
if (missing.length === 0 || dryRun) {
  if (missing.length > 0) console.log(`[dry-run] would add ${missing.join(", ")}`);
  process.exit(0);
}

const existing = new Set(
  JSON.parse(gh(["label", "list", "--repo", repo, "--limit", "500", "--json", "name"])).map(
    (label) => label.name,
  ),
);
for (const label of missing) {
  if (existing.has(label)) continue;
  const isDoc = label === RFC_LABEL;
  gh([
    "label",
    "create",
    label,
    "--repo",
    repo,
    "--color",
    isDoc ? RFC_LABEL_COLOR : RFC_NUMBER_LABEL_COLOR,
    "--description",
    isDoc ? "Pull request that edits an RFC document" : `Related to ${label}`,
  ]);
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
