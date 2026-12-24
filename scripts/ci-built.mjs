#!/usr/bin/env node
/**
 * Keeps what a CI job has built for the jobs after it, in other runs and on other branches too: most
 * pushes change nothing that goes into the packages' build, and each job built it again.
 *
 *   node scripts/ci-built.mjs take <kind>   unpacks a kept build; exits with 1 when there is none
 *   node scripts/ci-built.mjs pack <kind>   packs what this job has built, for actions/upload-artifact
 *
 * `<kind>` is the selection given to scripts/ci-build.mjs, or `web`, the Web App for production.
 *
 * A build is an artifact named after its inputs (`artifactName`): the kind, the variables that change
 * a build, Node, the system, and every file of the commit but those of `NOT_BUILT`. A file nobody
 * thought of is therefore an input. GitHub's cache would not do: a branch can't read what another
 * one cached.
 *
 * Only a build counts that a push to this very repository has made: the runs of pull requests, from
 * forks too, leave their artifacts here as well. No build, one whose origin can't be read, no answer,
 * or a damaged archive: the job builds as it always did, and nobody waits for another job. One line of
 * the log says which it was.
 *
 * The one difference to a build of one's own is the commit that core's dist names as its origin
 * (scripts/build-git-stamp.mjs): it is the one that was built first. So nothing that ships is made
 * from a kept build.
 *
 * Needs `actions: read` for GH_TOKEN. `take` comes before `pnpm install`, which copies the packages'
 * dist into node_modules (injectWorkspacePackages), as it does after each build.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * What no build reads: tests, changelog entries, the other sites and what is written for people and
 * agents. Not packages/docs: the server carries its pages (scripts/docs-bundle.mjs). Proved by
 * building with all of it taken away; prove an addition the same way.
 */
const NOT_BUILT = [
  /^(changelog|docs|\.agents|\.claude)(\/|$)/,
  /^packages\/(desktop|kit-site|landing|ui-gallery)\//,
  // Not those of the libraries, the server and the plugins: the interface tables of the server and the
  // CLI are made of them too (their gen:ifaces), and so are a plugin's docs.
  /^packages\/(?!server\/)[^/]+\/(test|e2e)\//,
  /^library\/[^/]+\/src\/web\/test\//,
  /^scripts\/test\//,
  // The workflows but the one that says how these builds are made.
  /^\.github\/(?!workflows\/kit-checks\.yml$|actions\/setup\/)/,
];
export const isInput = (file) => !NOT_BUILT.some((pattern) => pattern.test(file));

const git = (cwd, ...args) =>
  execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 2 ** 28 });

/** The name of the artifact that holds this commit's build of `kind`. */
export function artifactName(kind, { cwd = process.cwd(), env = process.env } = {}) {
  const hash = createHash("sha256");
  const types = env.PENGUIN_BUILD_JS_ONLY !== "1";
  hash.update(JSON.stringify([kind, types, process.version, process.platform, process.arch]));
  for (const entry of git(cwd, "ls-tree", "-r", "-z", "--full-tree", "HEAD").split("\0"))
    if (entry && isInput(entry.slice(entry.indexOf("\t") + 1))) hash.update(`${entry}\0`);
  const said = kind === "web" ? "web" : types ? "packages-types" : "packages";
  return `built-${said}-${hash.digest("hex").slice(0, 40)}`;
}

/** How a run has to be started whose build is taken or kept. Never by a pull request. */
const EVENTS = ["push", "workflow_dispatch"];

/**
 * The newest of `artifacts` that GitHub still keeps and that a run of `repository` itself has made
 * for a push, with that run. `runOf` asks for a run; whatever can't be read is not taken.
 */
export async function trusted(artifacts, repository, runOf) {
  for (const artifact of artifacts) {
    const { expired, workflow_run: made } = artifact;
    if (expired !== false || !made?.id || made.head_repository_id !== made.repository_id) continue;
    const run = await runOf(made.id);
    if (
      EVENTS.includes(run?.event) &&
      run.repository?.full_name === repository &&
      run.head_repository?.full_name === repository
    )
      return { artifact, run };
  }
  return undefined;
}

async function take(kind) {
  const { GITHUB_API_URL, GITHUB_REPOSITORY, GH_TOKEN } = process.env;
  if (git(".", "status", "--porcelain", "--untracked-files=no") !== "")
    throw new Error("files of the commit are changed here");
  const name = artifactName(kind);
  const ask = async (url, ms) => {
    const answer = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${url}`, {
      headers: { authorization: `Bearer ${GH_TOKEN}`, accept: "application/vnd.github+json" },
      signal: AbortSignal.timeout(ms),
    });
    if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
    return answer;
  };
  const list = await ask(`actions/artifacts?name=${name}&per_page=100`, 20_000);
  const found = await trusted((await list.json()).artifacts, GITHUB_REPOSITORY, async (id) =>
    (await ask(`actions/runs/${id}`, 20_000)).json(),
  );
  if (!found) throw new Error(`none is kept as ${name}`);
  const { artifact, run } = found;
  const dir = mkdtempSync(path.join(tmpdir(), "built-"));
  try {
    const zip = path.join(dir, "built.zip");
    const answer = await ask(`actions/artifacts/${artifact.id}/zip`, 90_000);
    writeFileSync(zip, Buffer.from(await answer.arrayBuffer()));
    execFileSync("unzip", ["-q", zip, "-d", dir]);
    const tar = path.join(dir, "built.tar.zst");
    execFileSync("zstd", ["-tq", tar]);
    execFileSync("tar", ["--zstd", "-xmf", tar]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const mb = (artifact.size_in_bytes / 1e6).toFixed(0);
  console.log(
    `Build of ${kind}: taken from ${run.html_url} (${run.head_branch}, ${run.head_sha?.slice(0, 10)}), ${name}, ${mb} MB.`,
  );
}

/**
 * What a build has left: every file that is not in the commit, outside what `pnpm install` made. A
 * `node_modules` inside a dist is the build's own: the declarations that Workbench pages are checked
 * against lie in one.
 */
export const built = (kind, cwd = process.cwd()) =>
  git(
    cwd,
    "ls-files",
    "--others",
    "-z",
    "-x",
    "node_modules",
    "-x",
    "!**/dist/**/node_modules",
    "-x",
    "test-results",
    "--",
    kind === "web" ? "packages/web" : ".",
  );

function pack(kind) {
  if (!EVENTS.includes(process.env.GITHUB_EVENT_NAME)) return;
  const dir = path.join(
    process.env.RUNNER_TEMP ?? tmpdir(),
    "built",
    kind === "web" ? "web" : "packages",
  );
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, "built.tar.zst");
  execFileSync("tar", ["--null", "-T", "-", "-I", "zstd -T0 -6", "-cf", file], {
    input: built(kind),
  });
  appendFileSync(process.env.GITHUB_OUTPUT, `name=${artifactName(kind)}\nfile=${file}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [, , what, kind] = process.argv;
  if (!kind || !["take", "pack"].includes(what)) {
    console.error("ci-built.mjs take|pack <kind>");
    process.exit(2);
  }
  if (what === "pack") pack(kind);
  else
    await take(kind).catch((error) => {
      console.log(`Build of ${kind}: built here (${error.message}).`);
      process.exitCode = 1;
    });
}
