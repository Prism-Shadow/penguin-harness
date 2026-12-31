#!/usr/bin/env node
// Builds a pnpm selection in dependency order, dependency cycles included: the build step of
// .github/actions/setup and of the CI jobs that build on their own.
//
//   node scripts/ci-build.mjs '<filter>,<filter>,…'             build
//   node scripts/ci-build.mjs --restore '<filter>,<filter>,…'   take from the cache what it has
//   node scripts/ci-build.mjs --prune                           drop from it what this checkout cannot use
//
// With PENGUIN_BUILD_CACHE set, a package whose build is in that directory is not built again
// (scripts/ci-build-cache.mjs), and each package built here is added. `--restore` runs before
// `pnpm install`, which copies the restored files into the packages that import them; a build
// that follows the install then builds what was missing.
//
// The argument is the setup action's `build` input: pnpm --filter selectors, comma separated
// (`@prismshadow/penguin-web^...,!@prismshadow/penguin-ui`).
//
// pnpm orders a recursive run with its graph sequencer: chunks run one after another, the packages
// of a chunk side by side. When no package of the selection is free because the rest form
// dependency cycles, the sequencer puts every cycle it finds into one chunk, a cycle that depends
// on another among them. The workspace has two such cycles (agent-api, session, http, auth, trace,
// model; and machine, project, organization, plugin, which imports the first), so whether
// organization's declarations found http's dist depended on what else the selection held and on
// which build finished first: the narrow selection of a change to a library's web half started
// organization beside http and failed.
//
// Here pnpm resolves the selection, and each cycle of the workspace graph collapses into one build
// job, as does every other package. A job is one pnpm run over its packages, which build side by
// side as a cycle's always did. It starts once every job it depends on has finished, through
// packages the selection leaves out too, with at most as many packages building at once as pnpm's
// own default allows.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

/** The workspace packages a manifest depends on, as pnpm's own graph reads it. */
export function workspaceDependencies(manifest, names) {
  const deps = new Set();
  for (const field of [
    "peerDependencies",
    "devDependencies",
    "optionalDependencies",
    "dependencies",
  ]) {
    for (const [key, spec] of Object.entries(manifest[field] ?? {})) {
      if (typeof spec !== "string" || !spec.startsWith("workspace:")) continue;
      // `workspace:<name>@<range>` is an alias for another workspace package.
      const alias = /^workspace:((?:@[^/@]+\/)?[^@]+)@/.exec(spec)?.[1];
      const name = alias ?? key;
      if (names.has(name) && name !== manifest.name) deps.add(name);
    }
  }
  return [...deps].sort();
}

/**
 * The build jobs of `selected`, in an order where every job comes after the jobs it needs. `graph`
 * maps every workspace package to the packages it depends on. A job holds the selected packages of
 * one cycle (a strongly connected component), or a single package; `needs` lists the indices of
 * the jobs that must finish first, reached directly or through packages outside the selection.
 */
export function buildJobs(graph, selected) {
  // Tarjan's strongly connected components. A component is numbered only after every component
  // it reaches, so ascending numbers are in dependency order.
  const index = new Map();
  const low = new Map();
  const component = new Map();
  const stack = [];
  const onStack = new Set();
  let next = 0;
  let components = 0;
  const connect = (node) => {
    index.set(node, next);
    low.set(node, next);
    next += 1;
    stack.push(node);
    onStack.add(node);
    for (const dep of graph.get(node) ?? []) {
      if (!graph.has(dep)) continue;
      if (!index.has(dep)) {
        connect(dep);
        low.set(node, Math.min(low.get(node), low.get(dep)));
      } else if (onStack.has(dep)) {
        low.set(node, Math.min(low.get(node), index.get(dep)));
      }
    }
    if (low.get(node) !== index.get(node)) return;
    let member;
    do {
      member = stack.pop();
      onStack.delete(member);
      component.set(member, components);
    } while (member !== node);
    components += 1;
  };
  for (const node of [...graph.keys()].sort()) if (!index.has(node)) connect(node);

  const members = Array.from({ length: components }, () => []);
  for (const name of selected) {
    if (!component.has(name)) throw new Error(`${name} is not a workspace package`);
    members[component.get(name)].push(name);
  }
  const dependsOn = Array.from({ length: components }, () => new Set());
  for (const [node, deps] of graph) {
    for (const dep of deps) {
      const [from, to] = [component.get(node), component.get(dep)];
      if (to !== undefined && to !== from) dependsOn[from].add(to);
    }
  }
  // The nearest components with selected packages each component depends on, looking through
  // the components the selection leaves out.
  const nearest = [];
  for (let c = 0; c < components; c += 1) {
    const found = new Set();
    for (const d of dependsOn[c]) {
      if (members[d].length) found.add(d);
      else for (const e of nearest[d]) found.add(e);
    }
    nearest.push(found);
  }
  const jobOf = new Map();
  const jobs = [];
  for (let c = 0; c < components; c += 1) {
    if (!members[c].length) continue;
    jobOf.set(c, jobs.length);
    jobs.push({
      packages: members[c].sort(),
      needs: [...nearest[c]].map((d) => jobOf.get(d)).sort((a, b) => a - b),
    });
  }
  return jobs;
}

/**
 * Runs `jobs` (from buildJobs) with `run(job, width)`, which resolves to an exit status. A job
 * starts once every job it needs has succeeded, while at most `limit` packages build at once; a
 * job of more packages takes up to `limit` of them (its `width`). Of the jobs ready to start, the
 * one with the longest chain of jobs waiting on it goes first. After a failure no further job
 * starts; resolves to the first failing status, or 0.
 */
export function runJobs(jobs, run, limit) {
  // The longest chain of jobs that need each job, itself included. A job's needs come before it.
  const chain = jobs.map(() => 1);
  for (let i = jobs.length - 1; i >= 0; i -= 1) {
    for (const n of jobs[i].needs) chain[n] = Math.max(chain[n], chain[i] + 1);
  }
  const order = jobs.map((_, i) => i).sort((a, b) => chain[b] - chain[a] || a - b);
  return new Promise((settle) => {
    const done = new Set();
    const started = new Set();
    let free = limit;
    let running = 0;
    let failure = 0;
    const pump = () => {
      if (!failure) {
        for (const i of order) {
          const job = jobs[i];
          if (started.has(i) || !job.needs.every((n) => done.has(n))) continue;
          const width = Math.min(job.packages.length, limit);
          // A wide job waits for room rather than being overtaken by every narrower one.
          if (width > free) break;
          started.add(i);
          free -= width;
          running += 1;
          Promise.resolve(run(job, width)).then(
            (status) => finish(i, width, status),
            () => finish(i, width, 1),
          );
        }
      }
      if (running === 0) settle(failure || (done.size === jobs.length ? 0 : 1));
    };
    const finish = (i, width, status) => {
      free += width;
      running -= 1;
      if (status === 0) done.add(i);
      else failure ||= status;
      pump();
    };
    pump();
  });
}

/** pnpm is a .cmd shim on Windows, which Node runs only through a shell; quote what cmd reads. */
const windows = process.platform === "win32";
const forShell = (args) => (windows ? args.map((a) => `"${a}"`) : args);

function pnpm(args, cwd, stdio) {
  return spawn("pnpm", forShell(args), { cwd, shell: windows, stdio });
}

function listProjects(filters, cwd) {
  return new Promise((settle, fail) => {
    const child = pnpm([...filters, "list", "--recursive", "--depth", "-1", "--json"], cwd, [
      "ignore",
      "pipe",
      "inherit",
    ]);
    let out = "";
    child.stdout.setEncoding("utf8").on("data", (chunk) => (out += chunk));
    child.on("error", fail);
    child.on("close", (status) =>
      status === 0
        ? settle(JSON.parse(out).filter((p) => resolve(p.path) !== cwd))
        : fail(new Error(`pnpm list exited with ${status}`)),
    );
  });
}

async function main() {
  const cwd = realpathSync(process.cwd());
  const args = process.argv.slice(2);
  const restoring = args[0] === "--restore";
  if (restoring) args.shift();
  const cache = process.env.PENGUIN_BUILD_CACHE ? resolve(process.env.PENGUIN_BUILD_CACHE) : null;
  if (restoring && cache === null) {
    console.log("No build cache.");
    return;
  }
  // `--prune`: the cache keeps what this checkout can use, of any package.
  const pruning = args[0] === "--prune";
  if (pruning) args[0] = "*";
  const filters = (args[0] ?? "")
    .split(",")
    .map((f) => f.trim())
    .filter(Boolean)
    .flatMap((f) => ["--filter", f]);
  if (filters.length === 0) {
    console.log("No build requested.");
    return;
  }
  // The workspace root is never part of a build, as `pnpm -r` leaves it out (listProjects).
  const workspace = await listProjects([], cwd);
  const names = new Set(workspace.map((p) => p.name));
  const graph = new Map(
    workspace.map((p) => [
      p.name,
      workspaceDependencies(JSON.parse(readFileSync(`${p.path}/package.json`, "utf8")), names),
    ]),
  );
  let selected = (await listProjects(filters, cwd)).map((p) => p.name);
  const dirs = new Map(
    workspace.map((p) => [p.name, relative(cwd, realpathSync(p.path)).replaceAll("\\", "/")]),
  );
  const built = new Set(
    workspace
      .filter((p) => JSON.parse(readFileSync(`${p.path}/package.json`, "utf8")).scripts?.build)
      .map((p) => p.name),
  );
  // Loaded here alone: the planner imports this file from a copy of scripts/ without the packages
  // the cache's module reads.
  const store = cache && (await import("./ci-build-cache.mjs"));
  const keys =
    store &&
    store.buildKeys({ graph, dirs, files: store.checkoutFiles(cwd), salt: store.buildSalt() });
  // The keys whose build is in this checkout, restored or built here: a later build of the same
  // job leaves those packages alone. Under .git, so no cache or artifact carries it elsewhere.
  const presentFile = join(cwd, ".git", "penguin-builds.json");
  const present = new Set(
    cache && existsSync(presentFile) ? JSON.parse(readFileSync(presentFile, "utf8")) : [],
  );
  const nowPresent = (names) => {
    for (const name of names) present.add(keys.get(name));
    writeFileSync(presentFile, JSON.stringify([...present]));
  };
  if (restoring) {
    const restored = selected.filter(
      (name) =>
        built.has(name) &&
        store.restoreBuild({ cwd, cache, dir: dirs.get(name), key: keys.get(name) }),
    );
    nowPresent(restored);
    const missing = selected.filter((name) => built.has(name) && !restored.includes(name));
    console.log(`Restored ${restored.length} builds; ${missing.length} to build.`);
    for (const name of missing) console.log(`  to build: ${name}`);
    return;
  }
  if (pruning) {
    if (store) store.pruneBuilds({ cache, keys: new Set(keys.values()) });
    return;
  }
  if (cache) selected = selected.filter((name) => !present.has(keys.get(name)));
  const jobs = buildJobs(graph, selected);
  // pnpm's own default for a recursive run.
  const limit = Math.min(4, availableParallelism());
  console.log(
    `Building ${selected.length} packages as ${jobs.length} jobs, up to ${limit} packages at a time.`,
  );
  const status = await runJobs(
    jobs,
    (job, width) =>
      new Promise((settle) => {
        console.log(`Build: ${job.packages.join(" ")}`);
        // verify-deps-before-run is off because it wants a TTY it does not have on a runner.
        // --stream prefixes every line with its package, as jobs building at once interleave.
        const child = pnpm(
          [
            "--config.verify-deps-before-run=false",
            "--stream",
            `--workspace-concurrency=${width}`,
            ...job.packages.flatMap((name) => ["--filter", name]),
            "--if-present",
            "build",
          ],
          cwd,
          "inherit",
        );
        child.on("error", () => settle(1));
        child.on("close", (code) => {
          if (code === 0 && cache) {
            const names = job.packages.filter((name) => built.has(name));
            for (const name of names) {
              store.storeBuild({ cwd, cache, dir: dirs.get(name), key: keys.get(name) });
            }
            nowPresent(names);
          }
          settle(code ?? 1);
        });
      }),
    limit,
  );
  if (status !== 0) console.error("Build failed; no further package was started.");
  process.exitCode = status;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
