/**
 * Installing a plugin package into the data root.
 *
 * A plugin has to EXIST on the machine before `plugins.json` naming it means anything, and
 * where it can exist is not free: the installation directory belongs to the installer (the
 * desktop app's is inside the application bundle, and read-only in the places that matter), so
 * the harness owns one of its own — `<root>/plugins/`, an ordinary npm prefix. `npm install`
 * writes the package there, and the loader resolves from there before the installation.
 *
 * npm is the whole implementation on purpose: a plugin is an npm package, its dependencies are
 * npm's problem, and a registry, a proxy or a private scope is then configured the way every
 * other npm consumer on that machine configures it (.npmrc, the ambient environment).
 *
 * Three sources reach the prefix, all through `npm install`: a package name from the registry,
 * a link npm fetches itself (a git repository or a tarball over https), and the files of an
 * uploaded zip. The zip is packed first (`npm pack --ignore-scripts`, so nothing in it runs at
 * pack time) and the tarball installed, which resolves its dependencies the normal way; the
 * tarball is kept in `<prefix>/archives/`, because npm records the install as a `file:`
 * dependency and reconciles the prefix against it on every later install. Installing runs the
 * package's install scripts exactly as installing it from the registry does — the same trust.
 * A fourth arrives through the plugin index: a version published on a github release channel
 * has its release asset downloaded by this server itself — byte progress as it lands (the
 * same numbers the install stream reports), and no absolute window: a slow download runs as
 * long as it keeps moving, and a stalled one (no byte for a while) is cut and the next
 * address tried (installPluginChannel). The bytes are verified against the sha512 the entry
 * pins BEFORE anything installs, and npm then installs the local file — the URL is no longer
 * npm's to fetch, so a tens-of-megabytes asset neither hides its progress nor dies on a
 * timer. What npm actually installed is still checked after the fact (installPluginChannel).
 * npm stays the first source; the channel is where an npm-missing name can still come from.
 *
 * npm is looked for before every operation, and when it is found it does all of it, as above.
 * A machine with no npm at all — the desktop app's server runs under Electron's utilityProcess,
 * with no npm beside it — still installs a package that needs nothing npm does (no dependencies,
 * no install scripts): direct-install.ts fetches, verifies and places it, and records it in the
 * prefix's package.json the way npm would. Which of the two runs is packages.ts's choice.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import { existsSync } from "node:fs";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import path, { relative } from "node:path";
// `which` is CommonJS exporting the function itself (module.exports = which, plus
// which.sync): the default import IS the function, and the sync form is what the
// candidates check uses — a path answer or null, never a thrown ENOENT.
import which from "which";
import { atomicWriteStream } from "@prismshadow/penguin-core/atomic-write";
import type { IndexChannel } from "./registry.js";
import { AddressError, fetchStream, TARBALL_PROGRESS_BYTES } from "./registry-fetch.js";
import { readTarballPackageJson } from "./tarball.js";
import { isInstallCancelled, throwIfCancelled } from "./install-cancel.js";
import { MIRRORED_CONNECT_MS } from "./mirror-fetch.js";
import { runChild } from "./process-tree.js";

/**
 * A registry install's whole npm run (metadata, a small tarball, its dependencies): a
 * generous ceiling on a wedged npm, not on a slow download — a channel's big asset is
 * downloaded by us (see installPluginChannel), where the only limit is whether bytes keep
 * arriving.
 */
const INSTALL_TIMEOUT_MS = 600_000;
/**
 * How long a release-asset download may go without a byte before it counts as stalled: the
 * address is cut and the next one tried. A download that keeps moving has no ceiling at
 * all — a slow link is slow, not dead.
 */
export const ASSET_STALL_MS = 30_000;
/** npm's own per-request window and retries (see `install`). */
const FETCH_TIMEOUT_MS = 60_000;
/**
 * The pre-check's per-request window (see `checkPluginSource`); without npm, each registry
 * address's window for the same question (direct-install.ts checkFromRegistry).
 */
export const CHECK_FETCH_TIMEOUT_MS = 10_000;
/**
 * The pre-check's kill window, a little above its request window. It is what actually bounds a
 * registry that drops packets: npm's fetch timeout does not cover the TCP connect, which the
 * operating system holds for minutes.
 */
const CHECK_TIMEOUT_MS = 12_000;
/**
 * The asset address npm last installed from and whose install verified for each channel URL,
 * tried first next time. Memory, not a speed test: the walk still tries one address at a time
 * in a fixed order, only its start moves. A dead canonical would otherwise cost its window on
 * every install; starting where the last install succeeded returns the common case to one
 * address. Keyed by the channel URL, so two sources' assets never lend each other's start.
 */
const lastGoodAsset = new Map<string, string>();

/** `<root>/plugins`: the npm prefix this deployment installs plugins into. */
export function pluginsPrefix(root: string): string {
  return path.join(root, "plugins");
}

/** `<prefix>/archives`: the tarballs packed from uploaded zips, which the prefix's manifest names. */
export const ARCHIVES_DIR = "archives";
/** Dependency spec prefix distinguishing harness-installed built-ins from operator installs. */
export const BUILTIN_ARCHIVE_PREFIX = `file:${ARCHIVES_DIR}/builtin-`;
/** `<prefix>/.staging`: where an uploaded package is unpacked and packed; emptied after each install. */
export const STAGING_DIR = ".staging";

/** A bare package name, scoped or not — the same rule loader.ts resolves by. */
const PACKAGE_NAME = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
/** Safe version characters for an index channel; rejects path separators and traversal. */
const CHANNEL_VERSION = /^[A-Za-z0-9._+-]+$/;

/**
 * Per-prefix async mutex coordinating archive publication, npm mutations, and archive pruning
 * so concurrent installs or removals never overwrite or prune a live archive. An install's
 * transaction (install-transaction.ts) holds it from its snapshot to its commit or rollback, so
 * no other change to the prefix lands in between and is undone with it; the lock is reentrant
 * within the async context that holds it, so the removal a refused install runs inside its own
 * transaction does not wait on itself. Map and context live on `globalThis`: every bundled copy
 * of this module, and every hot-swapped generation, shares one lock per prefix.
 */
const LOCKS_KEY = Symbol.for("@prismshadow/penguin-library-plugin#prefix-locks");
type LockHolder = {
  [LOCKS_KEY]?: { locks: Map<string, Promise<void>>; held: AsyncLocalStorage<ReadonlySet<string>> };
};
const lockState = ((globalThis as LockHolder)[LOCKS_KEY] ??= {
  locks: new Map<string, Promise<void>>(),
  held: new AsyncLocalStorage<ReadonlySet<string>>(),
});
export async function withPrefixLock<T>(prefix: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(prefix);
  const held = lockState.held.getStore();
  if (held?.has(key) === true) return fn();
  const prefixLocks = lockState.locks;
  const prev = prefixLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const tail = prev.then(() => gate);
  prefixLocks.set(key, tail);
  await prev;
  try {
    return await lockState.held.run(new Set([...(held ?? []), key]), fn);
  } finally {
    release();
    if (prefixLocks.get(key) === tail) {
      prefixLocks.delete(key);
    }
  }
}

export class PluginInstallError extends Error {
  /**
   * Why npm failed, when the failure came from npm: "unavailable" — npm answered that the
   * package (or the requested version of it) does not exist on the registry, the one outcome
   * a published-index channel may stand in for; "unreachable" — the registry (or a proxy on
   * the way) did not answer: refused, unresolved, reset or timed out, including npm killed at
   * its window, or a proxy answered that it could not reach the registry; "missing" — there is
   * no npm on this machine at all; "other" — everything else (a refusing registry, a dependency
   * that will not resolve, a failed lifecycle script), where no fallback is the answer and the
   * failure is reported as is. Undefined on errors that did not come from npm at all. An install
   * made without npm (direct-install.ts) sets it the same way: a name or version the registry
   * does not have is "unavailable".
   */
  reason?: "unavailable" | "unreachable" | "missing" | "other";
  /** The registry address npm named in its failure, when it named one. */
  registry?: string;
  /** npm's own words, when this failure goes on to say what the fallbacks after npm said. */
  npmSaid?: string;
  /** What a fallback after npm said (an offline archive, an index channel), worth the reader's eye. */
  fallback?: string;
  /**
   * The failure came from an install made without npm (direct-install.ts), not from npm: the
   * route then reports it in its own words instead of as npm's.
   */
  withoutNpm?: true;
}

/** A package npm put in the prefix: its name and the version it settled on. */
export interface InstalledPackage {
  name: string;
  version: string | null;
  /**
   * Set by an install from the registry or a release channel made without npm
   * (direct-install.ts): no script of the package ran. The install route reads it for its
   * refusal's wording and keeps it out of its answer.
   */
  withoutNpm?: true;
}

/** The prefix, created with a package.json of its own when it is not there yet. */
export async function ensurePrefix(root: string): Promise<string> {
  const prefix = pluginsPrefix(root);
  await fs.mkdir(prefix, { recursive: true });
  // An npm prefix needs a package.json of its own, or npm walks up and installs into whatever
  // it finds above — for a data root under a checkout, that would be the checkout.
  const manifest = path.join(prefix, "package.json");
  try {
    await fs.access(manifest);
  } catch {
    await fs.writeFile(
      manifest,
      `${JSON.stringify({ name: "penguin-plugins", private: true, version: "0.0.0" }, null, 2)}\n`,
    );
  }
  return prefix;
}

/** What the prefix's package.json depends on: package name → what npm recorded (a range, a link, a `file:` tarball). */
export async function prefixDependencies(prefix: string): Promise<Record<string, string>> {
  try {
    const manifest = JSON.parse(await fs.readFile(path.join(prefix, "package.json"), "utf8")) as {
      dependencies?: Record<string, unknown>;
    };
    return Object.fromEntries(
      Object.entries(manifest.dependencies ?? {}).filter(
        (entry): entry is [string, string] => typeof entry[1] === "string",
      ),
    );
  } catch {
    return {};
  }
}

/** Whether a `<root>/plugins/package.json` dependency spec belongs to a harness-staged built-in. */
export function isBuiltinArchiveSpec(spec: unknown): boolean {
  return typeof spec === "string" && spec.startsWith(BUILTIN_ARCHIVE_PREFIX);
}

/** Whether `name` in `prefix` (`<root>/plugins`) is currently a harness-staged built-in. */
export async function isBuiltinStagedInPrefix(prefix: string, name: string): Promise<boolean> {
  return isBuiltinArchiveSpec((await prefixDependencies(prefix))[name]);
}

/**
 * The registry URL the installer's npm runs are pointed at, set by the Plugin sources
 * settings group (see source-settings.ts). Undefined — the default — passes nothing: npm's
 * own configuration (its .npmrc chain, the ambient environment) answers, exactly as before
 * the group existed. Set, it rides every npm run of the installer as `--registry`, which
 * overrides that chain for the plugins' installs without touching how npm is configured on
 * the machine.
 */
let npmRegistry: string | undefined = undefined;

/** The settings group sets (or clears) the registry the installer's npm runs are pointed at. */
export function setNpmRegistry(url: string | undefined): void {
  npmRegistry = url;
}

/** The registry the installer's npm runs are pointed at, or null when npm's own configuration answers. */
export function currentNpmRegistry(): string | null {
  return npmRegistry ?? process.env.npm_config_registry ?? null;
}

/** The registry the settings group names; undefined when it names none (npm's own configuration answers). */
export function configuredNpmRegistry(): string | undefined {
  return npmRegistry;
}

/**
 * How to run npm, resolved once found: an ordered list of spawnable commands, built by
 * asking the file system what is really here rather than assuming where npm lives. The shape
 * mirrors cross-spawn's (the resolver every npm-spawning tool sits on): locate first, spawn
 * second, and never guess an extension or a layout.
 *
 * 1. The npm SHIPPED beside this interpreter. Node's official distribution carries npm in a
 *    fixed layout (`<execPath dir>/../lib/node_modules/npm` on POSIX, `<execPath dir>/node_modules/npm`
 *    on Windows — node.exe sits at the archive root), and the layout survives every
 *    distribution that unpacks the dist unchanged: the platform packages and Docker images,
 *    and the version managers, whose PATH shims are links into exactly this tree. Probed,
 *    not assumed. Running the CLI through node itself avoids every batch-file question.
 * 2. Whatever `npm` this machine puts on PATH — the way every other npm consumer here
 *    resolves it. Debian splits npm out of its node package, so the layout above can be
 *    absent on a machine that has npm; the PATH form covers it. Located with `which`, the
 *    resolver cross-spawn itself sits on: it walks PATH under PATHEXT on Windows (npm.cmd
 *    on node-installed machines, npm.exe under scoop) and checks executability on POSIX —
 *    the quirks a hand-rolled scan forgets, settled once in a package every resolver here
 *    already trusts. The command itself stays the plain `npm` name, which the system then
 *    resolves the same way it would for any other consumer.
 *
 * A candidate is offered only when its file is proven present, so a failed install never
 * reads as "npm is missing" when npm ran and failed: a broken npm surfaces through the
 * install's own error, in npm's own words. Nothing here runs a probe install — existence is
 * checkable without starting a process, and `npm --version` would prove nothing the check
 * does not.
 */

export interface NpmCommand {
  /** What this candidate is, in the error shown when nothing is found. */
  label: string;
  /** The spawn executable and the args every install command is appended to. */
  file: string;
  argv: readonly string[];
  /** True when `file` is a Windows batch shim that must be wrapped in escaped `cmd.exe /d /s /c`. */
  useCmdShim?: boolean;
}

const WIN_CMD_META = /[()%!^"<>&|]/g;

/** Escapes `cmd.exe` metacharacters with `^`. */
function escapeWinCmdMeta(value: string): string {
  return value.replace(WIN_CMD_META, "^$&");
}

/**
 * Quotes one argument for a `.cmd` shim invoked via `cmd.exe /d /s /c` with
 * `windowsVerbatimArguments: true` (matching cross-spawn): MSVC quote rules first, then
 * double-escaping cmd metacharacters so both the outer `cmd.exe` and the batch shim's `%*`
 * pass `^`, `>`, `<`, `|`, `&`, `%`, and `"` verbatim to Node.
 */
export function escapeWinCmdArg(arg: string): string {
  const quoted = `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, "$1$1")}"`;
  return escapeWinCmdMeta(escapeWinCmdMeta(quoted));
}

/**
 * Resolves a Windows PATH `npm` match to the safest direct executable:
 * 1. Sibling `node.exe` + `node_modules\npm\bin\npm-cli.js` (standard Node.js install — no shell).
 * 2. Direct `.exe`/`.com` binary (e.g. Scoop or Volta shims — no shell).
 * 3. Batch shim fallback via `cmd.exe /d /s /c` with verbatim escaped arguments.
 */
export function resolveWindowsPathNpm(
  onPath: string,
  fileExists: (target: string) => boolean = existsSync,
): NpmCommand {
  const dir = path.win32.dirname(onPath);
  const siblingNode = path.win32.join(dir, "node.exe");
  const siblingCli = path.win32.join(dir, "node_modules", "npm", "bin", "npm-cli.js");
  if (fileExists(siblingNode) && fileExists(siblingCli)) {
    return {
      label: `npm on PATH (${onPath})`,
      file: siblingNode,
      argv: [siblingCli],
    };
  }
  if (/\.(?:exe|com)$/i.test(onPath)) {
    return {
      label: `npm on PATH (${onPath})`,
      file: onPath,
      argv: [],
    };
  }
  return {
    label: `npm on PATH (${onPath})`,
    file: "npm",
    argv: [],
    useCmdShim: true,
  };
}

/** Builds the final spawn executable, argv, and verbatim flag for one npm invocation. */
export function buildNpmSpawn(
  command: NpmCommand,
  args: readonly string[],
  comSpec: string = process.env.ComSpec || "cmd.exe",
): { file: string; argv: string[]; windowsVerbatimArguments: boolean } {
  if (command.useCmdShim === true) {
    const cmdLine = [
      escapeWinCmdMeta(command.file),
      ...command.argv.map(escapeWinCmdArg),
      ...args.map(escapeWinCmdArg),
    ].join(" ");
    return {
      file: comSpec,
      argv: ["/d", "/s", "/c", `"${cmdLine}"`],
      windowsVerbatimArguments: true,
    };
  }
  return {
    file: command.file,
    argv: [...command.argv, ...args],
    windowsVerbatimArguments: false,
  };
}

const npmCandidates = (): { candidates: readonly NpmCommand[]; notes: readonly string[] } => {
  // The layout the official dist unpacks to, relative to the running interpreter.
  const bundled = path.join(
    path.dirname(process.execPath),
    ...(process.platform === "win32"
      ? (["node_modules", "npm", "bin", "npm-cli.js"] as const)
      : (["..", "lib", "node_modules", "npm", "bin", "npm-cli.js"] as const)),
  );
  const candidates: NpmCommand[] = [];
  const notes: string[] = [];
  if (existsSync(bundled)) {
    // node itself runs the CLI: no batch file, no shell, every platform.
    candidates.push({
      label: `the npm beside this node (${bundled})`,
      file: process.execPath,
      argv: [bundled],
    });
  } else {
    notes.push(`no npm beside this node (${bundled})`);
  }
  const onPath = which.sync("npm", { nothrow: true });
  if (onPath !== null) {
    candidates.push(
      process.platform === "win32"
        ? resolveWindowsPathNpm(onPath)
        : { label: `npm on PATH (${onPath})`, file: "npm", argv: [] },
    );
  } else {
    notes.push("no npm on PATH");
  }
  return { candidates, notes };
};

/**
 * The npm found, kept once found: the chosen npm does not move under a running process. A
 * search that found none is not kept — it costs two existence checks, and npm installed after
 * the process started (into a directory already on its PATH) is then found by the next
 * operation without a restart.
 */
let npmCommandCache: NpmCommand | null = null;

/** Where npm was looked for and not found, as the sentences an error names. */
export type NpmSearch = { found: true } | { found: false; notes: readonly string[] };

/** Whether this machine has npm now (see npmCandidates), and where it was looked for if not. */
export function locateNpm(): NpmSearch {
  if (npmCommandCache !== null) return { found: true };
  const { candidates, notes } = npmCandidates();
  const [candidate] = candidates;
  if (candidate === undefined) return { found: false, notes };
  npmCommandCache = candidate;
  return { found: true };
}

function npmCommand(): NpmCommand {
  const search = locateNpm();
  if (!search.found) {
    const missing = new PluginInstallError(
      `npm, which this install needs, is not on this machine (${search.notes.join("; ")}). Install Node.js, which includes npm (https://nodejs.org), then restart PenguinHarness so it finds npm.`,
    );
    missing.reason = "missing";
    throw missing;
  }
  return npmCommandCache!;
}

/**
 * One npm run in the prefix: its stdout, or a PluginInstallError in npm's own words. The
 * installer's functions take it as a parameter so a caller can stand in for npm; `npm` below
 * is the real one.
 */
export type NpmRun = (
  prefix: string,
  args: readonly string[],
  cwd?: string,
  window?: number,
) => Promise<string>;

export async function npm(
  prefix: string,
  args: readonly string[],
  cwd = prefix,
  window = INSTALL_TIMEOUT_MS,
): Promise<string> {
  const spec = buildNpmSpawn(npmCommand(), args);
  try {
    // Stopped with its scripts when the install it runs for is cancelled (process-tree.ts).
    const { stdout } = await runChild(spec.file, spec.argv, {
      cwd,
      timeout: window,
      maxBuffer: 8 * 1024 * 1024,
      env: process.env,
      windowsVerbatimArguments: spec.windowsVerbatimArguments,
    });
    return stdout;
  } catch (err) {
    if (isInstallCancelled(err)) throw err;
    const error = err as Error & { code?: string; stderr?: string; killed?: boolean };
    const killed = error.killed === true && window > 0;
    const failure = new PluginInstallError(
      killed
        ? `npm did not finish within ${Math.round(window / 1000)} s`
        : npmReason(error.stderr, error),
    );
    failure.reason = killed ? "unreachable" : npmFailureKind(error.stderr);
    const registry = npmRegistryNamed(error.stderr);
    if (registry !== undefined) failure.registry = registry;
    throw failure;
  }
}

/** The registry origin npm named in its failure (`GET https://host/...`), if it named one. */
export function npmRegistryNamed(stderr: string | undefined): string | undefined {
  const url = /\b(?:GET|PUT|POST)\s+(https?:\/\/[^\s/]+)/.exec(stderr ?? "")?.[1];
  return url;
}

/**
 * Which bucket a failed npm run falls in, from its stderr's `code E<NAME>` lines: E404 (the
 * package or the requested version is not on the registry) and ETARGET (no version matches
 * the requested range) are the outcomes a published-index channel may stand in for —
 * "unavailable". Everything else — a refusing registry, a dependency that will not resolve,
 * a failed lifecycle script — is "other", and stays a failure. This reads the raw stderr, so
 * it runs before npmReason strips the `code E404` line the answer lives on.
 */
export function npmFailureKind(
  stderr: string | undefined,
): "unavailable" | "unreachable" | "other" {
  const text = stderr ?? "";
  if (/npm (?:error|ERR!) code (E404|ETARGET)\b/m.test(text)) return "unavailable";
  // What a registry that cannot be reached looks like to npm: the connection refused, reset or
  // timed out, the name unresolved, or the fetch timed out (`--fetch-timeout`) — or an http(s)
  // proxy on the way answering 502 or 504 because it could not reach the registry either.
  if (
    /npm (?:error|ERR!) (?:code|errno) (ETIMEDOUT|ECONNREFUSED|ECONNRESET|ENOTFOUND|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ERR_SOCKET_TIMEOUT|EPROXY|E502|E504)\b/m.test(
      text,
    ) ||
    /network (?:request|timeout) .*(?:failed|timed out)|ERR_SOCKET_TIMEOUT/m.test(text)
  ) {
    return "unreachable";
  }
  return "other";
}

// `--install-links=false` on EVERY install: it is what makes npm reify a `file:` directory
// dependency as a symlink to the author's directory instead of a copy (npm 7+ defaults the
// other way). Every install carries the flag — a plain install that dropped it would silently
// replace an existing link with a frozen copy — and no config file is relied on: the same
// command behaves the same whatever npm version ships with the runtime.
// `--fetch-timeout` and `--fetch-retries` bound how long one registry that does not answer can
// hold an install: npm's own defaults (five minutes, two retries) outlast the install's window,
// so a dead registry would read as npm killed rather than as the registry not answering.
const install = (prefix: string, spec: string, run: NpmRun = npm, registry = npmRegistry) =>
  run(prefix, [
    ...(registry !== undefined ? [`--registry=${registry}`] : []),
    "install",
    "--no-audit",
    "--no-fund",
    "--omit=dev",
    "--install-links=false",
    `--fetch-timeout=${FETCH_TIMEOUT_MS}`,
    "--fetch-retries=1",
    "--",
    spec,
  ]);

/**
 * Asks the registry whether it has a version of a name (`name`, `name@range`) before that name
 * is installed: `npm view`, so npm's own configuration, the `--registry` the install passes and
 * any proxy apply exactly as they will to the install. The answer is bounded by a short window
 * (CHECK_TIMEOUT_MS) and no retry, so a registry that does not answer, or does not have the
 * name, fails within seconds rather than within the install's window; one that has it hands
 * over to the install, whose tarballs may legitimately take longer. A failure is npm's, with
 * npm's reason (npmFailureKind).
 */
export async function checkPluginSource(
  root: string,
  spec: string,
  run: NpmRun = npm,
  fallback?: (prefix: string, failedRegistry?: string) => Promise<string | undefined>,
): Promise<string | void> {
  const prefix = await ensurePrefix(root);
  const view = (registry: string | undefined, timeout: number) =>
    run(
      prefix,
      [
        ...(registry !== undefined ? [`--registry=${registry}`] : []),
        "view",
        "--json",
        `--fetch-timeout=${timeout}`,
        "--fetch-retries=0",
        "--",
        spec,
        "version",
      ],
      prefix,
      timeout + (CHECK_TIMEOUT_MS - CHECK_FETCH_TIMEOUT_MS),
    );
  try {
    await view(npmRegistry, fallback ? MIRRORED_CONNECT_MS : CHECK_FETCH_TIMEOUT_MS);
  } catch (err) {
    if (!fallback || !(err instanceof PluginInstallError) || err.reason !== "unreachable")
      throw err;
    throwIfCancelled();
    const mirror = await fallback(prefix, err.registry);
    if (!mirror) throw err;
    throwIfCancelled();
    await view(mirror, CHECK_FETCH_TIMEOUT_MS);
    return mirror;
  }
}

/**
 * Installs (or upgrades) one package into the root's plugin prefix. Returns the version npm
 * settled on, so the caller can report what it actually got rather than what was asked for.
 */
export async function installPluginPackage(
  root: string,
  specifier: string,
  run: NpmRun = npm,
): Promise<string | null> {
  const prefix = await ensurePrefix(root);
  await install(prefix, specifier, run);
  const name = packageName(specifier);
  return name === null ? null : readInstalledVersion(prefix, name);
}

/**
 * Installs a package by name (`name`, `name@range`) or by a link npm fetches (a git repository,
 * a tarball), and answers which package that was. A link names no package until npm has read
 * it, so its name is the dependency the install added to — or changed in — the prefix's
 * package.json; a link installed again changes nothing there, and is then found by what npm
 * recorded for it. The caller has validated the source; this only runs npm on it.
 */
export async function installPluginSource(
  root: string,
  source: string,
  run: NpmRun = npm,
  registry?: string,
): Promise<InstalledPackage> {
  const prefix = await ensurePrefix(root);
  const before = await prefixDependencies(prefix);
  await install(prefix, source, run, registry);
  const after = await prefixDependencies(prefix);
  const name = source.includes(":")
    ? (changedDependency(before, after) ?? recordedFor(source, after))
    : packageName(source);
  if (name === null) {
    throw new PluginInstallError(`could not tell which package ${source} installed`);
  }
  await pruneArchives(prefix);
  return { name, version: await readInstalledVersion(prefix, name) };
}

/** The one dependency that is new or recorded differently after an install; null when there is not exactly one. */
function changedDependency(
  before: Readonly<Record<string, string>>,
  after: Readonly<Record<string, string>>,
): string | null {
  const changed = Object.keys(after).filter((name) => before[name] !== after[name]);
  return changed.length === 1 ? changed[0]! : null;
}

/**
 * The dependency npm recorded a link as: the link itself, or — for a GitHub repository, which
 * npm records in its shorthand — `github:<owner>/<repo>[#ref]`.
 */
function recordedFor(source: string, deps: Readonly<Record<string, string>>): string | null {
  const github = /^(?:git\+)?https:\/\/github\.com\/([^/]+)\/([^/#]+?)(?:\.git)?\/?(#.+)?$/.exec(
    source,
  );
  const forms = new Set([
    source,
    ...(github ? [`github:${github[1]}/${github[2]}${github[3] ?? ""}`] : []),
  ]);
  const found = Object.keys(deps).filter((name) => forms.has(deps[name]!));
  return found.length === 1 ? found[0]! : null;
}

/**
 * Installs the files of an unpacked package directory (relative POSIX path → bytes; checked by
 * the caller: a package.json at the top, no path leaving the directory). They are written to
 * a staging directory under the prefix, packed with `npm pack --ignore-scripts` into
 * `<prefix>/archives/`, and the tarball installed; the staging directory goes either way, and a
 * tarball no install names any more goes with it.
 */
export async function installPluginFiles(
  root: string,
  files: ReadonlyMap<string, Uint8Array>,
  run: NpmRun = npm,
): Promise<InstalledPackage> {
  const prefix = await ensurePrefix(root);
  const staging = path.join(prefix, STAGING_DIR, randomUUID());
  const dir = path.join(staging, "package");
  try {
    for (const [rel, bytes] of files) {
      const file = path.join(dir, ...rel.split("/"));
      if (!file.startsWith(dir + path.sep)) {
        throw new PluginInstallError(`a file of the package leaves its directory: ${rel}`);
      }
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, bytes);
    }
    return await withPrefixLock(prefix, async () => {
      const archives = path.join(prefix, ARCHIVES_DIR);
      await fs.mkdir(archives, { recursive: true });
      const packed = await run(
        prefix,
        ["pack", "--ignore-scripts", "--json", "--pack-destination", archives],
        dir,
      );
      // Named relative to the prefix, so npm records `file:archives/<tarball>` whatever the data
      // root's path goes through: given an absolute path, npm records it relative to the prefix's
      // real path, which climbs to the filesystem root wherever a symlink sits on the way (macOS's
      // temp directory, a data root on a linked disk).
      await install(prefix, `./${ARCHIVES_DIR}/${packedFileName(packed)}`, run);
      const name = await readPackageName(path.join(dir, "package.json"));
      await pruneArchivesUnlocked(prefix);
      return { name, version: await readInstalledVersion(prefix, name) };
    });
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
  }
}

/**
 * Installs a package tarball already on this machine — an offline archive the build carried
 * (plugin/offline-archives.ts), verified by the caller — the way an uploaded zip's tarball is
 * installed: copied into `<prefix>/archives/` and installed from there, so npm records it as a
 * `file:archives/<tarball>` dependency it can reconcile on every later install.
 */
export async function installPluginTarball(
  root: string,
  file: string,
  name: string,
  run: NpmRun = npm,
): Promise<InstalledPackage> {
  const prefix = await ensurePrefix(root);
  return withPrefixLock(prefix, async () => {
    const archives = path.join(prefix, ARCHIVES_DIR);
    await fs.mkdir(archives, { recursive: true });
    const base = path.basename(file);
    await fs.copyFile(file, path.join(archives, base));
    await install(prefix, `./${ARCHIVES_DIR}/${base}`, run);
    await pruneArchivesUnlocked(prefix);
    return { name, version: await readInstalledVersion(prefix, name) };
  });
}

/** Packs a package directory into `into` as `npm publish` would (`npm pack --ignore-scripts`); answers the tarball's path. */
export async function packPackageDirectory(dir: string, into: string): Promise<string> {
  const packed = await npm(
    into,
    ["pack", "--ignore-scripts", "--json", "--pack-destination", into],
    dir,
    60_000,
  );
  return path.join(into, packedFileName(packed));
}

/**
 * The tarball `npm pack --json` wrote, from its report on stdout: `[{ filename }]` through
 * npm 11, `{ "<name>": { filename } }` from npm 12 on. Exported for tests: the shape follows
 * whichever npm the machine has.
 */
export function packedFileName(stdout: string): string {
  let parsed: unknown;
  try {
    // npm prints its JSON after any notices a lifecycle could not suppress; the report opens a
    // line of its own and runs to the end.
    parsed = JSON.parse(stdout.slice(stdout.search(/^[[{]/m)));
  } catch {
    throw new PluginInstallError("npm pack did not report the tarball it wrote");
  }
  // One package was packed: the array's one entry, or the object's one value.
  const reports: unknown[] = Array.isArray(parsed)
    ? parsed
    : typeof parsed === "object" && parsed !== null
      ? Object.values(parsed)
      : [];
  const file = reports[0] as { filename?: unknown } | undefined;
  if (typeof file?.filename !== "string" || path.basename(file.filename) !== file.filename) {
    throw new PluginInstallError("npm pack did not report the tarball it wrote");
  }
  return file.filename;
}

/**
 * Links a local package directory into the prefix the way npm itself does it: `npm install
 * file:<dir>` records the directory as a `file:` dependency in the prefix's package.json and
 * reifies it as a symlink to the author's directory (every install runs with
 * `--install-links=false` — see `install`). Nothing here is penguin's own record — the
 * manifest entry IS the link table (the route reads it back as one), npm keeps the symlink
 * and the entry in step through its own re-entry, and `npm uninstall <name>` takes a link out
 * the same way it takes any package out. The link is npm's, so are its semantics.
 *
 * The directory is vetted before npm is asked: its package.json must be readable and carry a
 * name npm accepts (the same rule the loader resolves by). An existing dependency under the
 * same name that is not itself this kind of link refuses unless `overwrite` — replacing an
 * installed package with a link is the operator's to confirm, the way a replacing install is.
 */
export async function linkPluginDirectory(
  root: string,
  dir: string,
  overwrite = false,
): Promise<InstalledPackage> {
  const prefix = await ensurePrefix(root);
  const real = await fs.realpath(dir);
  const name = await (async () => {
    try {
      return await readPackageName(path.join(real, "package.json"));
    } catch (err) {
      throw new PluginInstallError(
        `${dir} is not a plugin package (its package.json could not be read: ${err instanceof Error ? err.message : String(err)})`,
      );
    }
  })();
  if (!PACKAGE_NAME.test(name)) {
    throw new PluginInstallError(`'${name}' is not a package name npm would accept`);
  }
  const existing = (await prefixDependencies(prefix))[name];
  if (existing !== undefined && !existing.startsWith("link:") && !overwrite) {
    throw new PluginInstallError(
      `${name} is installed in the prefix at ${existing}; pass --overwrite to replace it with a link.`,
    );
  }
  // Named relative to the prefix's REAL path — npm resolves a `file:` spec against the real
  // prefix, and the two diverge wherever a symlink sits on the way to the data root (macOS's
  // temp directory is /var/folders over a /private/var/folders real body; npm failing to open
  // the directory there is "syscall open", with the reason line never naming the path). npm
  // then records the entry relative to that same real path (see installPluginFiles, whose
  // tarball install is recorded the same way).
  const realPrefix = await fs.realpath(prefix).catch(() => prefix);
  await install(prefix, `file:${relative(realPrefix, real)}`);
  return { name, version: await readInstalledVersion(prefix, name) };
}

/**
 * The prefix's link table, as npm itself keeps it: every `file:` dependency whose spec names
 * a DIRECTORY (a `file:` naming a tarball under archives/ is an uploaded zip's install, not a
 * link) and whose node_modules entry exists — lstat it, not the directory it names: a dangling
 * link (the author's directory deleted) stays in the table and the page reports its fault. A
 * symlink lstats as a symlink (isDirectory is false on it), so both count. Specs are resolved
 * against the prefix's real path, the one npm records them relative to (see
 * linkPluginDirectory): on macOS the logical path and the real one diverge through the temp
 * directory's symlink, and only the real path walks back to the author's directory.
 */
export async function linkedPackages(prefix: string): Promise<Map<string, string>> {
  const table = new Map<string, string>();
  const realPrefix = await fs.realpath(prefix).catch(() => prefix);
  for (const [name, spec] of Object.entries(await prefixDependencies(prefix))) {
    if (!spec.startsWith("file:")) continue;
    const dir = path.resolve(realPrefix, spec.slice("file:".length));
    if (/\.tgz$|\.tar\.gz$/.test(dir)) continue;
    const st = await fs.lstat(installedPackageDir(prefix, name)).catch(() => null);
    if (st?.isDirectory() || st?.isSymbolicLink()) table.set(name, dir);
  }
  return table;
}

async function readPackageName(manifest: string): Promise<string> {
  const name = (JSON.parse(await fs.readFile(manifest, "utf8")) as { name?: unknown }).name;
  if (typeof name !== "string") throw new PluginInstallError("the package carries no name");
  return name;
}

/**
 * Deletes the tarballs in `<prefix>/archives/` that no dependency of the prefix names any more
 * — the previous version's after a replacement, a removed package's after an uninstall.
 */
async function pruneArchivesUnlocked(prefix: string): Promise<void> {
  const archives = path.join(prefix, ARCHIVES_DIR);
  let names: string[];
  try {
    names = await fs.readdir(archives);
  } catch {
    return;
  }
  const named = new Set(
    Object.values(await prefixDependencies(prefix))
      .filter((spec) => spec.startsWith("file:"))
      .map((spec) => path.basename(spec.slice("file:".length))),
  );
  for (const name of names) {
    if (!named.has(name)) await fs.rm(path.join(archives, name), { force: true });
  }
}

export async function pruneArchives(prefix: string): Promise<void> {
  return withPrefixLock(prefix, () => pruneArchivesUnlocked(prefix));
}

/**
 * Removes a package from the prefix. Through `npm uninstall`, not an rm of its directory:
 * `npm install` records the package in the prefix's own package.json, and a directory
 * removed behind npm's back comes back on the next install of anything else, when npm
 * reconciles the tree with that manifest. A specifier that was never installed is not an
 * error, and a prefix that was never created has nothing to uninstall from.
 */
export async function removePluginPackage(
  root: string,
  specifier: string,
  run: NpmRun = npm,
): Promise<void> {
  const prefix = pluginsPrefix(root);
  const name = packageName(specifier);
  if (name === null) return;
  await withPrefixLock(prefix, async () => {
    try {
      await fs.access(path.join(prefix, "package.json"));
    } catch {
      return;
    }
    await run(prefix, ["uninstall", "--no-audit", "--no-fund", "--", name]);
    await pruneArchivesUnlocked(prefix);
  });
}

/** The bare or scoped name of a specifier, without any version range; null for a non-name. */
export function packageName(specifier: string): string | null {
  const at = specifier.lastIndexOf("@");
  const name = at > 0 ? specifier.slice(0, at) : specifier;
  if (name === "" || name.includes("..") || path.isAbsolute(name)) return null;
  return name;
}

/** `<prefix>/node_modules/<name>` for a bare or scoped name. */
export function installedPackageDir(prefix: string, name: string): string {
  return path.join(prefix, "node_modules", ...name.split("/"));
}

/** The version of a package in the prefix, or null when it is not there. */
export async function readInstalledVersion(prefix: string, name: string): Promise<string | null> {
  try {
    const raw = JSON.parse(
      await fs.readFile(path.join(installedPackageDir(prefix, name), "package.json"), "utf8"),
    ) as { version?: unknown };
    return typeof raw.version === "string" ? raw.version : null;
  } catch {
    return null;
  }
}

/**
 * The lines npm logs below its error level, by the level npm prefixes each line with: `warn`
 * and `notice`, and the `http`, `info`, `verbose`, `silly` and `timing` lines a raised loglevel
 * adds (npm 8 and older wrote `WARN`, `verb` and `sill`). They come first when they come at
 * all (a key npm does not know in an .npmrc warns on every run) and never say why a run failed.
 */
const NPM_BELOW_ERROR = /^npm (?:warn|WARN|notice|http|info|verb|verbose|sill|silly|timing)\b/;

/**
 * The line of npm's stderr worth showing. npm ends every failure with "A complete log of this
 * run can be found in …", so the last line is the one line that never says anything; the
 * reason is the first `npm error` line that is not that pointer, not a bare code, and not the
 * empty continuation lines npm pads the block with. Lines logged below the error level are
 * passed over; one of them is shown only when npm printed nothing else.
 */
function npmReason(stderr: string | undefined, err: Error): string {
  const lines = (stderr ?? "").split("\n");
  const first = (from: readonly string[]) =>
    from
      .map((l) => l.replace(/^npm (error|ERR!)\s*/, "").trim())
      .find((l) => l.length > 8 && !/^A complete log/.test(l) && !/^code [A-Z0-9]+$/.test(l));
  return first(lines.filter((l) => !NPM_BELOW_ERROR.test(l))) ?? first(lines) ?? err.message;
}

/**
 * The per-address timeout the channel install's npm runs carry. The walk still tries one
 * address at a time in a fixed order, only its start moves: the sticky start (the address
 * that last installed and verified) goes first, the URL the index published and this
 * source's CDN mirrors follow in their configured order, and a dead start hands the walk
 * back to that order within the same install. Each address's npm run carries its own
 * timeout, so a dead one costs one window, not a hang. All of them failed: the error names
 * the addresses that were tried and the failure it ended on.
 */

/** The prefix's package-lock.json, the record npm keeps of what it actually installed. */
interface LockEntry {
  version?: unknown;
  dependencies?: Record<string, string>;
  resolved?: unknown;
  integrity?: unknown;
}

/** The prefix's package-lock.json, whole; null when npm has written none (never run here). */
async function readLockfile(prefix: string): Promise<Record<string, LockEntry> | null> {
  try {
    const lock = JSON.parse(await fs.readFile(path.join(prefix, "package-lock.json"), "utf8")) as {
      packages?: Record<string, LockEntry>;
    };
    return lock.packages ?? null;
  } catch {
    return null;
  }
}

/** Direct installs can leave npm's previous lock behind. Never borrow its digest for a different spec or version. */
export async function installedPluginEntries(root: string, names: readonly string[]) {
  const prefix = pluginsPrefix(root);
  const [deps, lock] = await Promise.all([prefixDependencies(prefix), readLockfile(prefix)]);
  return Promise.all(
    names.map(async (name) => {
      const version = PACKAGE_NAME.test(name)
        ? ((await readInstalledVersion(prefix, name)) ?? "")
        : "";
      const entry = lock?.[`node_modules/${name}`];
      const integrity =
        version &&
        deps[name] &&
        deps[name] === lock?.[""]?.dependencies?.[name] &&
        entry?.version === version &&
        typeof entry.integrity === "string"
          ? entry.integrity
          : "";
      return { name, version, integrity };
    }),
  );
}

/**
 * What npm actually installed for a spec, as its lockfile records it: the `integrity` of the
 * entry whose `resolved` names the given URL, plus the name and version the installed
 * package declares. An entry npm recorded under another shape (a `file:` tarball, a git
 * link) answers null, as does a prefix whose lockfile does not name the URL at all.
 */
async function installedRecord(
  prefix: string,
  url: string,
): Promise<{ integrity: string; name: string; version: string } | null> {
  const lock = await readLockfile(prefix);
  if (lock === null) return null;
  const found = Object.entries(lock).find(([, pkg]) => pkg.resolved === url);
  if (found === undefined || typeof found[1].integrity !== "string") return null;
  // The installed package's own manifest names what landed on disk; without it there is
  // nothing to check the entry against.
  try {
    const manifest = JSON.parse(
      await fs.readFile(path.join(prefix, found[0], "package.json"), "utf8"),
    ) as { name?: unknown; version?: unknown };
    if (typeof manifest.name !== "string" || typeof manifest.version !== "string") return null;
    return { integrity: found[1].integrity, name: manifest.name, version: manifest.version };
  } catch {
    return null;
  }
}

/** Whether two integrity digests agree, compared the way a hash check compares. */
export function sameDigest(actual: string, expected: string): boolean {
  return (
    actual.length === expected.length && timingSafeEqual(Buffer.from(actual), Buffer.from(expected))
  );
}

/**
 * Content-addressed tarball name under `<prefix>/archives/` derived solely from the pinned
 * sha512 digest: immutable, contained (never interpolates index metadata into filesystem paths),
 * and collision-free across scoped/unscoped package names.
 */
export function assetFileName(expectedDigest: string): string {
  const hex = Buffer.from(expectedDigest, "base64").toString("hex");
  return `sha512-${hex.slice(0, 32)}.tgz`;
}

/** The package npm put under the prefix for a name, as its own manifest declares it; null when it is not there. */
async function installedManifest(
  prefix: string,
  name: string,
): Promise<{ name: string; version: string } | null> {
  try {
    const manifest = JSON.parse(
      await fs.readFile(path.join(installedPackageDir(prefix, name), "package.json"), "utf8"),
    ) as { name?: unknown; version?: unknown };
    if (typeof manifest.name !== "string" || typeof manifest.version !== "string") return null;
    return { name: manifest.name, version: manifest.version };
  } catch {
    return null;
  }
}

/**
 * Verifies what npm actually recorded in `package-lock.json` for an archive installed from
 * `<prefix>/archives/<file>`: the lockfile entry for `node_modules/<name>` must resolve to
 * that exact archive file and carry its integrity digest, and the installed manifest must agree.
 */
async function installedArchiveRecord(
  prefix: string,
  name: string,
  file: string,
): Promise<{ integrity: string; name: string; version: string } | null> {
  const lock = await readLockfile(prefix);
  if (lock === null) return null;
  const entry = lock[`node_modules/${name}`];
  if (
    entry === undefined ||
    typeof entry.resolved !== "string" ||
    typeof entry.integrity !== "string"
  ) {
    return null;
  }
  const resolvedPath = entry.resolved.startsWith("file:")
    ? entry.resolved.slice("file:".length)
    : entry.resolved;
  if (path.basename(resolvedPath) !== file) return null;
  const manifest = await installedManifest(prefix, name);
  if (manifest === null) return null;
  return { integrity: entry.integrity, name: manifest.name, version: manifest.version };
}

/**
 * Validates that a staged, sha512-verified tarball contains a readable `package.json` whose
 * declared `name` and `version` match the index channel BEFORE npm ever sees it.
 */
async function verifyStagedTarballManifest(
  tarballPath: string,
  expectedName: string,
  expectedVersion: string,
): Promise<void> {
  let manifestText: string | null;
  try {
    manifestText = await readTarballPackageJson(tarballPath);
  } catch (err) {
    throw new PluginInstallError(
      `the release asset is not a valid package tarball: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (manifestText === null) {
    throw new PluginInstallError("the release asset carries no package.json; it is not installed");
  }
  let manifest: { name?: unknown; version?: unknown };
  try {
    manifest = JSON.parse(manifestText) as {
      name?: unknown;
      version?: unknown;
    };
  } catch {
    throw new PluginInstallError(
      "the release asset's package.json is not valid JSON; it is not installed",
    );
  }
  if (manifest.name !== expectedName || manifest.version !== expectedVersion) {
    throw new PluginInstallError(
      `the release asset's package.json says ${JSON.stringify(manifest.name)}@${JSON.stringify(manifest.version)}, not the ${expectedName}@${expectedVersion} the index entry publishes; it is not installed`,
    );
  }
}

/**
 * Installs a version through an index entry's github channel. The entry pins the asset's
 * sha512, and the server downloads the asset itself via the shared `fetchStream` and
 * `atomicWriteStream` primitives:
 * - Bytes stream straight into an exclusive synced temporary file under `<prefix>/.staging/`,
 *   reporting live byte progress on the first byte, every 256 KiB, and completion, with no
 *   arbitrary duration or size ceiling (only cutting after `stallMs` of network silence).
 * - Before atomic promotion into `<prefix>/archives/sha512-<hex32>.tgz`, the server verifies
 *   both the pinned sha512 digest and the tarball's `package.json` identity (streamed in O(1)
 *   memory via `node-tar`).
 * - Promotion, local `npm install`, lockfile/manifest post-checks, and rollback/pruning run
 *   coordinated under `withPrefixLock`, preserving any intact pre-existing install on failure.
 */
export async function installPluginChannel(
  root: string,
  channel: IndexChannel,
  {
    npm: runNpm = npm,
    fetch: fetchImpl = globalThis.fetch,
    install: run = undefined,
    uninstall: remove = (prefix, name) => runNpmUninstall(prefix, name, runNpm),
    onProgress = undefined,
    timeoutMs = 0,
    stallMs = ASSET_STALL_MS,
    maxBytes = undefined,
  }: {
    /** The npm the default install and uninstall run; the real one unless a caller stands in. */
    npm?: NpmRun;
    /** The fetch used to download the release asset; globalThis.fetch unless a caller stands in. */
    fetch?: typeof fetch;
    /** Stand npm's own install in for the download-then-install default; tests only. */
    install?: (prefix: string, spec: string) => Promise<void>;
    /** What takes a refused install out of the prefix; npm's uninstall by default. */
    uninstall?: (prefix: string, name: string) => Promise<void>;
    onProgress?: (received: number, total: number | null) => void;
    /** Optional timeout for the local npm install (0 = no fixed ceiling, so large assets can unpack). */
    timeoutMs?: number;
    /** How long an asset download may go without a byte before the address is cut. */
    stallMs?: number;
    /** Optional maximum byte size cap for the release asset download (undefined = no hardcoded cap). */
    maxBytes?: number;
  } = {},
): Promise<InstalledPackage> {
  if (!PACKAGE_NAME.test(channel.name)) {
    throw new PluginInstallError(`'${channel.name}' is not a package name npm would accept`);
  }
  if (!CHANNEL_VERSION.test(channel.version) || channel.version.includes("..")) {
    throw new PluginInstallError(`'${channel.version}' is not a valid package version`);
  }
  const prefix = await ensurePrefix(root);
  const canonical = [channel.url, ...(channel.mirrors ?? [])];
  const remembered = lastGoodAsset.get(channel.url);
  const addresses =
    remembered !== undefined && canonical.includes(remembered) && remembered !== channel.url
      ? [remembered, ...canonical.filter((address) => address !== remembered)]
      : canonical;
  const expectedDigest = run === undefined ? pinnedDigest(channel.integrity) : null;
  if (run === undefined && expectedDigest === null) {
    throw new PluginInstallError(
      "the index entry pins no readable sha512 for its release asset; it cannot be installed",
    );
  }
  let lastError: unknown = null;
  for (const address of addresses) {
    // A cancelled install tries no further address (install-cancel.ts).
    throwIfCancelled();
    if (run === undefined) {
      const file = assetFileName(expectedDigest!);
      const staging = path.join(prefix, STAGING_DIR);
      const dest = path.join(prefix, ARCHIVES_DIR, file);
      let outcome: InstalledPackage | null = null;
      try {
        const hash = createHash("sha512");
        await atomicWriteStream(
          dest,
          async (writer) => {
            try {
              await fetchStream(
                address,
                {
                  fetch: fetchImpl,
                  hasFallback: address !== addresses.at(-1),
                  timeoutMs: stallMs,
                  stallMs,
                  ...(maxBytes !== undefined ? { maxBytes } : {}),
                  onProgress,
                  progressIntervalBytes: TARBALL_PROGRESS_BYTES,
                },
                async (chunk) => {
                  hash.update(chunk);
                  await writer.write(chunk);
                },
              );
            } catch (err) {
              if (err instanceof AddressError) {
                throw new PluginInstallError(`the release asset ${err.message}`);
              }
              throw err;
            }
          },
          {
            tempDir: staging,
            skipIfExists: true,
            verify: async (tempPath) => {
              const digest = hash.digest("base64");
              if (!sameDigest(digest, expectedDigest!)) {
                throw new PluginInstallError(
                  "the release asset does not match the sha512 the index entry pins; it is not installed",
                );
              }
              await verifyStagedTarballManifest(tempPath, channel.name, channel.version);
            },
            promote: async (commit) => {
              outcome = await withPrefixLock(prefix, async (): Promise<InstalledPackage | null> => {
                const prevManifest = await installedManifest(prefix, channel.name);
                const prevLock =
                  (await readLockfile(prefix))?.[`node_modules/${channel.name}`] ?? null;
                const promoted = await commit();

                try {
                  await runNpmInstallSpec(prefix, `./${ARCHIVES_DIR}/${file}`, timeoutMs, runNpm);
                  const installed = await installedArchiveRecord(prefix, channel.name, file);
                  if (installed === null) {
                    lastError = new PluginInstallError(
                      "npm recorded no install of the release asset; the archive did not install cleanly",
                    );
                  } else {
                    const actual = digestOf(installed.integrity);
                    if (actual === null || !sameDigest(actual, expectedDigest!)) {
                      lastError = new PluginInstallError(
                        "the release asset does not match the sha512 the index entry pins; it is not installed",
                      );
                    } else if (
                      installed.name === channel.name &&
                      installed.version === channel.version &&
                      (await readInstalledVersion(prefix, channel.name)) === channel.version
                    ) {
                      await pruneArchivesUnlocked(prefix);
                      return { name: channel.name, version: channel.version };
                    } else {
                      lastError = new PluginInstallError(
                        `the release asset's package.json says ${JSON.stringify(installed.name)}@${JSON.stringify(installed.version)}, not the ${channel.name}@${channel.version} the index entry publishes; it is not installed`,
                      );
                    }
                  }
                } catch (err) {
                  // Cancelled: the transaction puts the prefix back (install-transaction.ts).
                  if (isInstallCancelled(err)) throw err;
                  lastError = err;
                }

                // Preserve any intact pre-existing install; only uninstall when nothing was
                // installed before or npm mutated the installed package into an unverified state.
                const curManifest = await installedManifest(prefix, channel.name);
                const curLock =
                  (await readLockfile(prefix))?.[`node_modules/${channel.name}`] ?? null;
                const previousIntact =
                  prevManifest !== null &&
                  curManifest !== null &&
                  curManifest.name === prevManifest.name &&
                  curManifest.version === prevManifest.version &&
                  curLock?.resolved === prevLock?.resolved &&
                  curLock?.integrity === prevLock?.integrity;
                if (!previousIntact) {
                  await remove(prefix, channel.name);
                }
                if (promoted) {
                  const deps = await prefixDependencies(prefix);
                  const referenced = Object.values(deps).some(
                    (spec) =>
                      spec.startsWith("file:") &&
                      path.basename(spec.slice("file:".length)) === file,
                  );
                  if (!referenced) {
                    await fs.rm(dest, { force: true });
                  }
                }
                return null;
              });
            },
          },
        );
      } catch (err) {
        if (isInstallCancelled(err)) throw err;
        lastError = err;
        continue;
      }

      if (outcome !== null) {
        if (address !== channel.url) lastGoodAsset.set(channel.url, address);
        return outcome;
      }
      continue;
    }

    // Legacy injected `install` stand-in path (tests only).
    try {
      await run(prefix, address);
    } catch (err) {
      if (isInstallCancelled(err)) throw err;
      lastError = err;
      continue;
    }
    const installed = await installedRecord(prefix, address);
    if (installed === null) {
      lastError = new PluginInstallError(
        "npm recorded no install of the release asset; the address did not serve it",
      );
      continue;
    }
    const actual = digestOf(installed.integrity);
    const expected = pinnedDigest(channel.integrity);
    if (actual === null || expected === null || !sameDigest(actual, expected)) {
      lastError = new PluginInstallError(
        "the release asset does not match the sha512 the index entry pins; it is not installed",
      );
    } else if (
      installed.name === channel.name &&
      installed.version === channel.version &&
      (await readInstalledVersion(prefix, channel.name)) === channel.version
    ) {
      if (address !== channel.url) lastGoodAsset.set(channel.url, address);
      onProgress?.(0, null);
      return { name: channel.name, version: channel.version };
    } else {
      lastError = new PluginInstallError(
        `the release asset's package.json says ${JSON.stringify(installed.name)}@${JSON.stringify(installed.version)}, not the ${channel.name}@${channel.version} the index entry publishes; it is not installed`,
      );
    }
    await remove(prefix, channel.name);
  }
  const why = lastError instanceof Error ? lastError.message : String(lastError);
  throw new PluginInstallError(
    `could not install the release asset from any of ${addresses.join(", ")}: ${why}`,
  );
}

/** npm's own install of one spec, with the address's window on it. */
async function runNpmInstallSpec(
  prefix: string,
  spec: string,
  timeoutMs: number,
  run: NpmRun,
): Promise<void> {
  await run(
    prefix,
    [
      ...(npmRegistry !== undefined ? [`--registry=${npmRegistry}`] : []),
      "install",
      "--no-audit",
      "--no-fund",
      "--omit=dev",
      "--",
      spec,
    ],
    prefix,
    timeoutMs,
  );
}

/** npm's uninstall of a refused install, best effort — a clean prefix for the next address. */
async function runNpmUninstall(prefix: string, name: string, run: NpmRun): Promise<void> {
  try {
    await run(prefix, ["uninstall", "--no-audit", "--no-fund", "--", name], prefix, 0);
  } catch {
    // Nothing to remove, or npm could not — the walk reports its own failure either way.
  }
}

/** The digest half of an npm integrity string (`sha512-<base64>`); null for another shape. */
export function digestOf(integrity: string): string | null {
  const match = /^sha512-([A-Za-z0-9+/]+={0,2})$/.exec(integrity);
  return match === null ? null : match[1]!;
}

/** The digest half of the entry's pinned integrity; null when the pin is not even readable. */
function pinnedDigest(integrity: string): string | null {
  return digestOf(integrity);
}
