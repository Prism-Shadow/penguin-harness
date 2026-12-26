#!/usr/bin/env node
/**
 * Compares the pictures of this commit with those of the nearest commit before it that has some,
 * and fails on a page that looks different and that no commit since has named (picture-names.mjs).
 * For Kit Checks, whose job draws the pictures first (e2e/kit-snapshots.spec.mjs):
 *
 *   node packages/ui-gallery/scripts/check-pictures.mjs <this commit's set> <page to write>
 *
 * The other set is an artifact, `gallery-set`, that the same job keeps for each push of the line; so
 * no picture is in git, where every change of a token would conflict with every other. GitHub's
 * cache could not hold it: a branch cannot read what another one cached. Not every commit has a
 * set: a push takes the place of one still waiting, and a set is kept only when this comparison
 * passes, so that a fault on the line stays red until it is repaired or its page named. With an older one more commits count, and a
 * page that one of them names is no longer red for this branch: the log says who named it.
 *
 * The pictures are compared as they were drawn, with nothing lost. Those that changed stand side by
 * side, before and after and as smaller WebP, on one page that GitHub opens in the browser. With no set at all there is nothing to compare with: the job passes with a warning.
 */
import { execFileSync } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "@playwright/test";
import { SURFACE_IDS } from "../src/app/surfaces.ts";
import { comparePictures, limitsFor, overLimits, toWebp } from "./compare-pictures.mjs";
import { namedPages, report } from "./picture-names.mjs";
import { LOOKS, VIEWS } from "./still-picture.mjs";

const [own, shown] = process.argv.slice(2).map((dir) => path.resolve(dir));
const repo = `repos/${process.env.GITHUB_REPOSITORY}`;
const run = (command, ...args) =>
  execFileSync(command, args, { encoding: "utf8", maxBuffer: 2 ** 28 }).trim();

// The runner has only this one commit. Of those before it the messages are enough, not their files.
// They go into a repository of their own: git 2.56 dies fetching them into the checkout.
const commit = run("git", "rev-parse", "HEAD");
const history = mkdtempSync(path.join(os.tmpdir(), "gallery-history-"));
const git = (...args) => run("git", "-C", history, ...args);
git("init", "-q", "--bare");
git("remote", "add", "origin", run("git", "remote", "get-url", "origin"));
git("fetch", "-q", "--filter=tree:0", "origin", commit);

/** The set of the nearest commit before this one, from the newest page of artifacts that has any. */
function nearestSet() {
  const [, ...before] = git("rev-list", commit).split("\n");
  const earlier = new Set(before);
  for (let page = 1; ; page++) {
    const { artifacts } = JSON.parse(
      run("gh", "api", `${repo}/actions/artifacts?name=gallery-set&per_page=100&page=${page}`),
    );
    if (artifacts.length === 0) return null;
    const [nearest] = artifacts
      .filter(({ expired, workflow_run: { head_sha } }) => !expired && earlier.has(head_sha))
      .map(({ id, workflow_run: { head_sha: sha } }) => {
        return { id, sha, commits: Number(git("rev-list", "--count", `${sha}..${commit}`)) };
      })
      .toSorted((a, b) => a.commits - b.commits);
    if (nearest) return nearest;
  }
}

function summarize(text) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}

const base = nearestSet();
if (!base) {
  const why =
    "Nothing was compared: no commit before this one has a set of pictures that GitHub still keeps.";
  console.log(`::warning title=Pictures::${why}`);
  summarize(why);
  process.exit(0);
}
const theirs = mkdtempSync(path.join(os.tmpdir(), "gallery-set-"));
const zip = path.join(theirs, "set.zip");
writeFileSync(
  zip,
  execFileSync("gh", ["api", `${repo}/actions/artifacts/${base.id}/zip`], { maxBuffer: 2 ** 28 }),
);
run("unzip", "-q", zip, "-d", theirs);

const jobs = Object.keys(VIEWS).flatMap((view) =>
  SURFACE_IDS.flatMap((id) => Object.keys(LOOKS).map((look) => ({ view, look, id }))),
);
const browser = await chromium.launch();
const pictures = [];

async function compare(page, { view, look, id }) {
  const file = path.join(view, look, `${id}.png`);
  // Not drawn: the step that draws them has failed and says so.
  if (!existsSync(path.join(own, file))) return;
  const picture = { id, view, look, state: "new" };
  pictures.push(picture);
  let after = readFileSync(path.join(own, file));
  let before;
  // The sets kept before the line had this are WebP: this picture is worn alike to compare with one.
  // Leave it in for 14 days after that, until the last of them has expired. Without it every page
  // would be new, and the job green with nothing compared.
  const worn = path.join(theirs, view, look, `${id}.webp`);
  if (existsSync(path.join(theirs, file))) before = readFileSync(path.join(theirs, file));
  else if (existsSync(worn)) [before, after] = [readFileSync(worn), await toWebp(page, after)];
  else return;
  const drift = await comparePictures(page, before, after, VIEWS[view].scale);
  // One small change makes faint ripples all over a WebP.
  const limits = { ...limitsFor(view, id), ...(existsSync(worn) && { faint: Infinity }) };
  const over = drift && overLimits(drift, limits);
  picture.state = !drift || over.length > 0 ? "changed" : drift.box ? "slight" : "same";
  if (drift && !drift.box) return;
  picture.shown = [await toWebp(page, before), await toWebp(page, after)];
  if (!drift) {
    picture.place = "another size";
    return;
  }
  const [x, y, width, height] = drift.box;
  const names = over.length > 0 ? over : Object.keys(limits);
  const times = (name) => drift[name] / limits[name];
  const most = names.reduce((a, b) => (times(b) > times(a) ? b : a));
  picture.times = times(most);
  picture.place =
    `${width} × ${height} px at ${x},${y}, ` +
    `${most} ${Number(drift[most].toPrecision(3))} of ${limits[most]} allowed`;
}

try {
  const queue = [...jobs];
  const work = async () => {
    const page = await browser.newPage();
    for (let job = queue.shift(); job; job = queue.shift()) await compare(page, job);
  };
  await Promise.all(Array.from({ length: 4 }, work));
} finally {
  await browser.close();
}

const order = ({ id }) => SURFACE_IDS.indexOf(id);
pictures.sort((a, b) => order(a) - order(b));
const changed = pictures.filter(({ shown }) => shown);
if (changed.length > 0) {
  const image = (webp) =>
    `<img width="49%" src="data:image/webp;base64,${webp.toString("base64")}">`;
  const pair = ({ id, view, look, place, shown }) =>
    `<h2>${id}, ${view} ${look}</h2>\n<p>${place}</p>\n${shown.map(image).join("\n")}`;
  writeFileSync(
    shown,
    `<!doctype html>\n<meta charset="utf-8">\n<title>Before and after</title>\n` +
      `<body style="font-family: sans-serif">\n${changed.map(pair).join("\n")}\n`,
  );
}

const drawn = readdirSync(theirs, { recursive: true })
  .map((file) => path.parse(file))
  .filter(({ ext }) => ext === ".png" || ext === ".webp");
const log = git("log", "--format=%h%x00%s%x00%B%x01", `${base.sha}..${commit}`);
const { red, lines } = report({
  pictures,
  gone: [...new Set(drawn.map(({ name }) => name))].filter((id) => !SURFACE_IDS.includes(id)),
  since: base.sha.slice(0, 10),
  ...namedPages(log, SURFACE_IDS),
});
console.log(lines.join("\n"));
summarize(`\`\`\`\n${lines.join("\n")}\n\`\`\``);
process.exit(red ? 1 : 0);
