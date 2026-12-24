#!/usr/bin/env node
/**
 * Asks whether another run of this workflow has checked the very commit this one is for, so that
 * one commit pushed to several branches is checked once. For Kit Checks, before its other jobs.
 *
 * - A green run counts when every job of `JOBS` succeeded in it and left nothing out: `green=true`,
 *   and the other jobs are left out. A run of a topic branch is green without "What the owner sees"
 *   and "Gallery and pictures", and one that this script has emptied is green too; neither counts.
 * - One that started earlier and can become such a run: waits for its result.
 * - It was red or cancelled, there is none, or GitHub doesn't answer: `green=false`, and everything
 *   runs. No doubt ever leaves a check out.
 *
 * `pictures=true` says that the commit also has the set of pictures that later commits are compared
 * with (packages/ui-gallery/scripts/check-pictures.mjs). A green run of a topic branch keeps none.
 */
import { appendFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** Every job of .github/workflows/kit-checks.yml that checks something, by its name there. */
export const JOBS = [
  "Kit and docs",
  "Types and app",
  "Web 1",
  "Web 2",
  "What the owner sees 1",
  "What the owner sees 2",
  "Gallery and pictures",
];
/** How the name of a step begins that runs in place of what a job has left out. */
export const LEFT_OUT = "Left out:";
const LINE = ["ui-rewrite", "kit/next"];

/** Whether these jobs of one run are all there is to check. */
export const whole = (jobs) =>
  JOBS.every((name) => jobs.some((job) => job.name === name && job.conclusion === "success")) &&
  !jobs.some(({ steps = [] }) =>
    steps.some((step) => step.name.startsWith(LEFT_OUT) && step.conclusion === "success"),
  );

/** Whether an unfinished run will check everything if nothing goes wrong. */
const promises = ({ event, head_branch: branch, head_commit: commit }) =>
  event === "push" &&
  (LINE.includes(branch) || (commit?.message ?? "").toLowerCase().includes("final: yes"));

export async function sameHash({ ask, me, sha, workflow, rest, tries = 100, log = console.log }) {
  let silent = 0;
  let said;
  for (let i = 0; i < tries; i += 1) {
    let green;
    let done;
    let earlier;
    try {
      const { workflow_runs: runs } = await ask(
        `actions/workflows/${workflow}/runs?head_sha=${sha}&per_page=100`,
      );
      // The list always has this run. One without it is not to be believed.
      if (!runs.some(({ id }) => id === me)) throw new Error("this run is not in the list");
      green = runs.filter(
        ({ id, status, conclusion }) =>
          id !== me && status === "completed" && conclusion === "success",
      );
      for (const run of green) {
        const { jobs } = await ask(`actions/runs/${run.id}/jobs?per_page=100`);
        if (whole(jobs)) done ??= run;
      }
      // Only an earlier one: of two that waited for each other neither would check anything.
      earlier = runs.find((run) => run.id < me && run.status !== "completed" && promises(run));
      silent = 0;
    } catch (error) {
      silent += 1;
      log(`GitHub did not say: ${error.message}`);
      if (silent === 5) break;
      await rest();
      continue;
    }
    if (done) {
      log(`Green already, on ${done.head_branch}: ${done.html_url}`);
      let pictures = false;
      for (const { id } of green)
        pictures ||= await ask(`actions/runs/${id}/artifacts?name=gallery-set`)
          .then(({ artifacts }) => artifacts.some(({ expired }) => !expired))
          .catch(() => false);
      return { green: true, pictures, url: done.html_url };
    }
    if (!earlier) {
      log("No other run has checked all of this commit and found it good: everything runs.");
      return { green: false, pictures: false };
    }
    const { id, head_branch: branch, html_url: url } = earlier;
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
