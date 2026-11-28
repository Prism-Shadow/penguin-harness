/**
 * Fetch the built-in Benchmark packages at build time for packaging. Content lives in
 * penguin-harness-benchmark/packages; this repository keeps no copy in git. Which commit of that
 * repository is built, and which of its packages ship, is decided by scripts/benchmarks.lock.json
 * (`pnpm bump:benchmarks` rewrites it). --refresh fetches again. PENGUIN_BENCHMARKS_SOURCE can
 * name a local packages/ directory when developing both repositories; the include list still
 * applies to it.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BENCHMARKS_DIR = path.join(ROOT, "node_modules", ".cache", "penguin-benchmarks");
export const LOCK_FILE = path.join(ROOT, "scripts", "benchmarks.lock.json");
/** Records what the cache holds, so a bumped pin or include list refreshes it. */
const STAMP_FILE = ".pin";
const require = createRequire(path.join(ROOT, "packages/core/package.json"));
const { parse } = require("smol-toml");

async function readLock() {
  const lock = JSON.parse(await fs.readFile(LOCK_FILE, "utf8"));
  if (!/^[0-9a-f]{40}$/.test(lock.commit))
    throw new Error(`${LOCK_FILE}: commit must be a full SHA`);
  if (!Array.isArray(lock.include) || lock.include.length === 0)
    throw new Error(`${LOCK_FILE}: include must list at least one package pattern`);
  return lock;
}

/** `*` is the only wildcard; a pattern matches a whole package id. */
function matchesPattern(pattern, name) {
  const escaped = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${escaped.join(".*")}$`).test(name);
}

/**
 * Stages the packages of `packages` whose ids match `include` into `staged`, with a catalog.json
 * of the same set. Fails when a pattern matches nothing, so a renamed or missing package never
 * ships silently as a smaller catalogue.
 */
export async function stageCatalog(packages, staged, include) {
  const available = (await fs.readdir(packages, { withFileTypes: true }))
    .filter(
      (entry) =>
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        existsSync(path.join(packages, entry.name, "benchmark_config.toml")),
    )
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));
  for (const pattern of include) {
    if (!available.some((name) => matchesPattern(pattern, name)))
      throw new Error(`Benchmark include pattern matches no package in ${packages}: ${pattern}`);
  }
  const catalog = [];
  for (const name of available) {
    if (!include.some((pattern) => matchesPattern(pattern, name))) continue;
    const dir = path.join(packages, name);
    const manifest = await fs.readFile(path.join(dir, "benchmark_config.toml"), "utf8");
    const { description_zh: descriptionZh, ...config } = parse(manifest);
    if (config.id !== name) throw new Error(`Benchmark id does not match its directory: ${dir}`);
    const dest = path.join(staged, name);
    await fs.mkdir(dest, { recursive: true });
    await fs.writeFile(path.join(dest, "benchmark_config.toml"), manifest);
    const cases = [];
    for (const item of (await fs.readdir(dir, { withFileTypes: true })).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (!item.isDirectory() || !item.name.startsWith("CASE-")) continue;
      const caseDir = path.join(dir, item.name);
      const statement = await fs.readFile(path.join(caseDir, "statement/README.md"), "utf8");
      const rubric = await fs.readFile(path.join(caseDir, "rubric/README.md"), "utf8");
      for (const [part, text] of [
        ["statement", statement],
        ["rubric", rubric],
      ]) {
        const target = path.join(dest, item.name, part);
        await fs.mkdir(target, { recursive: true });
        await fs.writeFile(path.join(target, "README.md"), text, "utf8");
      }
      const taskConfig = path.join(caseDir, "task_config.toml");
      if (existsSync(taskConfig)) {
        await fs.copyFile(taskConfig, path.join(dest, item.name, "task_config.toml"));
      }
      cases.push({
        id: item.name,
        title: /^#\s+(.+)$/m.exec(statement)?.[1] ?? item.name,
        statement,
        rubric,
      });
    }
    if (cases.length === 0) throw new Error(`Benchmark has no cases: ${dir}`);
    catalog.push({ ...config, ...(descriptionZh === undefined ? {} : { descriptionZh }), cases });
  }
  // The browser gallery consumes the same texts, without importing Node's filesystem loader.
  await fs.writeFile(path.join(staged, "catalog.json"), `${JSON.stringify(catalog, null, 2)}\n`);
  return catalog;
}

/** Fetches exactly `commit`: a shallow, blob-less, sparse checkout of packages/. */
function checkoutPinned(repo, commit, checkout) {
  const git = (...args) => execFileSync("git", args, { stdio: "pipe" });
  git("init", "--quiet", checkout);
  git("-C", checkout, "remote", "add", "origin", repo);
  git("-C", checkout, "sparse-checkout", "set", "packages");
  git("-C", checkout, "fetch", "--quiet", "--depth=1", "--filter=blob:none", "origin", commit);
  git("-C", checkout, "checkout", "--quiet", "FETCH_HEAD");
  return path.join(checkout, "packages");
}

export async function buildBenchmarks({ refresh = false } = {}) {
  const source = process.env.PENGUIN_BENCHMARKS_SOURCE || undefined;
  const lock = await readLock();
  const stamp = `${lock.commit}\n${lock.include.join("\n")}\n`;
  if (!source && !refresh) {
    try {
      await fs.access(path.join(BENCHMARKS_DIR, "catalog.json"));
      if ((await fs.readFile(path.join(BENCHMARKS_DIR, STAMP_FILE), "utf8")) === stamp) return;
    } catch {
      // No cache, or one built from another pin: fetch the pinned commit.
    }
  }
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), "penguin-benchmarks-"));
  try {
    const packages = source
      ? path.resolve(source)
      : checkoutPinned(lock.repo, lock.commit, path.join(temp, "repo"));
    const staged = path.join(temp, "packages");
    await fs.mkdir(staged);
    const catalog = await stageCatalog(packages, staged, lock.include);
    await fs.writeFile(path.join(staged, STAMP_FILE), source ? `source:${packages}\n` : stamp);
    await fs.rm(BENCHMARKS_DIR, { recursive: true, force: true });
    await fs.cp(staged, BENCHMARKS_DIR, { recursive: true });
    console.log(
      `Benchmark packages: ${catalog.length} staged from ${source ?? `${lock.repo} @ ${lock.commit.slice(0, 12)}`}`,
    );
  } finally {
    await fs.rm(temp, { recursive: true, force: true });
  }
}

/** Points the lock at `commit` (default: the repository's main head); nothing else changes. */
export async function bumpPin(commit) {
  const lock = await readLock();
  const resolved =
    commit ??
    execFileSync("git", ["ls-remote", lock.repo, "refs/heads/main"], { encoding: "utf8" }).split(
      /\s/,
    )[0];
  if (!/^[0-9a-f]{40}$/.test(resolved)) throw new Error(`Not a full commit SHA: ${resolved}`);
  const next = { ...lock, commit: resolved, date: new Date().toISOString().slice(0, 10) };
  await fs.writeFile(LOCK_FILE, `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Benchmark pin: ${lock.commit} -> ${resolved}`);
}

/** The core, bundled CLI and desktop carry the files beside their JavaScript bundles. */
export async function stageBenchmarks(dest) {
  await fs.rm(dest, { recursive: true, force: true });
  await fs.cp(BENCHMARKS_DIR, dest, {
    recursive: true,
    filter: (file) => file !== path.join(BENCHMARKS_DIR, "catalog.json"),
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const { values, positionals } = parseArgs({
    options: { refresh: { type: "boolean" }, stage: { type: "string" }, bump: { type: "boolean" } },
    allowPositionals: true,
  });
  if (values.bump) await bumpPin(positionals[0]);
  else if (values.stage) await stageBenchmarks(path.resolve(values.stage));
  else await buildBenchmarks({ refresh: values.refresh });
}
