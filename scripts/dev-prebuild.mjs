#!/usr/bin/env node
/**
 * Serialized dev prestep: ensure dependencies are installed, then build what the dev
 * servers consume: packages/core, and what the `penguin` a dev server hands the Agents it runs
 * and puts first in its terminals needs. That shim (`<root>/bin/penguin`) runs the CLI's
 * SOURCE through tsx while the server runs from source, so CLI edits show up without a
 * restart; but the CLI imports modules of packages/server at runtime (the lock, the token
 * minting, the version report…) from the server's dist, which the dev server itself, running
 * its source under tsx, never builds — so the prestep builds the server too, JavaScript only
 * (PENGUIN_BUILD_JS_ONLY, see packages/server/tsup.config.ts). Before it comes packages/theme-pack,
 * which the dev server imports as source through an injected copy its build refreshes; the
 * server's build script also regenerates the interface table (src/ifaces.json) the dev server
 * reads. packages/cli and library/cli are built as well: the CLI's dist is the shim fallback
 * when source cannot run, and plugin CLI commands import library/cli's dist. So are the content
 * and code plugin packages (`@penguinharness/*` except sandbox backends and test-only packages):
 * their `build` writes the ifaces.json the plugin library reads what a plugin carries from.
 *
 * Source-consumed packages (`@prismshadow/penguin-ui`, `@prismshadow/penguin-web-plugin`,
 * `@prismshadow/penguin-hmr`, `@prismshadow/skills`, and the non-CLI `library/*` packages) are
 * excluded from the prebuild: tsx/tsup/Vite read them directly from `src/` via package exports,
 * tsconfig paths, and Vite aliases.
 *
 * The A2UI package builds with them because the Web App and server import its grammar from dist.
 *
 * Concurrency & freshness:
 * - An exclusive on-disk lock under the OS temp dir serializes concurrent invocations (`pnpm dev`
 *   launches `dev:server` and `dev:web` together). Dead or >10m locks are stolen.
 * - Install freshness is stamped with the post-install `pnpm-lock.yaml` hash (`INSTALL_STAMP`),
 *   and `@prismshadow/penguin-ui` is verified to link directly to `packages/ui` across consumers.
 * - Build freshness is stamped with a SHA-256 content hash of the prebuilt closure inputs
 *   (`BUILD_STAMP`) plus output-presence checks, so unchanged restarts and frontend-only edits
 *   skip rebuilding without risking stale artifacts, while a concurrent waiter aborts immediately
 *   when the leader fails.
 *
 * Usage: `node scripts/dev-prebuild.mjs` or `node scripts/dev-prebuild.mjs --install-only`.
 */
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSTALL_ONLY = process.argv.includes("--install-only");

// Lock and stamps live in the OS temp dir keyed by the repo path (NOT under node_modules:
// they must exist before the first install, and per-checkout isolation comes from the key).
const KEY = createHash("sha1").update(ROOT).digest("hex").slice(0, 12);
const LOCK_DIR = path.join(os.tmpdir(), `penguin-dev-${KEY}.lock`);
const PID_FILE = path.join(LOCK_DIR, "pid");
const INSTALL_STAMP = path.join(os.tmpdir(), `penguin-dev-${KEY}.install-stamp`);
const BUILD_STAMP = path.join(os.tmpdir(), `penguin-dev-${KEY}.build-stamp`);
const STALE_LOCK_MS = 10 * 60 * 1000; // no install+build takes 10 minutes; older locks are leftovers
const FAIL_COOLDOWN_MS = 10_000;
const VITE_STAMP = path.join(os.tmpdir(), `penguin-dev-${KEY}.vite-stamp`);
const WEB_VITE_CACHE = path.join(ROOT, "packages", "web", "node_modules", ".vite");

const UI_CONSUMERS = [
  "packages/web",
  "packages/landing",
  "packages/docs",
  "packages/ui-gallery",
  "packages/server",
  "library/messaging",
];

const PREBUILD_PACKAGES = ["amsp", "a2ui", "core", "hmr", "skills", "theme-pack", "server", "cli"];
const GENERATED_INPUT_NAMES = new Set([
  "ifaces.json",
  "cli-ifaces.json",
  "cli-modules.gen.ts",
  "cli-commands.gen.ts",
]);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function holderAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** One attempt to take the lock; on failure, steal it if the holder crashed. */
function tryAcquire() {
  try {
    mkdirSync(LOCK_DIR); // atomic: EEXIST when someone else holds it
    writeFileSync(PID_FILE, String(process.pid));
    return true;
  } catch (err) {
    if (err.code !== "EEXIST") throw err;
    let holder = NaN;
    try {
      holder = Number(readFileSync(PID_FILE, "utf8"));
    } catch {
      // pid not written yet (or lock just released) — retry on the next poll
    }
    let age = 0;
    try {
      age = Date.now() - statSync(LOCK_DIR).mtimeMs;
    } catch {
      return false; // lock vanished between checks — retry
    }
    if ((Number.isFinite(holder) && !holderAlive(holder)) || age > STALE_LOCK_MS) {
      rmSync(LOCK_DIR, { recursive: true, force: true });
    }
    return false;
  }
}

const release = () => rmSync(LOCK_DIR, { recursive: true, force: true });

function readText(file) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return null;
  }
}

/**
 * Content fingerprint of the injected workspace deps' build output (plugins and the core and A2UI dists):
 * every file's bytes are hashed — chunk renames alone would not do, because tsup's entry
 * outputs keep stable filenames and hold entry-resident code, so an equal-length change
 * there would slip past a path+size check. mtimes are deliberately excluded (tsup runs
 * with clean:true, so every rebuild rewrites them even when nothing changed). The two
 * dist trees are a few MB, so this stays well under the cost of anything else here.
 */
function injectedDistFingerprint() {
  const parts = [];
  for (const rel of ["packages/core/dist", "packages/a2ui/dist"]) {
    const base = path.join(ROOT, rel);
    try {
      for (const entry of readdirSync(base, { recursive: true, withFileTypes: true })) {
        if (!entry.isFile()) continue;
        const abs = path.join(entry.parentPath, entry.name);
        const digest = createHash("sha256").update(readFileSync(abs)).digest("hex");
        parts.push(`${rel}/${path.relative(base, abs)}:${digest}`);
      }
    } catch {
      parts.push(`${rel}:missing`);
    }
  }
  return createHash("sha256").update(parts.sort().join("\n")).digest("hex");
}

/**
 * Drop Vite's dependency-prebundle cache when the injected deps' output changed.
 *
 * The workspace runs with injectWorkspacePackages, so the web app consumes skills/core as
 * snapshot copies inside node_modules/.pnpm (kept current by syncInjectedDepsAfterScripts
 * when the build above runs). Vite then prebundles those copies into
 * packages/web/node_modules/.vite/deps — and that cache is keyed by lockfile/config only,
 * never by dependency content, so a rebuilt core would keep serving the browser the OLD
 * code (e.g. a stale model catalog) until the cache is deleted. Purging only on a real
 * output change keeps the usual dev start free of Vite's re-optimize cost.
 */
function refreshViteCache() {
  const fingerprint = injectedDistFingerprint();
  if (readText(VITE_STAMP) === fingerprint) return;
  rmSync(WEB_VITE_CACHE, { recursive: true, force: true });
  writeFileSync(VITE_STAMP, fingerprint);
  console.log("[dev-prebuild] core/a2ui output changed; cleared the web Vite dep cache.");
}

/** Content hash of `pnpm-lock.yaml` under `root`. */
export function lockfileHash(root = ROOT) {
  const lock = readText(path.join(root, "pnpm-lock.yaml"));
  return createHash("sha256")
    .update(lock ?? "")
    .digest("hex");
}

function hashTree(hash, root, dir, skipDirs, skipFiles = GENERATED_INPUT_NAMES) {
  if (!existsSync(dir)) return;
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) {
        hashTree(hash, root, path.join(dir, entry.name), skipDirs, skipFiles);
      }
      continue;
    }
    if (!entry.isFile() || skipFiles.has(entry.name)) continue;
    const abs = path.join(dir, entry.name);
    hash.update(path.relative(root, abs).replaceAll("\\", "/"));
    hash.update("\0");
    hash.update(readFileSync(abs));
    hash.update("\0");
  }
}

/** Content hash of every source, manifest, config, and build script read by dev-prebuild. */
export function buildInputHash(root = ROOT) {
  const hash = createHash("sha256");
  for (const rel of [
    "package.json",
    "pnpm-lock.yaml",
    "pnpm-workspace.yaml",
    "tsconfig.base.json",
    "tsconfig.ifaces.json",
  ]) {
    const abs = path.join(root, rel);
    if (!existsSync(abs)) continue;
    hash.update(rel);
    hash.update("\0");
    hash.update(readFileSync(abs));
    hash.update("\0");
  }
  hashTree(hash, root, path.join(root, "scripts"), new Set(["node_modules", "test"]));
  for (const pkg of PREBUILD_PACKAGES) {
    hashTree(
      hash,
      root,
      path.join(root, "packages", pkg),
      new Set(["dist", "web-dist", "plugins", "node_modules"]),
    );
  }
  const uiPkg = path.join(root, "packages", "ui", "package.json");
  if (existsSync(uiPkg)) {
    hash.update("packages/ui/package.json\0");
    hash.update(readFileSync(uiPkg));
    hash.update("\0");
  }
  hashTree(hash, root, path.join(root, "packages", "ui", "src", "testing"), new Set());
  const libDir = path.join(root, "library");
  if (existsSync(libDir)) {
    for (const entry of readdirSync(libDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (!entry.isDirectory()) continue;
      hashTree(
        hash,
        root,
        path.join(libDir, entry.name),
        new Set(["dist", "node_modules", "web", "test"]),
      );
    }
  }
  const pluginsDir = path.join(root, "plugins");
  if (existsSync(pluginsDir)) {
    for (const entry of readdirSync(pluginsDir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith("sandbox-") || entry.name === "penguin-testing-electron") continue;
      hashTree(
        hash,
        root,
        path.join(pluginsDir, entry.name),
        new Set(["dist", "docs", "node_modules", "test"]),
      );
    }
  }
  return hash.digest("hex");
}

/** Whether every build artifact dev:server, dev:web, and the dev CLI require is present on disk. */
export function outputsReady(root = ROOT) {
  const required = [
    "packages/amsp/dist/index.js",
    "packages/amsp/dist/browser/source.js",
    "packages/a2ui/dist/index.js",
    "packages/core/dist/index.js",
    "packages/core/dist/penguin-kit/cli.js",
    "library/cli/dist/index.js",
    "packages/theme-pack/dist/index.js",
    "packages/server/dist/index.js",
    "packages/server/dist/cli/index.js",
    "packages/server/src/ifaces.json",
    "packages/server/plugins/package.json",
    "packages/cli/dist/penguin.js",
    "packages/cli/src/ifaces.json",
  ];
  for (const rel of required) {
    if (!existsSync(path.join(root, rel))) return false;
  }
  if (existsSync(path.join(root, "packages", "web", "node_modules"))) {
    if (
      !existsSync(
        path.join(
          root,
          "packages",
          "web",
          "node_modules",
          "@prismshadow",
          "penguin-core",
          "dist",
          "index.js",
        ),
      )
    ) {
      return false;
    }
  }
  if (existsSync(path.join(root, "packages", "cli", "node_modules"))) {
    if (
      !existsSync(
        path.join(
          root,
          "packages",
          "cli",
          "node_modules",
          "@prismshadow",
          "penguin-server",
          "dist",
          "index.js",
        ),
      )
    ) {
      return false;
    }
  }
  const pluginsDir = path.join(root, "plugins");
  if (existsSync(pluginsDir)) {
    for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith("sandbox-") || entry.name === "penguin-testing-electron") continue;
      const dir = path.join(pluginsDir, entry.name);
      const manifestPath = path.join(dir, "package.json");
      if (!existsSync(manifestPath)) continue;
      if (!existsSync(path.join(dir, "ifaces.json"))) return false;
      const pkg = JSON.parse(readText(manifestPath) ?? "{}");
      if (typeof pkg.main === "string" && !existsSync(path.join(dir, pkg.main))) return false;
    }
  }
  return true;
}

/**
 * Verify that `@prismshadow/penguin-ui` is linked to `packages/ui` rather than an injected
 * copy under `node_modules/.pnpm` (see `pnpm-workspace.yaml` beside `injectWorkspacePackages`).
 * An injected copy carries only `files` (`dist/`), omitting `src/`, which breaks consumers
 * importing TypeScript source exports such as `@prismshadow/penguin-ui/chat-markdown`.
 */
export function verifyUiWorkspaceLink(root = ROOT) {
  const expected = path.join(root, "packages", "ui");
  let expectedReal = expected;
  try {
    expectedReal = realpathSync(expected);
  } catch {
    // keep expected
  }
  for (const consumer of UI_CONSUMERS) {
    const link = path.join(root, consumer, "node_modules", "@prismshadow", "penguin-ui");
    if (!existsSync(link)) continue;
    let actual;
    try {
      actual = realpathSync(link);
    } catch {
      return false;
    }
    if (actual !== expectedReal) {
      console.error(
        `[dev-prebuild] ${consumer}: @prismshadow/penguin-ui resolved to ${actual} instead of ${expectedReal}; ` +
          "align its peer dependency set (e.g. supports-color in packages/ui/package.json — see pnpm-workspace.yaml).",
      );
      return false;
    }
  }
  return true;
}

/**
 * Ensure `pnpm install` is current: runs it when node_modules is missing or the
 * pnpm-lock.yaml hash differs from the last stamped install.
 */
function ensureInstalled() {
  if (existsSync(path.join(ROOT, "node_modules")) && readText(INSTALL_STAMP) === lockfileHash()) {
    return { ok: verifyUiWorkspaceLink(), installed: false };
  }
  console.log("[dev-prebuild] dependencies missing or lockfile changed; running pnpm install...");
  // shell on Windows: pnpm is a .cmd shim there, which Node refuses to spawn shell-less (CVE-2024-27980).
  const res =
    process.platform === "win32"
      ? spawnSync("pnpm install", { cwd: ROOT, stdio: "inherit", shell: true })
      : spawnSync("pnpm", ["install"], { cwd: ROOT, stdio: "inherit" });
  if (res.status !== 0) return { ok: false, installed: false };
  // Re-hash after install: when a manifest changed, `pnpm install` updates pnpm-lock.yaml on disk,
  // so stamping the pre-install hash would make the next invocation re-run `pnpm install`.
  writeFileSync(INSTALL_STAMP, lockfileHash());
  return { ok: verifyUiWorkspaceLink(), installed: true };
}

function sourceOnlyLibrarySelectors(root = ROOT) {
  const libDir = path.join(root, "library");
  if (!existsSync(libDir)) return [];
  const selectors = [];
  for (const entry of readdirSync(libDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (!entry.isDirectory() || entry.name === "cli") continue;
    const pkg = readText(path.join(libDir, entry.name, "package.json"));
    if (pkg === null) continue;
    const name = JSON.parse(pkg).name;
    if (typeof name === "string") selectors.push(`!${name}`);
  }
  return selectors;
}

/**
 * The pnpm filter selectors for `dev-prebuild`: build core, amsp, a2ui, theme-pack, server,
 * cli, library/cli, and the shipped/content `@penguinharness/*` plugins, while excluding packages
 * consumed directly from TypeScript source (`penguin-ui`, `penguin-web-plugin`, `penguin-hmr`,
 * `skills`, non-CLI `library/*`) as well as sandbox backends and Electron test harnesses.
 */
const DEV_PREBUILD_SELECTORS = [
  "@prismshadow/penguin-server...",
  "@prismshadow/penguin-cli...",
  "!@prismshadow/penguin-ui",
  "!@prismshadow/penguin-web-plugin",
  "!@prismshadow/penguin-hmr",
  "!@prismshadow/skills",
  ...sourceOnlyLibrarySelectors(),
  "@penguinharness/*",
  "!@penguinharness/sandbox-*",
  "!@penguinharness/penguin-testing-electron",
];

/** The same selection as pnpm arguments: `--filter <selector>` for each selector. */
export const DEV_PREBUILD_FILTERS = DEV_PREBUILD_SELECTORS.flatMap((f) => ["--filter", f]);

function readBuildStamp() {
  const raw = readText(BUILD_STAMP);
  if (raw === null) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      parsed !== null &&
      typeof parsed === "object" &&
      (parsed.status === "ok" || parsed.status === "fail") &&
      typeof parsed.hash === "string"
    ) {
      return parsed;
    }
  } catch {
    // ignore legacy or partial stamp
  }
  return null;
}

function writeBuildStamp(status, hash) {
  writeFileSync(BUILD_STAMP, JSON.stringify({ status, hash }));
}

if (
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  let announced = false;
  while (!tryAcquire()) {
    if (!announced) console.log("[dev-prebuild] another dev prestep is running; waiting...");
    announced = true;
    await sleep(500);
  }
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    process.on(sig, () => {
      release();
      process.exit(1);
    });
  }

  let exitCode = 1;
  try {
    const stamp = readBuildStamp();
    let stampAge = Infinity;
    try {
      stampAge = Date.now() - statSync(BUILD_STAMP).mtimeMs;
    } catch {
      // no stamp yet — build
    }
    const inputHash = INSTALL_ONLY ? "" : buildInputHash();
    if (
      announced &&
      stamp?.status === "fail" &&
      stampAge < FAIL_COOLDOWN_MS &&
      (INSTALL_ONLY || stamp.hash === inputHash)
    ) {
      console.error("[dev-prebuild] concurrent dev prestep failed; aborting.");
      exitCode = 1;
    } else {
      const install = ensureInstalled();
      if (!install.ok) {
        writeBuildStamp("fail", inputHash);
        exitCode = 1;
      } else if (INSTALL_ONLY) {
        exitCode = 0;
      } else if (
        !install.installed &&
        stamp?.status === "ok" &&
        stamp.hash === inputHash &&
        outputsReady()
      ) {
        console.log("[dev-prebuild] deps and plugins are up to date; skipping build.");
        // Verify the Vite dep cache matches the injected deps on disk even when skipping.
        refreshViteCache();
        exitCode = 0;
      } else {
        console.log(
          "[dev-prebuild] building the server and CLI workspace dependencies, the CLI, and the plugins' tables...",
        );
        // One build over the required runtime closure in dependency order (scripts/ci-build.mjs
        // builds each dependency cycle after the cycles it imports). Through each package's
        // `build` script so syncInjectedDepsAfterScripts refreshes injected copies (core, a2ui,
        // theme-pack, server).
        const ciBuild = path.join(ROOT, "scripts", "ci-build.mjs");
        const res = spawnSync(process.execPath, [ciBuild, DEV_PREBUILD_SELECTORS.join(",")], {
          cwd: ROOT,
          stdio: "inherit",
          // Declarations for the server and theme-pack take most of their build and nothing at
          // runtime reads them; earlier declarations on disk are kept (`clean: ["!**/*.d.ts"]`).
          env: { ...process.env, PENGUIN_BUILD_JS_ONLY: "1" },
        });
        // The preinstalled plugins' server modules load from the builtin prefix beside the
        // server's entry: stage it from the builds just made (scripts/stage-dev-plugins.mjs).
        const staged =
          res.status === 0
            ? spawnSync(process.execPath, [path.join(ROOT, "scripts", "stage-dev-plugins.mjs")], {
                cwd: ROOT,
                stdio: "inherit",
              })
            : res;
        if (staged.status === 0) {
          writeBuildStamp("ok", inputHash);
          refreshViteCache();
        } else {
          writeBuildStamp("fail", inputHash);
        }
        exitCode = staged.status ?? 1;
      }
    }
  } finally {
    release();
  }
  process.exit(exitCode);
}
