/**
 * `penguin update` — upgrades an existing install in place.
 *
 *   penguin update [--check] [--release <tag>] [--manifest <file> [--registry <url>]] [-y|--yes]
 *
 * There is no single upgrade mechanism, because there is no single install mechanism: the
 * documented path is the tarball installer (install.sh unpacks bin/lib/web/node into
 * PENGUIN_INSTALL_DIR, default ~/.penguin), some users have a global npm install of
 * @prismshadow/penguin-cli, and developers run out of a source checkout. This command works out
 * which one it is from the real path of the running CLI and upgrades the way that install was
 * made — never by guessing. A source checkout is refused outright: overwriting a working tree
 * would destroy uncommitted work.
 *
 * Release discovery and installer download use the same environment contract as the public
 * installer entry point: an explicit PENGUIN_DOWNLOAD_BASE_URL has highest download priority;
 * otherwise auto prefers the OSS latest pointer and immutable release when fetching the versioned
 * installer, then lets that installer choose the large payload source for the same tag. The
 * target-a-specific-release flag is spelled
 * `--release <tag>` rather than `--version <tag>`: commander's program-level
 * `-v, --version` intercepts a subcommand's own `--version` when it is written with a space, so
 * `penguin update --version 0.1.2` would silently print the CLI version and do nothing. A flag that
 * works only in its `--version=0.1.2` form is a trap, so it got an unambiguous name.
 *
 * Self-replacement hazard, and how it is handled: for a tarball install the installer deletes and
 * replaces `lib/`, which is the directory this very process is executing from. Two things make
 * that safe. (1) The upgrade runs in a child `sh`, from a script written to a private temporary
 * directory — not inside the tree being replaced — so the script itself is never pulled out from
 * under its own interpreter. (2) The parent does nothing after the swap begins that would touch
 * the replaced tree: every module it needs is statically imported at the top of the bundle and
 * therefore fully loaded before any action runs, every message it will print is resolved up front,
 * and after the child exits it only removes its own temp directory, writes already-computed
 * strings and sets an exit code. It never `import()`s anything (the CLI's only dynamic import is
 * `@prismshadow/penguin-server`, reachable solely from the serve commands), and never re-reads a
 * file. On POSIX an unlinked file stays valid for whoever has it open, so the running process is
 * unaffected.
 *
 * Where the installer script is written, and why it matters: `tmpdir()` is world-writable and
 * shared, so a fixed or guessable name there is a local privilege-escalation primitive — another
 * user can pre-create the path as a symlink and have this process overwrite a file it owns, or
 * swap the file between the write and the `spawn`, turning the upgrade into arbitrary code
 * execution as the invoking user. The script therefore goes into a fresh `mkdtempSync` directory:
 * created 0700 with an unpredictable name, so no one else can name the path in advance, and the
 * file is written with `wx` so an existing entry is an error rather than a silent truncation. The
 * directory is removed only after the child `sh` has exited (see the note at the call site).
 *
 * Windows never reaches either upgrade path. The tarball installer is a POSIX shell script; and a
 * global npm/pnpm/yarn/bun install cannot be driven from here either, because `spawn` without a
 * shell does no PATHEXT resolution and Node has refused to exec `.cmd` shims without one since the
 * CVE-2024-27980 fix. Rather than fall through to a generic failure — or spawn through `cmd.exe`,
 * which would interpolate a user-supplied release tag into a command line — both cases are refused
 * up front with the command the user should run themselves.
 *
 * The data root (~/.penguin/data) is never touched — the installer only replaces bin/lib/web/node
 * — and the confirmation prompt says so, because that is the thing users worry about.
 * Docs: /docs/cli § "penguin update".
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import http from "node:http";
import { createInterface } from "node:readline";
import {
  existsSync,
  lstatSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import { VERSION, compareVersions, normalizeVersion, userAgent } from "@prismshadow/penguin-core";
import { resolveRoot } from "@prismshadow/penguin-core/runtime-env";
import type { Command } from "commander";
import type { CliMessages, InstallerSource } from "../messages/index.js";
import { terminalInput } from "@prismshadow/penguin-server/cli";
import { Bind, Component } from "@prismshadow/penguin-core/kernel";
import type { CliCommandCode, CliCommandProgram } from "@prismshadow/penguin-core/cli";
import { bootstrap } from "@prismshadow/penguin-library-bootstrap";
import { layCarriedStore } from "@prismshadow/penguin-library-bootstrap/carried-store";
import { parseManifest, type Manifest } from "@prismshadow/penguin-library-bootstrap/manifest";

// The version helpers live in core (internal/version.ts) so the server's update-check
// endpoint shares them; re-exported because they are part of this module's public,
// unit-tested surface.

/** The node the host located for a key, typed with this package's commander. */
const node = (command: CliCommandProgram): Command => command as Command;
export { compareVersions, normalizeVersion };

/** Repository the released artifacts come from — the same repo install.sh downloads from. */
export const REPO_SLUG = "Prism-Shadow/penguin-harness";
/** Releases API endpoint for the newest published release. */
export const LATEST_RELEASE_API = `https://api.github.com/repos/${REPO_SLUG}/releases/latest`;
/** Public roots shared with the stable installer entry point. */
export const OSS_ORIGIN = "https://penguin-harness-releases.oss-cn-beijing.aliyuncs.com";
export const OSS_RELEASE_ROOT = `${OSS_ORIGIN}/releases`;
export const GITHUB_RELEASE_ROOT = `https://github.com/${REPO_SLUG}/releases/download`;

export type DownloadSource = "auto" | "oss" | "github";
export type ReleaseDiscovery = "pinned" | "oss" | "github";

export interface ResolvedRelease {
  version: string;
  tag: string;
  discoveredFrom: ReleaseDiscovery;
}

export interface InstallerCandidate {
  source: InstallerSource;
  baseUrl: string;
  url: string;
  /** Same-tag payload fallback for an explicit configured mirror. */
  fallbackBaseUrl?: string;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** How this copy of the CLI was installed, which decides how it can be upgraded. */
export type InstallKind = "tarball" | "npm" | "source" | "desktop" | "unknown";

export interface InstallInfo {
  kind: InstallKind;
  /** Tarball only: the install dir that holds bin/lib/web/node (i.e. PENGUIN_INSTALL_DIR). */
  installDir?: string;
  /** npm only: the global `node_modules` root that owns the package, used to identify the manager. */
  globalRoot?: string;
}

/** Global-install package managers we can drive; `null` means "tell the user, do not guess". */
export type PackageManager = "pnpm" | "npm" | "yarn" | "bun";

/** Splits a path into segments on either separator, so the same logic works for win32 paths. */
function segments(p: string): string[] {
  return p.split(/[\\/]+/).filter(Boolean);
}

/**
 * Works out how this CLI was installed from the resolved real path of its own module.
 *
 * Pure and shape-based on purpose: it touches neither the filesystem nor the environment beyond
 * what is passed in, so every branch is unit-testable. The three layouts are unambiguous:
 *
 * - desktop app — the CLI bundled into the PenguinHarness desktop app, which runs it on the
 *   app's own Electron runtime as Node and updates it with the app;
 * - source checkout — `…/packages/cli/{src,dist}/index.{ts,js}` (also how a `pnpm link`-ed dev
 *   build looks once the bin symlink is resolved);
 * - npm global — the path runs through `node_modules/@prismshadow/penguin-cli/`;
 * - tarball — `<installDir>/lib/dist/index.js`, the layout install.sh unpacks.
 *
 * Order matters: a checkout is checked first so a repo that happens to live under a directory
 * called `lib` cannot be mistaken for an install.
 */
export function detectInstall(modulePath: string, runtime?: { electron: boolean }): InstallInfo {
  // The desktop app has no npm layout to match: it ships one bundled CLI file and is the only
  // form that runs on Electron, so the runtime answers this before any path shape does.
  if (runtime?.electron === true) return { kind: "desktop" };

  const parts = segments(modulePath);
  const sep = modulePath.includes("\\") && !modulePath.includes("/") ? "\\" : path.sep;
  const join = (upto: number) => {
    const joined = parts.slice(0, upto).join(sep);
    return modulePath.startsWith("/") ? `${sep}${joined}` : joined;
  };

  // …/packages/cli/(src|dist)/index.(ts|js)
  const cliIdx = parts.findIndex(
    (seg, i) => seg === "packages" && parts[i + 1] === "cli" && i + 2 < parts.length,
  );
  if (cliIdx >= 0 && (parts[cliIdx + 2] === "src" || parts[cliIdx + 2] === "dist")) {
    return { kind: "source" };
  }

  // …/node_modules/@prismshadow/penguin-cli/…
  const nmIdx = parts.findIndex(
    (seg, i) =>
      seg === "node_modules" && parts[i + 1] === "@prismshadow" && parts[i + 2] === "penguin-cli",
  );
  if (nmIdx >= 0) {
    return { kind: "npm", globalRoot: join(nmIdx + 1) };
  }

  // <installDir>/lib/dist/index.js
  if (parts.length >= 3) {
    const [lib, dist] = [parts[parts.length - 3], parts[parts.length - 2]];
    if (lib === "lib" && dist === "dist") {
      return { kind: "tarball", installDir: join(parts.length - 3) };
    }
  }

  return { kind: "unknown" };
}

/**
 * Identifies the package manager that owns a global `node_modules` root, from the root's own path.
 * Returns null when it is not recognizable — the caller then prints the command for the user to
 * run rather than guessing, because an `npm i -g` over a pnpm-managed install leaves two copies
 * and a broken shim.
 */
export function detectPackageManager(globalRoot: string): PackageManager | null {
  const parts = segments(globalRoot).map((s) => s.toLowerCase());
  if (parts.includes(".pnpm") || (parts.includes("pnpm") && parts.includes("global")))
    return "pnpm";
  if (parts.includes(".bun")) return "bun";
  if (parts.includes("yarn") && parts.includes("global")) return "yarn";
  if (parts.includes("npm") || parts.includes("lib") || parts.includes("node_modules"))
    return "npm";
  return null;
}

/** The global-install command for a manager, at a specific version. */
export function globalInstallCommand(
  manager: PackageManager,
  version: string,
): { command: string; args: string[] } {
  const spec = `@prismshadow/penguin-cli@${version}`;
  if (manager === "pnpm") return { command: "pnpm", args: ["add", "-g", spec] };
  if (manager === "yarn") return { command: "yarn", args: ["global", "add", spec] };
  if (manager === "bun") return { command: "bun", args: ["add", "-g", spec] };
  return { command: "npm", args: ["install", "-g", spec] };
}

/**
 * Builds the argv and environment for re-running install.sh, preserving the shape of the install
 * being upgraded rather than the defaults:
 *
 * - `PENGUIN_INSTALL_DIR` is passed whenever the install is not at the default `~/.penguin`, or
 *   the upgrade would silently relocate it;
 * - `--universal` is passed when the current install has no bundled `node/` directory, or the user
 *   would silently gain a runtime they deliberately did not install (and lose it in reverse);
 * - `PENGUIN_VERSION` pins the target when `--release` was given;
 * - download base values are passed only when the caller deliberately sets them; empty strings
 *   explicitly clear inherited values so install.sh can choose the large payload source itself.
 *
 * Pure so every combination is unit-testable; the caller supplies the two facts that need the
 * filesystem (`installDir`, `hasBundledNode`).
 */
export function buildInstallerInvocation(opts: {
  scriptPath: string;
  installDir: string;
  hasBundledNode: boolean;
  defaultInstallDir: string;
  version?: string;
  downloadBaseUrl?: string;
  downloadFallbackBaseUrl?: string;
}): { args: string[]; env: Record<string, string> } {
  const args = [opts.scriptPath];
  if (!opts.hasBundledNode) args.push("--universal");
  const env: Record<string, string> = {};
  if (path.resolve(opts.installDir) !== path.resolve(opts.defaultInstallDir)) {
    env.PENGUIN_INSTALL_DIR = opts.installDir;
  }
  if (opts.version) env.PENGUIN_VERSION = `v${normalizeVersion(opts.version)}`;
  if (opts.downloadBaseUrl !== undefined) env.PENGUIN_DOWNLOAD_BASE_URL = opts.downloadBaseUrl;
  if (opts.downloadFallbackBaseUrl !== undefined)
    env.PENGUIN_DOWNLOAD_FALLBACK_BASE_URL = opts.downloadFallbackBaseUrl;
  return { args, env };
}

export function payloadSourceEnv(
  candidate: InstallerCandidate,
  explicitBase: boolean,
): Pick<
  Parameters<typeof buildInstallerInvocation>[0],
  "downloadBaseUrl" | "downloadFallbackBaseUrl"
> {
  if (explicitBase) {
    return {
      downloadBaseUrl: candidate.baseUrl,
      downloadFallbackBaseUrl: candidate.fallbackBaseUrl ?? "",
    };
  }
  return { downloadBaseUrl: "", downloadFallbackBaseUrl: "" };
}

/** GitHub download URL for the installer of a given release (latest when no version is pinned). */
export function installerUrl(version?: string): string {
  return version
    ? `${GITHUB_RELEASE_ROOT}/v${normalizeVersion(version)}/install.sh`
    : `https://github.com/${REPO_SLUG}/releases/latest/download/install.sh`;
}

/** Normalizes the environment contract without silently accepting misspellings. */
export function parseDownloadSource(value: string | undefined): DownloadSource | null {
  const source = value || "auto";
  return source === "auto" || source === "oss" || source === "github" ? source : null;
}

/** Accepts only absolute HTTPS bases before any remote installer code is downloaded. */
export function normalizeHttpsBaseUrl(value: string | undefined): string | null {
  if (!value) return null;
  const normalized = value.replace(/\/+$/, "");
  try {
    const url = new URL(normalized);
    return url.protocol === "https:" && url.hostname ? normalized : null;
  } catch {
    return null;
  }
}

/** Explicit mirror settings outrank OSS/GitHub selection, matching the public forwarder. */
export function configuredInstallerCandidate(
  baseUrl: string,
  fallbackBaseUrl?: string,
): InstallerCandidate {
  return {
    source: "configured",
    baseUrl,
    url: `${baseUrl}/install.sh`,
    ...(fallbackBaseUrl ? { fallbackBaseUrl } : {}),
  };
}

function isReleaseTag(value: string): boolean {
  return /^v[0-9A-Za-z][0-9A-Za-z._-]*$/.test(value);
}

/** Validates OSS latest.json exactly like the public forwarders, including its fixed bucket base. */
export function parseOssLatestManifest(value: unknown): ResolvedRelease | null {
  if (typeof value !== "object" || value === null) return null;
  const manifest = value as {
    schemaVersion?: unknown;
    tag?: unknown;
    releaseBaseUrl?: unknown;
  };
  if (manifest.schemaVersion !== 1 || typeof manifest.tag !== "string") return null;
  if (!isReleaseTag(manifest.tag)) return null;
  if (manifest.releaseBaseUrl !== `${OSS_RELEASE_ROOT}/${manifest.tag}`) return null;
  const version = normalizeVersion(manifest.tag);
  if (!version) return null;
  return { version, tag: manifest.tag, discoveredFrom: "oss" };
}

/**
 * Resolves the newest published version from the Releases API. Every failure mode the API actually
 * produces gets its own message instead of a stack trace: no network, a rate-limited 403 (which
 * arrives with no useful body from an unauthenticated client), any other HTTP status, and a body
 * that parses but carries no usable `tag_name`.
 */
export async function fetchLatestVersion(
  t: CliMessages,
  fetcher: FetchLike = fetch,
): Promise<string> {
  let res: Response;
  try {
    res = await fetcher(LATEST_RELEASE_API, {
      headers: { accept: "application/vnd.github+json", "user-agent": userAgent() },
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new Error(t.update.networkFailed(LATEST_RELEASE_API));
  }
  if (res.status === 403 || res.status === 429) throw new Error(t.update.rateLimited());
  if (!res.ok) throw new Error(t.update.apiFailed(res.status));
  let tag: unknown;
  try {
    tag = ((await res.json()) as { tag_name?: unknown }).tag_name;
  } catch {
    throw new Error(t.update.apiMalformed());
  }
  if (typeof tag !== "string" || normalizeVersion(tag) === "")
    throw new Error(t.update.apiMalformed());
  return normalizeVersion(tag);
}

/** Resolves and validates the OSS latest pointer; callers decide whether failure is strict. */
export async function fetchOssLatestRelease(
  t: CliMessages,
  fetcher: FetchLike = fetch,
): Promise<ResolvedRelease> {
  try {
    const res = await fetcher(`${OSS_ORIGIN}/latest.json`, {
      headers: { "user-agent": userAgent() },
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) throw new Error(String(res.status));
    const release = parseOssLatestManifest(await res.json());
    if (!release) throw new Error("invalid manifest");
    return release;
  } catch {
    throw new Error(t.update.ossUnavailable());
  }
}

/** Resolves one immutable target tag before planning or downloading anything. */
export async function resolveRelease(
  source: DownloadSource,
  requestedRelease: string | undefined,
  t: CliMessages,
  fetcher: FetchLike = fetch,
): Promise<ResolvedRelease> {
  if (requestedRelease) {
    const version = normalizeVersion(requestedRelease);
    return { version, tag: `v${version}`, discoveredFrom: "pinned" };
  }

  if (source !== "github") {
    try {
      return await fetchOssLatestRelease(t, fetcher);
    } catch (error) {
      if (source === "oss") throw error;
    }
  }

  const version = await fetchLatestVersion(t, fetcher);
  return { version, tag: `v${version}`, discoveredFrom: "github" };
}

/**
 * Produces immutable, same-tag installer candidates. If auto had to discover the target through
 * GitHub because OSS metadata was unavailable, it follows the forwarder and stays on GitHub.
 */
export function installerCandidates(
  source: DownloadSource,
  release: ResolvedRelease,
): InstallerCandidate[] {
  const githubBase = `${GITHUB_RELEASE_ROOT}/${release.tag}`;
  const github: InstallerCandidate = {
    source: "github",
    baseUrl: githubBase,
    url: `${githubBase}/install.sh`,
  };
  if (source === "github" || (source === "auto" && release.discoveredFrom === "github")) {
    return [github];
  }

  const ossBase = `${OSS_RELEASE_ROOT}/${release.tag}`;
  const oss: InstallerCandidate = {
    source: "oss",
    baseUrl: ossBase,
    url: `${ossBase}/install.sh`,
  };
  return source === "auto" ? [oss, github] : [oss];
}

/** Downloads fully before execution; transport failure advances only to the next same-tag source. */
export async function downloadInstaller(
  candidates: InstallerCandidate[],
  fetcher: FetchLike = fetch,
): Promise<{ script: string; candidate: InstallerCandidate } | null> {
  for (const candidate of candidates) {
    try {
      const res = await fetcher(candidate.url, {
        headers: { "user-agent": userAgent() },
        signal: AbortSignal.timeout(30_000),
      });
      if (!res.ok) continue;
      return { script: await res.text(), candidate };
    } catch {
      // Try the next same-version candidate, if one was configured.
    }
  }
  return null;
}

/** Interactive y/N confirmation; SIGINT and stream close both count as "no", so it can never hang. */
function confirmYes(prompt: string, input: NodeJS.ReadableStream): Promise<boolean> {
  const rl = createInterface({ input, output: process.stdout });
  return new Promise<boolean>((resolve) => {
    let done = false;
    const finish = (value: boolean) => {
      if (done) return;
      done = true;
      process.off("SIGINT", onSigint);
      rl.close();
      resolve(value);
    };
    const onSigint = () => finish(false);
    process.once("SIGINT", onSigint);
    rl.on("close", () => finish(false));
    rl.question(prompt, (answer) => finish(/^y(es)?$/i.test(answer.trim())));
  });
}

/** Runs a child process to completion, inheriting stdio; resolves with its exit code. */
function run(command: string, args: string[], env: Record<string, string>): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.on("error", () => resolve(-1));
    child.on("close", (code) => resolve(code ?? -1));
  });
}

/** The real path of this module, with the ~/.local/bin/penguin symlink resolved. */
function selfPath(): string {
  const p = fileURLToPath(import.meta.url);
  try {
    return realpathSync(p);
  } catch {
    return p;
  }
}

/**
 * What the command decided to do, once the two versions and the install layout are known.
 *
 * `report` and `up-to-date` change nothing; `refuse` prints a reason and stops; `npm` and
 * `tarball` are the only two that go on to confirm and spawn anything.
 */
export type UpdatePlan =
  | { action: "report"; current: string; target: string; comparison: number }
  | { action: "up-to-date"; current: string }
  | { action: "refuse"; reason: "source" }
  | { action: "refuse"; reason: "desktop" }
  | { action: "refuse"; reason: "unknown-install"; modulePath: string }
  | { action: "refuse"; reason: "unknown-manager"; globalRoot: string; target: string }
  | { action: "refuse"; reason: "windows-global"; command: string }
  | { action: "refuse"; reason: "windows-installer" }
  | { action: "npm"; manager: PackageManager; command: string; args: string[] }
  | { action: "tarball"; installDir: string };

/**
 * The whole decision, as one pure function: which of the outcomes above this invocation is, given
 * the running version, the resolved target, the flags, and the layout this CLI was installed as.
 *
 * Everything that needs the outside world stays with the caller — resolving the latest version,
 * probing for a bundled `node/`, prompting, spawning — so each branch below (including the two
 * refusals that exist only to avoid a misleading failure) is directly testable without a network
 * or a child process. The order is deliberate: `--check` reports and never upgrades, an install
 * already on the target is done before its layout even matters, a source checkout and an
 * unrecognised layout are refused before anything is downloaded, and Windows is refused inside
 * whichever branch applies so its message can name the command that would have run.
 */
export function planUpdate(input: {
  current: string;
  target: string;
  check?: boolean;
  install: InstallInfo;
  modulePath: string;
  platform: string;
  /** `~/.penguin`, passed in rather than read, so the tarball branch stays pure. */
  defaultInstallDir: string;
}): UpdatePlan {
  const { current, target, install } = input;
  const comparison = compareVersions(target, current);

  if (input.check) return { action: "report", current, target, comparison };
  if (comparison === 0) return { action: "up-to-date", current };

  if (install.kind === "source") return { action: "refuse", reason: "source" };
  if (install.kind === "desktop") return { action: "refuse", reason: "desktop" };
  if (install.kind === "unknown")
    return { action: "refuse", reason: "unknown-install", modulePath: input.modulePath };

  if (install.kind === "npm") {
    const globalRoot = install.globalRoot ?? "";
    const manager = detectPackageManager(globalRoot);
    if (!manager) return { action: "refuse", reason: "unknown-manager", globalRoot, target };
    const { command, args } = globalInstallCommand(manager, target);
    if (input.platform === "win32")
      return {
        action: "refuse",
        reason: "windows-global",
        command: `${command} ${args.join(" ")}`,
      };
    return { action: "npm", manager, command, args };
  }

  if (input.platform === "win32") return { action: "refuse", reason: "windows-installer" };
  return { action: "tarball", installDir: install.installDir ?? input.defaultInstallDir };
}

/** The line printed for a refusal — one message per reason, no fallthrough. */
function refusalMessage(plan: Extract<UpdatePlan, { action: "refuse" }>, t: CliMessages): string {
  switch (plan.reason) {
    case "source":
      return t.update.sourceCheckout();
    case "desktop":
      return t.update.desktopApp();
    case "unknown-install":
      return t.update.unknownInstall(plan.modulePath);
    case "unknown-manager":
      return t.update.npmUnknownManager(plan.globalRoot, plan.target);
    case "windows-global":
      return t.update.windowsGlobalInstall(plan.command);
    case "windows-installer":
      return t.update.windowsUnsupported();
  }
}

export interface ResidentStamp {
  readonly runtime: string;
  readonly host: string;
  readonly main?: string;
}

interface LocalServerConn {
  readonly host: "127.0.0.1" | "::1";
  readonly port: number;
  readonly token: string;
}

const SRI_RE = /^sha512-[A-Za-z0-9+/]{86}==$/;
const HMR_MANIFEST_UPGRADE_CONTENT_TYPE = "application/vnd.penguin.hmr-manifest-upgrade+gzip";

/** Reads a non-symlinked `<installDir>/lib/.install-identity.json` stamp; fails closed (`null`). */
export function readResidentStamp(installDir: string): ResidentStamp | null {
  try {
    const libDir = path.join(installDir, "lib");
    const stamp = path.join(libDir, ".install-identity.json");
    if (!lstatSync(libDir).isDirectory() || !lstatSync(stamp).isFile()) return null;
    const doc = JSON.parse(readFileSync(stamp, "utf8")) as Record<string, unknown> | null;
    if (!doc || typeof doc !== "object" || Array.isArray(doc)) return null;
    const { runtime, host, main } = doc;
    if (typeof runtime !== "string" || !SRI_RE.test(runtime)) return null;
    if (typeof host !== "string" || !SRI_RE.test(host)) return null;
    if (main !== undefined && (typeof main !== "string" || !main)) return null;
    return { runtime, host, ...(main !== undefined ? { main } : {}) };
  } catch {
    return null;
  }
}

function currentResidentInstall(): { installDir: string; stamp: ResidentStamp } | null {
  try {
    const realExec = realpathSync(process.execPath);
    if (realExec.split(path.sep).slice(-3).join("/") !== "node/bin/node") return null;
    const installDir = path.resolve(realExec, "../../..");
    const rel = path.relative(path.join(installDir, "lib"), selfPath());
    if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
      return null;
    }
    const stamp = readResidentStamp(installDir);
    return stamp ? { installDir, stamp } : null;
  } catch {
    return null;
  }
}

function manifestHotGuardReason(
  manifest: Manifest,
  installed: ResidentStamp | null,
): string | null {
  if (!installed) return "resident identity unverified";
  const bad: string[] = [];
  if (installed.runtime !== manifest.runtime.integrity) bad.push("runtime");
  if (installed.host !== manifest.host.integrity) bad.push("host");
  if (bad.length > 0) {
    const mainNote =
      installed.main && installed.main !== manifest.main
        ? `; main changed ${installed.main} -> ${manifest.main}`
        : "";
    return `cold install required: resident ${bad.join("/")} pin mismatch${mainNote}`;
  }
  if (installed.main !== undefined && installed.main !== manifest.main) {
    return `cold install required: main changed ${installed.main} -> ${manifest.main}`;
  }
  if (installed.main === undefined && manifest.main !== manifest.host.name) {
    return `cold install required: main ${manifest.main} differs from host and installed main is unpinned`;
  }
  return null;
}

/** Formats `--check --manifest` preflight lines without claiming hot activation or entry-byte parity. */
export function formatManifestPreflight(
  manifest: Manifest,
  summaryLine: string,
  installed: ResidentStamp | null = null,
): string {
  const main = manifest.nonRuntime.find((entry) => entry.name === manifest.main);
  if (!main) throw new Error(`manifest main ${manifest.main} is missing from nonRuntime entries`);
  const { runtime, host } = manifest;
  const verdict =
    manifestHotGuardReason(manifest, installed) ??
    (installed?.main === undefined
      ? "resident runtime/host pins match; installed main not stamped"
      : main.role === "host"
        ? "resident runtime/host pins match; main name matches"
        : "resident runtime/host pins match; main name matches (entry bytes not stamped)");

  return [
    summaryLine,
    `main: ${main.name}@${main.version} (${main.role}) ${main.integrity}`,
    `runtime: ${runtime.name}@${runtime.version} ${runtime.integrity}`,
    `host: ${host.name}@${host.version} ${host.integrity}`,
    `preflight: ${verdict} (preflight only; no hot activation performed)`,
  ].join("\n");
}

function readLocalServerConn(dataRoot: string, env: NodeJS.ProcessEnv): LocalServerConn {
  const root = path.resolve(dataRoot);
  const lockPath = path.join(root, "server.lock");
  let lockDoc: Record<string, unknown>;
  try {
    if (!lstatSync(lockPath).isFile()) throw new Error("not a file");
    const parsed: unknown = JSON.parse(readFileSync(lockPath, "utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error("not an object");
    lockDoc = parsed as Record<string, unknown>;
  } catch {
    throw new Error(
      `no live PenguinHarness server found for data root ${root} (missing or invalid server.lock)`,
    );
  }
  const { pid, port, host } = lockDoc;
  if (typeof port !== "number" || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`invalid port in ${lockPath}`);
  }
  if (typeof pid === "number" && Number.isInteger(pid) && pid > 0) {
    try {
      process.kill(pid, 0);
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ESRCH") {
        throw new Error(`server recorded in ${lockPath} (pid ${pid}) is not running`);
      }
    }
  }
  let token = env.PENGUIN_API_TOKEN?.trim() ?? "";
  if (!token) {
    const tokenPath = path.join(root, "api-token");
    try {
      if (lstatSync(tokenPath).isFile()) token = readFileSync(tokenPath, "utf8").trim();
    } catch {
      // Handled below.
    }
  }
  if (!token) {
    throw new Error(
      `missing local server API token (expected ${path.join(root, "api-token")} or PENGUIN_API_TOKEN)`,
    );
  }
  return { host: host === "::1" ? "::1" : "127.0.0.1", port, token };
}

function loopbackRequest(
  conn: LocalServerConn,
  method: "POST" | "PUT",
  reqPath: string,
  contentType: string,
  body: Buffer,
): Promise<{ status: number; body: Buffer }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: conn.host,
        port: conn.port,
        path: reqPath,
        method,
        headers: {
          "content-type": contentType,
          host: "localhost",
          authorization: `Bearer ${conn.token}`,
          "content-length": String(body.length),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks) }));
      },
    );
    req.on("error", reject);
    req.end(body);
  });
}

function readLaidHmrPayload(laidDir: string): {
  platform: Buffer;
  cli: Buffer;
  webFiles: Record<string, Buffer>;
  assets?: { files: Record<string, Buffer>; exec: string[] };
  source?: { repo: string; revision: string };
} {
  const hmr = JSON.parse(readFileSync(path.join(laidDir, "harness.json"), "utf8")) as {
    platform: { bundle: string };
    cli: { bundle: string };
    web: { manifest: string };
    assets?: { dir: string };
    source?: { repo?: string; revision?: string };
  };
  const platform = readFileSync(path.join(laidDir, hmr.platform.bundle));
  const cli = readFileSync(path.join(laidDir, hmr.cli.bundle));
  const webRaw = JSON.parse(
    zlib.gunzipSync(readFileSync(path.join(laidDir, hmr.web.manifest))).toString("utf8"),
  ) as { files: Record<string, string> };
  const webFiles = Object.fromEntries(
    Object.entries(webRaw.files).map(([rel, b64]) => [rel, Buffer.from(b64, "base64")]),
  );
  let assets: { files: Record<string, Buffer>; exec: string[] } | undefined;
  if (hmr.assets?.dir) {
    const assetsRoot = path.join(laidDir, hmr.assets.dir);
    const files: Record<string, Buffer> = {};
    const exec: string[] = [];
    for (const entry of readdirSync(assetsRoot, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile() || entry.name === ".materialized" || entry.name === ".manifest.json") {
        continue;
      }
      const abs = path.join(entry.parentPath, entry.name);
      const rel = path.relative(assetsRoot, abs).split(path.sep).join("/");
      const segs = rel.split("/");
      if (segs[0] === ".unpacked" || segs.some((s) => s.endsWith(".tmp"))) continue;
      files[rel] = readFileSync(abs);
      if (rel.endsWith("/spawn-helper") || (statSync(abs).mode & 0o111) !== 0) exec.push(rel);
    }
    assets = { files, exec };
  }
  const source =
    typeof hmr.source?.repo === "string" &&
    hmr.source.repo.length > 0 &&
    typeof hmr.source?.revision === "string" &&
    hmr.source.revision.length > 0
      ? { repo: hmr.source.repo, revision: hmr.source.revision }
      : undefined;
  return {
    platform,
    cli,
    webFiles,
    ...(assets ? { assets } : {}),
    ...(source ? { source } : {}),
  };
}

/**
 * Stages one frozen JSON manifest snapshot via `bootstrap()` + `layCarriedStore()` (materializing
 * paired `app-plugins/` into the staged image) and requests hot activation on the live local server.
 */
export async function applyManifestUpdate(opts: {
  manifestPath?: string;
  manifestBytes?: Uint8Array;
  registryBase: string;
  dataRoot: string;
  installDir: string;
  installed: ResidentStamp | null;
  cacheDir?: string;
  env?: NodeJS.ProcessEnv;
}): Promise<{
  version: string;
  target: string;
  main: string;
  outcome: {
    status: "ok";
    mode: "silent" | "migrated";
    impl: string;
    web: { rev: string };
    persisted: boolean;
  };
}> {
  const manifestBytes =
    opts.manifestBytes ?? (opts.manifestPath ? await readFile(opts.manifestPath) : null);
  if (manifestBytes === null) throw new Error("manifestPath or manifestBytes is required");
  const manifest = parseManifest(manifestBytes, {
    expectedTarget: `${process.platform}-${process.arch}`,
  });
  const guardErr = manifestHotGuardReason(manifest, opts.installed);
  if (guardErr !== null) throw new Error(`cannot hot-activate manifest: ${guardErr}`);

  const conn = readLocalServerConn(opts.dataRoot, opts.env ?? process.env);
  const cacheDir = opts.cacheDir ?? path.join(opts.installDir, ".cache", "blobs");
  const workDir = mkdtempSync(path.join(tmpdir(), "penguin-manifest-apply-"));
  try {
    const frozenManifest = path.join(workDir, "manifest.json");
    writeFileSync(frozenManifest, manifestBytes, { mode: 0o600, flag: "wx" });
    const staged = await bootstrap(
      frozenManifest,
      opts.registryBase,
      path.join(workDir, "stage"),
      cacheDir,
    );
    const hmrDir = [
      path.join(staged.penguinDir, "lib", "dist", "hmr"),
      path.join(
        staged.penguinDir,
        "lib",
        "node_modules",
        "@prismshadow",
        "penguin-server",
        "dist",
        "hmr",
      ),
    ].find((dir) => existsSync(path.join(dir, "harness.json")));
    if (!hmrDir) {
      throw new Error(
        "staged release is missing carried HMR store (expected lib/dist/hmr/harness.json); cannot hot-activate",
      );
    }
    const laidDir = path.join(workDir, "laid");
    await layCarriedStore(hmrDir, laidDir);
    const carried = readLaidHmrPayload(laidDir);

    const blobs = new Map<string, Buffer>();
    const mapVals = <T, R>(obj: Record<string, T>, fn: (v: T) => R): Record<string, R> =>
      Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v)]));
    const buildBody = (part: (bytes: Buffer, enc: "utf8" | "base64") => unknown) => ({
      platform: part(carried.platform, "utf8"),
      cli: part(carried.cli, "utf8"),
      web: { files: mapVals(carried.webFiles, (b) => part(b, "base64")) },
      ...(carried.assets
        ? {
            assets: {
              files: mapVals(carried.assets.files, (b) => part(b, "base64")),
              exec: carried.assets.exec,
            },
          }
        : {}),
      ...(carried.source ? { source: carried.source } : {}),
      resident: { runtime: manifest.runtime.integrity, host: manifest.host.integrity },
    });

    let payload: unknown = buildBody((bytes) => {
      const sha = createHash("sha256").update(bytes).digest("hex");
      blobs.set(sha, bytes);
      return { sha };
    });
    const probe = await loopbackRequest(
      conn,
      "POST",
      "/api/hmr/assets/probe",
      "application/json",
      Buffer.from(JSON.stringify({ hashes: [...blobs.keys()] })),
    );
    if (probe.status === 200) {
      const { missing } = JSON.parse(probe.body.toString("utf8")) as { missing?: string[] };
      for (const sha of missing ?? []) {
        const bytes = blobs.get(sha);
        if (!bytes) continue;
        const put = await loopbackRequest(
          conn,
          "PUT",
          `/api/hmr/blobs/${sha}`,
          "application/octet-stream",
          bytes,
        );
        if (put.status !== 200) throw new Error(`HMR blob upload failed (HTTP ${put.status})`);
      }
    } else if (probe.status === 404) {
      payload = buildBody((bytes, enc) => bytes.toString(enc));
    } else {
      throw new Error(`HMR blob probe failed (HTTP ${probe.status})`);
    }

    const res = await loopbackRequest(
      conn,
      "POST",
      "/api/hmr/upgrade",
      HMR_MANIFEST_UPGRADE_CONTENT_TYPE,
      zlib.gzipSync(Buffer.from(JSON.stringify(payload))),
    );
    const text = res.body.toString("utf8");
    let parsed: Record<string, unknown> | null = null;
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
    if (res.status < 200 || res.status >= 300) {
      const detail =
        (parsed?.error as { message?: string } | undefined)?.message ??
        (text || `HTTP ${res.status}`);
      throw new Error(`hot activation refused (HTTP ${res.status}): ${detail}`);
    }
    if (parsed?.status === "blocked") {
      throw new Error(
        "hot activation blocked by server state check; previous version remains active",
      );
    }
    if (parsed?.status !== "ok") throw new Error(`unexpected HMR upgrade response: ${text}`);
    return {
      version: manifest.version,
      target: manifest.target,
      main: manifest.main,
      outcome: parsed as {
        status: "ok";
        mode: "silent" | "migrated";
        impl: string;
        web: { rev: string };
        persisted: boolean;
      },
    };
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
}

export function registerUpdateCommand(update: Command, t: CliMessages): void {
  update
    .option("--check", t.update.check)
    .option("--release <tag>", t.update.releaseOpt)
    .option("--manifest <file>", t.update.manifestOpt)
    .option("--registry <url>", t.update.registryOpt)
    .option("-y, --yes", t.update.yes)
    .action(
      async (opts: {
        check?: boolean;
        release?: string;
        manifest?: string;
        registry?: string;
        yes?: boolean;
      }) => {
        if (opts.registry !== undefined && opts.manifest === undefined) {
          throw new Error(t.update.registryRequiresManifest());
        }
        if (opts.manifest !== undefined) {
          if (opts.release !== undefined) {
            throw new Error(t.update.manifestWithRelease());
          }
          const manifestBytes = await readFile(opts.manifest);
          const manifest = parseManifest(manifestBytes, {
            expectedTarget: `${process.platform}-${process.arch}`,
          });
          const resident = currentResidentInstall();
          if (opts.check) {
            process.stdout.write(
              `${formatManifestPreflight(
                manifest,
                t.update.manifestCheckReport(manifest.version, manifest.target),
                resident?.stamp ?? null,
              )}\n`,
            );
            return;
          }
          const registryBase = opts.registry ?? process.env.PENGUIN_REGISTRY;
          if (!registryBase) throw new Error(t.update.manifestRequiresRegistry());
          const guardErr = manifestHotGuardReason(manifest, resident?.stamp ?? null);
          if (guardErr !== null) throw new Error(`cannot hot-activate manifest: ${guardErr}`);
          const dataRoot = resolveRoot();
          readLocalServerConn(dataRoot, process.env);
          process.stdout.write(
            `${t.update.manifestCheckReport(manifest.version, manifest.target)}\n`,
          );
          if (!(await confirmUpgrade(opts.yes, t))) return;
          const applied = await applyManifestUpdate({
            manifestBytes,
            registryBase,
            dataRoot,
            installDir: resident!.installDir,
            installed: resident!.stamp,
          });
          process.stdout.write(
            `Hot-activated ${applied.version} (${applied.target}, main: ${applied.main}, mode: ${applied.outcome.mode}, web: ${applied.outcome.web.rev})\n`,
          );
          if (!applied.outcome.persisted) {
            process.stderr.write(
              "warning: hot activation is live, but persistence to harness.json failed; a restart will revert.\n",
            );
          }
          return;
        }
        const current = VERSION;
        const source = parseDownloadSource(process.env.PENGUIN_DOWNLOAD_SOURCE);
        if (!source) throw new Error(t.update.invalidDownloadSource());
        const release = await resolveRelease(source, opts.release, t);
        const target = release.version;
        const modulePath = selfPath();
        const defaultInstallDir = path.join(homedir(), ".penguin");
        const plan = planUpdate({
          current,
          target,
          ...(opts.check !== undefined ? { check: opts.check } : {}),
          install: detectInstall(modulePath, { electron: process.versions.electron !== undefined }),
          modulePath,
          platform: process.platform,
          defaultInstallDir,
        });

        if (plan.action === "report") {
          process.stdout.write(`${t.update.checkReport(plan.current, plan.target)}\n`);
          process.stdout.write(
            `${plan.comparison > 0 ? t.update.upgradeAvailable(plan.target) : plan.comparison < 0 ? t.update.targetIsOlder(plan.target) : t.update.upToDate(plan.current)}\n`,
          );
          return;
        }
        if (plan.action === "up-to-date") {
          process.stdout.write(`${t.update.upToDate(plan.current)}\n`);
          return;
        }
        if (plan.action === "refuse") {
          process.stdout.write(`${refusalMessage(plan, t)}\n`);
          return;
        }

        // --- npm global install ---
        if (plan.action === "npm") {
          process.stdout.write(
            `${t.update.planNpm(current, target, plan.manager, `${plan.command} ${plan.args.join(" ")}`)}\n`,
          );
          if (!(await confirmUpgrade(opts.yes, t))) return;
          const code = await run(plan.command, plan.args, {});
          process.stdout.write(`${code === 0 ? t.update.done(target) : t.update.failed()}\n`);
          if (code !== 0) process.exitCode = 1;
          return;
        }

        // --- tarball install: re-run the installer, preserving this install's shape ---
        const installDir = plan.installDir;
        const hasBundledNode = existsSync(path.join(installDir, "node"));
        process.stdout.write(
          `${t.update.planTarball(current, target, installDir, !hasBundledNode)}\n`,
        );
        if (!(await confirmUpgrade(opts.yes, t))) return;

        const explicitBaseValue = process.env.PENGUIN_DOWNLOAD_BASE_URL;
        const explicitFallbackValue = process.env.PENGUIN_DOWNLOAD_FALLBACK_BASE_URL;
        let candidates: InstallerCandidate[];
        if (explicitBaseValue) {
          const explicitBase = normalizeHttpsBaseUrl(explicitBaseValue);
          if (!explicitBase)
            throw new Error(t.update.downloadBaseMustBeHttps("PENGUIN_DOWNLOAD_BASE_URL"));
          let explicitFallback: string | undefined;
          if (explicitFallbackValue) {
            const normalizedFallback = normalizeHttpsBaseUrl(explicitFallbackValue);
            if (!normalizedFallback)
              throw new Error(
                t.update.downloadBaseMustBeHttps("PENGUIN_DOWNLOAD_FALLBACK_BASE_URL"),
              );
            explicitFallback = normalizedFallback;
          }
          candidates = [configuredInstallerCandidate(explicitBase, explicitFallback)];
        } else {
          candidates = installerCandidates(source, release);
        }
        const downloaded = await downloadInstaller(candidates);
        if (!downloaded) {
          const sources = candidates.map((candidate) => candidate.source);
          process.stdout.write(`${t.update.installerFetchFailed(sources)}\n`);
          process.exitCode = 1;
          return;
        }

        // A private 0700 directory with an unpredictable name, never a fixed path in the shared
        // world-writable temp dir: nobody else can pre-create this path as a symlink to overwrite,
        // or swap the file out between the write below and the spawn. `wx` refuses to truncate an
        // existing entry rather than inheriting its mode and owner. It is outside installDir on
        // purpose — the installer replaces that tree, and a shell script deleted mid-execution is
        // not something to rely on.
        const scriptDir = mkdtempSync(path.join(tmpdir(), "penguin-update-"));
        const scriptPath = path.join(scriptDir, "install.sh");
        writeFileSync(scriptPath, downloaded.script, { mode: 0o700, flag: "wx" });

        const { args, env } = buildInstallerInvocation({
          scriptPath,
          installDir,
          hasBundledNode,
          defaultInstallDir,
          version: target,
          ...payloadSourceEnv(downloaded.candidate, Boolean(explicitBaseValue)),
        });
        // Past this point the installer may delete the tree this process runs from. Everything below
        // is already-loaded code and already-resolved strings: no import, no file read, no re-entry.
        const code = await run("sh", args, env);
        // Safe only here: `close` has fired, so the child `sh` has exited and nothing is still
        // reading the script (install.sh runs to completion synchronously and backgrounds nothing —
        // it does its own `trap 'rm -rf "$TMP"' EXIT` cleanup and then returns). Deleting it any
        // earlier would pull the script out from under a running interpreter. `force` keeps a
        // failed cleanup from turning a successful upgrade into an error.
        rmSync(scriptDir, { recursive: true, force: true });
        process.stdout.write(`${code === 0 ? t.update.done(target) : t.update.failed()}\n`);
        if (code !== 0) process.exitCode = 1;
      },
    );
}

/**
 * How the confirmation gate resolves, decided before any I/O: `--yes` proceeds outright, a
 * non-interactive stdio pair has to be *told* rather than asked — a prompt nobody can answer would
 * hang the upgrade forever in a pipe or a CI job — and anything else gets the interactive prompt.
 *
 * Pure, so the "must pass --yes" path is testable without a pseudo-terminal.
 */
export function confirmationMode(
  yes: boolean | undefined,
  interactive: boolean,
): "proceed" | "needs-yes" | "prompt" {
  if (yes) return "proceed";
  return interactive ? "prompt" : "needs-yes";
}

/**
 * Confirmation gate: `--yes` skips it; a non-TTY input must pass `--yes` rather than hang. The
 * input is the terminal: stdin, or the console where the runtime was given no stdin
 * (console-input.ts).
 */
async function confirmUpgrade(yes: boolean | undefined, t: CliMessages): Promise<boolean> {
  if (yes) return true;
  const input = terminalInput();
  try {
    const mode = confirmationMode(yes, Boolean(input.stream.isTTY && process.stdout.isTTY));
    if (mode === "needs-yes") {
      process.stdout.write(`${t.update.needsYes()}\n`);
      return false;
    }
    if (await confirmYes(t.update.confirm(), input.stream)) return true;
    process.stdout.write(`${t.update.cancelled()}\n`);
    return false;
  } finally {
    input.release();
  }
}

/** `penguin update`. */
@Component({
  contributes: {
    "CliCommandsModule.commands": [
      {
        id: "cli.update",
        key: "update",
        summary: {
          en: "Upgrade this PenguinHarness install in place",
          zh: "原地升级当前的 PenguinHarness 安装",
        },
      },
    ],
  },
})
export class UpdateCommand {
  @Bind("cli.update") command!: CliCommandCode<CliMessages>;
  setup() {
    this.command = {
      register: (command, ctx) => {
        registerUpdateCommand(node(command), ctx.messages);
      },
    };
  }
}
