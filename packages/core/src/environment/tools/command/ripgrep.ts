/**
 * Bundled `rg` (ripgrep) fallback resolution for command sessions.
 *
 * `@vscode/ripgrep` declares per-platform `optionalDependencies` (`@vscode/ripgrep-<os>-<cpu>`),
 * each carrying a standalone `bin/rg` (`bin/rg.exe` on Windows) with no postinstall download; on
 * our supported Linux release architectures (`linux-x64` and `linux-arm64`), those binaries are
 * static musl builds with no runtime glibc dependency. Putting the binary's directory at the END
 * of `PATH` (see `pathShellPrefix` / `appendPathEnv`) makes `rg` work on clean machines and bare
 * Windows while keeping any `rg` already on the user's `PATH` in front of it.
 *
 * Resolution tries up to four module / asset anchors in order, matching `pty-module.ts`:
 * 1. This module's own graph (`import.meta.url`) — source checkouts, SDK embedders, `npm install`,
 *    plus `@prismshadow/penguin-core/kernel` when `core` is inlined into `@prismshadow/penguin-cli`.
 * 2. The process entry (`process.argv[1]`) — a hot-pushed platform bundle running inside an
 *    installed CLI or desktop app that already carries this machine's `@vscode/ripgrep`.
 * 3. The active HMR assets source registered by the hosting server (`setRipgrepAssetsSource`),
 *    unpacking `archives/ripgrep.tgz` on demand for hot pushes to pre-feature installs and remote
 *    machine install images (`scripts/deploy.mjs`).
 * 4. For a standalone CLI bundle imported directly from `<hmrDir>/store/cli/<sha>.mjs`, the
 *    sibling `<hmrDir>/harness.json` -> `<assetsDir>` (reading `.unpacked` when materialized, or
 *    extracting the target binary directly from `<assetsDir>/archives/ripgrep*.tgz` into the safe
 *    cache directory when the store has not yet been unpacked by a server).
 */
import { createHash } from "node:crypto";
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

/** Injection seams for unit tests; production callers use {@link bundledRipgrepDir}. */
export interface ResolveBundledRipgrepOptions {
  platform?: NodeJS.Platform;
  arch?: string;
  argv1?: string | undefined;
  /** Override for `import.meta.url` in unit tests exercising standalone HMR store layouts. */
  selfUrl?: string;
  /** Candidate `require` factories, tried in order until one resolves an executable `rg`. */
  sources?: readonly (() => NodeJS.Require)[];
  /** Whether a resolved binary path can be executed on this host. */
  isExecutable?: (filePath: string) => boolean;
  /** Preferred cache directory used when relocating `/tmp` (AppImage) or delimiter-bearing paths. */
  cacheBaseDir?: string;
}

interface RipgrepAssetsState {
  registeredAssetsSource: (() => NodeJS.Require) | null;
  generation: number;
}

const RIPGREP_ASSETS_STATE = Symbol.for("@prismshadow/penguin-core/environment:ripgrep-assets");

function ripgrepAssetsState(): RipgrepAssetsState {
  const g = globalThis as Record<symbol, RipgrepAssetsState | undefined>;
  let state = g[RIPGREP_ASSETS_STATE];
  if (state === undefined) {
    state = { registeredAssetsSource: null, generation: 0 };
    g[RIPGREP_ASSETS_STATE] = state;
  }
  return state;
}

let cached: string | null | undefined;
let cachedGeneration = -1;

/**
 * Registers (or clears) the hosting server's HMR unpacked-assets `require` factory so hot-pushed
 * builds and remote install images resolve `@vscode/ripgrep` from `archives/ripgrep.tgz` when
 * neither the bundle graph nor the pre-feature host program carries it. Shared across bundled
 * copies of `@prismshadow/penguin-core` in the same process and invalidates every copy's cached
 * lookup.
 */
export function setRipgrepAssetsSource(source: (() => NodeJS.Require) | null): void {
  const state = ripgrepAssetsState();
  state.registeredAssetsSource = source;
  state.generation += 1;
  cached = undefined;
  cachedGeneration = -1;
}

function defaultIsExecutable(filePath: string, platform: NodeJS.Platform): boolean {
  if (platform === "win32") return existsSync(filePath);
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function isAbsoluteForPlatform(p: string, platform: NodeJS.Platform): boolean {
  return platform === "win32" ? path.win32.isAbsolute(p) : path.posix.isAbsolute(p);
}

function isLinuxTmpPath(p: string): boolean {
  if (p === "/tmp" || p.startsWith("/tmp/")) return true;
  try {
    const real = realpathSync(p);
    return real === "/tmp" || real.startsWith("/tmp/");
  } catch {
    return false;
  }
}

function homeCacheBaseDir(platform: NodeJS.Platform): string {
  const home = os.homedir();
  if (platform === "win32") return path.win32.join(home, "AppData", "Local");
  if (platform === "darwin") return path.posix.join(home, "Library", "Caches");
  return path.posix.join(home, ".cache");
}

function cacheBaseCandidates(platform: NodeJS.Platform, preferred?: string): string[] {
  const list: string[] = [];
  if (preferred !== undefined && preferred !== "") list.push(preferred);
  if (platform === "win32" && process.env.LOCALAPPDATA) {
    list.push(process.env.LOCALAPPDATA);
  } else if (platform !== "win32" && platform !== "darwin" && process.env.XDG_CACHE_HOME) {
    list.push(process.env.XDG_CACHE_HOME);
  }
  list.push(homeCacheBaseDir(platform));
  return [...new Set(list)];
}

function stageBytesIntoSafeCache(
  bytes: Buffer,
  platform: NodeJS.Platform,
  preferredCacheBase?: string,
): string | null {
  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  const delim = pathImpl.delimiter;
  const binaryName = platform === "win32" ? "rg.exe" : "rg";
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);

  for (const base of cacheBaseCandidates(platform, preferredCacheBase)) {
    if (!isAbsoluteForPlatform(base, platform) || base.includes(delim)) continue;
    if (platform === "linux" && isLinuxTmpPath(base)) continue;
    const targetDir = pathImpl.join(base, "penguin-harness", "bin", `rg-${hash}`);
    if (targetDir.includes(delim)) continue;
    try {
      mkdirSync(targetDir, { recursive: true });
      if (platform === "linux" && isLinuxTmpPath(targetDir)) continue;
      const targetBin = pathImpl.join(targetDir, binaryName);
      if (!existsSync(targetBin)) {
        const tmp = `${targetBin}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
        rmSync(tmp, { force: true });
        writeFileSync(tmp, bytes);
        if (platform !== "win32") chmodSync(tmp, 0o755);
        renameSync(tmp, targetBin);
      } else if (platform !== "win32") {
        try {
          accessSync(targetBin, constants.X_OK);
        } catch {
          chmodSync(targetBin, 0o755);
        }
      }
      return targetDir;
    } catch {
      continue;
    }
  }
  return null;
}

/**
 * Extracts one exact member's bytes from a gzipped POSIX ustar `.tgz` archive using Node's
 * built-in `zlib` so `core` needs no runtime `tar` dependency for standalone HMR CLI stores.
 */
function readMemberFromTgz(tgzFile: string, wantedPath: string): Buffer | null {
  const raw = zlib.gunzipSync(readFileSync(tgzFile));
  let offset = 0;
  let paxPath: string | null = null;
  while (offset + 512 <= raw.length) {
    const header = raw.subarray(offset, offset + 512);
    offset += 512;
    if (header.every((b) => b === 0)) break;
    const cstr = (start: number, len: number): string => {
      const slice = header.subarray(start, start + len);
      const nul = slice.indexOf(0);
      return slice.subarray(0, nul === -1 ? slice.length : nul).toString("utf8");
    };
    const name = cstr(0, 100);
    const prefix = cstr(345, 155);
    const sizeOctal = cstr(124, 12).trim();
    const size = sizeOctal === "" ? 0 : Number.parseInt(sizeOctal, 8);
    if (!Number.isFinite(size) || size < 0 || offset + size > raw.length) return null;
    const typeFlag = header[156];
    const body = raw.subarray(offset, offset + size);
    offset += Math.ceil(size / 512) * 512;

    if (typeFlag === 0x78 /* 'x' PAX extended header */) {
      const text = body.toString("utf8");
      const m = /(?:^|\n)\d+ path=([^\n]+)\n/.exec(text);
      if (m) paxPath = m[1]!;
      continue;
    }
    const fullName = (paxPath ?? (prefix ? `${prefix}/${name}` : name)).replace(/^\.\//, "");
    paxPath = null;
    if ((typeFlag === 0 || typeFlag === 0x30) /* '0' */ && fullName === wantedPath) {
      return Buffer.from(body);
    }
  }
  return null;
}

function resolveStandaloneHmrStoreDir(
  selfUrl: string,
  platform: NodeJS.Platform,
  arch: string,
  preferredCacheBase: string | undefined,
  isExecutable: (filePath: string) => boolean,
): string | null {
  let selfFile: string;
  try {
    selfFile = fileURLToPath(selfUrl);
  } catch {
    return null;
  }
  // `<hmrDir>/store/<kind>/<sha>.mjs` -> `<hmrDir>/harness.json`
  const storeDir = path.dirname(path.dirname(selfFile));
  if (path.basename(storeDir) !== "store") return null;
  const hmrDir = path.dirname(storeDir);
  let relDir: string | undefined;
  for (const manifestName of ["harness.json", "manifest.json"]) {
    const manifestPath = path.join(hmrDir, manifestName);
    if (!existsSync(manifestPath)) continue;
    try {
      const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as {
        assets?: { dir?: string };
      };
      if (parsed.assets?.dir) {
        relDir = parsed.assets.dir;
        break;
      }
    } catch {
      continue;
    }
  }
  if (!relDir) return null;

  const assetsDir = path.join(hmrDir, ...relDir.split("/"));
  const binaryName = platform === "win32" ? "rg.exe" : "rg";
  const targetSubpath = `@vscode/ripgrep-${platform}-${arch}/bin/${binaryName}`;

  const unpacked = path.join(assetsDir, ".unpacked");
  for (const root of existsSync(path.join(unpacked, ".complete"))
    ? [unpacked, assetsDir]
    : [assetsDir]) {
    try {
      const req = createRequire(path.join(root, "index.mjs"));
      const candidate = resolveThroughWrapperOrDirect(req, targetSubpath);
      if (candidate !== null && isExecutable(candidate)) {
        const safe = ensureSafeRipgrepDir(candidate, platform, preferredCacheBase);
        if (safe !== null) return safe;
      }
    } catch {
      // Fall through to reading compressed archives below.
    }
  }

  const archivesDir = path.join(assetsDir, "archives");
  if (!existsSync(archivesDir)) return null;
  try {
    const archives = readdirSync(archivesDir)
      .filter((n) => n.startsWith("ripgrep") && n.endsWith(".tgz"))
      .sort();
    const wantedMember = `node_modules/${targetSubpath}`;
    for (const archive of archives) {
      const bytes = readMemberFromTgz(path.join(archivesDir, archive), wantedMember);
      if (bytes === null) continue;
      const stagedDir = stageBytesIntoSafeCache(bytes, platform, preferredCacheBase);
      if (stagedDir !== null && isExecutable(path.join(stagedDir, binaryName))) {
        return stagedDir;
      }
    }
  } catch {
    return null;
  }
  return null;
}

function defaultSources(selfUrl: string, argv1: string | undefined): Array<() => NodeJS.Require> {
  const list: Array<() => NodeJS.Require> = [() => createRequire(selfUrl)];
  if (argv1 !== undefined && path.isAbsolute(argv1)) {
    list.push(() => createRequire(argv1));
  }
  const { registeredAssetsSource } = ripgrepAssetsState();
  if (registeredAssetsSource !== null) {
    list.push(registeredAssetsSource);
  }
  return list;
}

function resolveThroughWrapperOrDirect(req: NodeJS.Require, targetSubpath: string): string | null {
  try {
    // `@vscode/ripgrep` defines `exports` with `.` (`./lib/index.js`) alone, so resolving `.`
    // locates the package without executing `lib/index.js` or hitting `ERR_PACKAGE_PATH_NOT_EXPORTED`.
    const wrapperEntry = req.resolve("@vscode/ripgrep");
    const wrapperPkg = path.resolve(path.dirname(wrapperEntry), "..", "package.json");
    return createRequire(wrapperPkg).resolve(targetSubpath);
  } catch {
    // Fall through to a direct lookup for hoisted / staged layouts without the wrapper.
  }
  try {
    return req.resolve(targetSubpath);
  } catch {
    return null;
  }
}

function resolveFromAnchor(req: NodeJS.Require, targetSubpath: string): string | null {
  const direct = resolveThroughWrapperOrDirect(req, targetSubpath);
  if (direct !== null) return direct;
  // When `@prismshadow/penguin-cli` inlines `core` under pnpm's isolated layout, `import.meta.url`
  // sits inside `packages/cli/dist/`. `@prismshadow/penguin-core/kernel` exposes a `"default"`
  // export condition that `createRequire` can resolve without `ERR_PACKAGE_PATH_NOT_EXPORTED`.
  try {
    const coreKernelEntry = req.resolve("@prismshadow/penguin-core/kernel");
    return resolveThroughWrapperOrDirect(createRequire(coreKernelEntry), targetSubpath);
  } catch {
    return null;
  }
}

function needsRelocation(dir: string, platform: NodeJS.Platform): boolean {
  const pathImpl = platform === "win32" ? path.win32 : path.posix;
  if (!isAbsoluteForPlatform(dir, platform) || dir.includes(pathImpl.delimiter)) return true;
  if (platform === "linux" && isLinuxTmpPath(dir)) return true;
  return false;
}

/**
 * Copies `binaryPath` into a content-addressed directory under a validated absolute cache root
 * when its original path cannot safely or reliably appear on `PATH` (see {@link needsRelocation}).
 */
export function ensureSafeRipgrepDir(
  binaryPath: string,
  platform: NodeJS.Platform = process.platform,
  preferredCacheBase?: string,
): string | null {
  const dir = (platform === "win32" ? path.win32 : path.posix).dirname(binaryPath);
  if (!needsRelocation(dir, platform)) return dir;
  try {
    return stageBytesIntoSafeCache(readFileSync(binaryPath), platform, preferredCacheBase);
  } catch {
    return null;
  }
}

/**
 * Resolves the directory holding the bundled `rg` (`rg.exe` on Windows), or `null` when no
 * bundled binary is installed or executable for `(platform, arch)`.
 */
export function resolveBundledRipgrepDir(opts: ResolveBundledRipgrepOptions = {}): string | null {
  const platform = opts.platform ?? process.platform;
  const arch = opts.arch ?? process.arch;
  const selfUrl = opts.selfUrl ?? import.meta.url;
  const binaryName = platform === "win32" ? "rg.exe" : "rg";
  const targetSubpath = `@vscode/ripgrep-${platform}-${arch}/bin/${binaryName}`;
  const isExecutable = opts.isExecutable ?? ((p: string) => defaultIsExecutable(p, platform));
  const sources =
    opts.sources ?? defaultSources(selfUrl, "argv1" in opts ? opts.argv1 : process.argv[1]);

  for (const makeRequire of sources) {
    let req: NodeJS.Require;
    try {
      req = makeRequire();
    } catch {
      continue;
    }
    const candidate = resolveFromAnchor(req, targetSubpath);
    if (candidate !== null && isExecutable(candidate)) {
      const safeDir = ensureSafeRipgrepDir(candidate, platform, opts.cacheBaseDir);
      if (safeDir !== null) return safeDir;
    }
  }

  if (opts.sources === undefined) {
    return resolveStandaloneHmrStoreDir(selfUrl, platform, arch, opts.cacheBaseDir, isExecutable);
  }
  return null;
}

/** The process-wide bundled `rg` directory, resolved once; `null` when unavailable. */
export function bundledRipgrepDir(): string | null {
  const { generation } = ripgrepAssetsState();
  if (cached === undefined || cachedGeneration !== generation) {
    cached = resolveBundledRipgrepDir();
    cachedGeneration = generation;
  }
  return cached;
}
