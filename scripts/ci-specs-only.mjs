#!/usr/bin/env node
/**
 * Names the browser specs of the Web App that a topic branch changes, when it changes nothing else
 * but changelog entries: then no other suite of Kit Checks can turn out otherwise than on the line.
 * It counts everything since the branch left the line, not the last push alone, whose predecessor
 * may never have been checked.
 *
 * Writes `SPECS_ONLY=<name> <name>` for the job's next steps, and nothing when there is any other
 * change or GitHub doesn't answer: then everything runs.
 */
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** The names of the specs, or none when something else has changed too. `files` as GitHub compares. */
export function specsOnly(files) {
  // GitHub lists 300 files at most and doesn't say that there are more.
  if (files.length >= 300) return [];
  const names = files
    .flatMap(({ filename, previous_filename: before }) => (before ? [filename, before] : filename))
    .filter((name) => !/^changelog\/unreleased\/[^/]+\.md$/.test(name))
    .map((name) => /^packages\/web\/e2e\/([\w-]+)\.spec\.mjs$/.exec(name)?.[1]);
  return names.includes(undefined) ? [] : [...new Set(names)];
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_SHA, GH_TOKEN, GITHUB_ENV } = process.env;
  const answer = await fetch(
    `${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/compare/ui-rewrite...${GITHUB_SHA}`,
    {
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
  const specs = specsOnly((await answer.json()).files);
  console.log(specs.length > 0 ? `Only specs: ${specs.join(" ")}` : "Not only specs.");
  if (specs.length > 0) appendFileSync(GITHUB_ENV, `SPECS_ONLY=${specs.join(" ")}\n`);
}
