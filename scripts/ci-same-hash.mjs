#!/usr/bin/env node
/**
 * Asks whether another run of this workflow checks the very commit this one is for, so that one
 * commit pushed to several branches is checked once. For Kit Checks, before its other jobs.
 *
 * - One is green: `green=true`, and the other jobs are left out.
 * - One that started earlier is unfinished: waits for its result.
 * - It was red or cancelled, there is none, or GitHub doesn't answer: `green=false`, and everything
 *   runs. No doubt ever leaves a check out.
 *
 * `pictures=true` says that the commit also has the set of pictures that later commits are compared
 * with (packages/ui-gallery/scripts/check-pictures.mjs). A green run of a topic branch keeps none.
 */
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** What to do, from the workflow's runs for the commit: `skip` with the green one, `wait` or `check`. */
export function decide(runs, me) {
  const others = runs.filter(({ id }) => id !== me);
  const green = others.find(
    ({ status, conclusion }) => status === "completed" && conclusion === "success",
  );
  if (green) return { act: "skip", run: green };
  // Only for an earlier one: of two that waited for each other neither would check anything.
  const earlier = others.find(({ id, status }) => id < me && status !== "completed");
  return earlier ? { act: "wait", run: earlier } : { act: "check" };
}

export async function sameHash({ ask, me, sha, workflow, rest, tries = 100, log = console.log }) {
  let silent = 0;
  let said;
  for (let i = 0; i < tries; i += 1) {
    let next;
    try {
      const { workflow_runs: runs } = await ask(
        `actions/workflows/${workflow}/runs?head_sha=${sha}&per_page=100`,
      );
      // The list always has this run. One without it is not to be believed.
      if (!runs.some(({ id }) => id === me)) throw new Error("this run is not in the list");
      next = decide(runs, me);
      silent = 0;
    } catch (error) {
      silent += 1;
      log(`GitHub did not say: ${error.message}`);
      if (silent === 5) break;
      await rest();
      continue;
    }
    if (next.act === "check") {
      log("No other run has checked this commit, or it was red or cancelled: everything runs.");
      return { green: false, pictures: false };
    }
    const { id, head_branch: branch, html_url: url } = next.run;
    if (next.act === "skip") {
      log(`Green already, on ${branch}: ${url}`);
      const pictures = await ask(`actions/runs/${id}/artifacts?name=gallery-set`)
        .then(({ artifacts }) => artifacts.some(({ expired }) => !expired))
        .catch(() => false);
      return { green: true, pictures, url };
    }
    if (said !== id) log(`The run on ${branch} checks this commit: waiting for it, ${url}`);
    said = id;
    await rest();
  }
  log("No result from another run: everything runs.");
  return { green: false, pictures: false };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_SHA, GH_TOKEN } = process.env;
  const ask = async (path) => {
    const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${path}`, {
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(30_000),
    });
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
    return answer.json();
  };
  const { green, pictures, url } = await sameHash({
    ask,
    me: Number(GITHUB_RUN_ID),
    sha: GITHUB_SHA,
    workflow: "kit-checks.yml",
    rest: () => new Promise((done) => setTimeout(done, 60_000)),
  });
  appendFileSync(process.env.GITHUB_OUTPUT, `green=${green}\npictures=${pictures}\n`);
  if (green)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `This commit is green already: ${url}\n`);
}
