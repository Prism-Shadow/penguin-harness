/**
 * Staging `@vscode/ripgrep` and its per-platform binary packages (`@vscode/ripgrep-<target>`).
 *
 * `packages/core` and `packages/cli` depend on `@vscode/ripgrep`, which covers source checkouts
 * and `npm install` via npm's `optionalDependencies`. Three build paths use explicit staging:
 * - `packages/desktop/scripts/build-assets.mjs` copies the host's installed `@vscode/ripgrep` +
 *   target binary into `dist/node_modules/@vscode/` (offline, zero network) along with upstream
 *   ripgrep's `LICENSE-RIPGREP-MIT`.
 * - `release.yml`, `desktop-build.yml`, and `packages/desktop` `pack:mac` / `pack` stage target
 *   `@vscode/ripgrep-<target>` tarballs verified against the exact version and `sha512` integrity
 *   recorded in `pnpm-lock.yaml`, always unpacking into a fresh directory before replacing the
 *   destination so a previous run's stale or modified files can never survive restaging.
 * - `scripts/deploy.mjs` packs `archives/ripgrep.tgz` for hot pushes and remote machine install
 *   images, staging all five release targets when reachable/cached and falling back to verified
 *   local targets when running completely offline.
 */
import { createHash } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CACHE = path.join(ROOT, "node_modules", ".cache", "penguin-ripgrep");
const tar = createRequire(path.join(ROOT, "packages", "server", "package.json"))("tar");

export const RELEASE_RIPGREP_TARGETS = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
];

const WRAPPER_FILES = ["package.json", "LICENSE", "lib/index.js"];
export const UPSTREAM_LICENSE_FILENAME = "LICENSE-RIPGREP-MIT";

/**
 * Upstream ripgrep's MIT license notice (https://github.com/BurntSushi/ripgrep/blob/master/LICENSE-MIT).
 * `@vscode/ripgrep`'s own `LICENSE` file carries Microsoft's wrapper MIT notice alone, so every
 * staged binary distribution writes `LICENSE-RIPGREP-MIT` beside `LICENSE`.
 */
export const RIPGREP_UPSTREAM_LICENSE_MIT = `The MIT License (MIT)

Copyright (c) 2015 Andrew Gallant

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
`;

function resolveWrapperDir(coreDir) {
  const coreRequire = createRequire(path.resolve(coreDir, "package.json"));
  const wrapperEntry = coreRequire.resolve("@vscode/ripgrep");
  return path.resolve(path.dirname(wrapperEntry), "..");
}

function ensureUpstreamLicenseFile(cacheDir = CACHE) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const file = path.join(cacheDir, UPSTREAM_LICENSE_FILENAME);
  if (!fs.existsSync(file) || fs.readFileSync(file, "utf8") !== RIPGREP_UPSTREAM_LICENSE_MIT) {
    fs.writeFileSync(file, RIPGREP_UPSTREAM_LICENSE_MIT, { mode: 0o644 });
  }
  return file;
}

/**
 * `[{ rel, abs, exec }]` for the host's installed `@vscode/ripgrep` and `@vscode/ripgrep-<host>`
 * resolved from `coreDir`, each `rel` relative to `node_modules/`, including `LICENSE-RIPGREP-MIT`.
 */
export function ripgrepPayload(
  coreDir,
  platform = process.platform,
  arch = process.arch,
  cacheDir = CACHE,
) {
  const wrapperDir = resolveWrapperDir(coreDir);
  const wrapperRequire = createRequire(path.join(wrapperDir, "package.json"));
  const targetPkg = `@vscode/ripgrep-${platform}-${arch}`;
  const binaryRel = platform === "win32" ? "bin/rg.exe" : "bin/rg";
  const targetManifest = wrapperRequire.resolve(`${targetPkg}/package.json`);
  const targetDir = path.dirname(targetManifest);
  const upstreamLicense = ensureUpstreamLicenseFile(cacheDir);

  const out = [];
  for (const rel of WRAPPER_FILES) {
    const abs = path.join(wrapperDir, ...rel.split("/"));
    if (fs.existsSync(abs)) {
      out.push({ rel: `@vscode/ripgrep/${rel}`, abs, exec: false });
    }
  }
  out.push({
    rel: `@vscode/ripgrep/${UPSTREAM_LICENSE_FILENAME}`,
    abs: upstreamLicense,
    exec: false,
  });
  for (const rel of ["package.json", "LICENSE", binaryRel]) {
    const abs = path.join(targetDir, ...rel.split("/"));
    if (!fs.existsSync(abs)) {
      throw new Error(`${targetDir}: missing ${rel}`);
    }
    out.push({ rel: `${targetPkg}/${rel}`, abs, exec: rel === binaryRel });
  }
  out.push({
    rel: `${targetPkg}/${UPSTREAM_LICENSE_FILENAME}`,
    abs: upstreamLicense,
    exec: false,
  });
  return out;
}

/**
 * Reads `@vscode/ripgrep`'s version and the `sha512-...` integrity of every
 * `@vscode/ripgrep-<target>@<version>` entry out of `pnpm-lock.yaml`.
 */
export function parseLockfileRipgrepPins(lockfileText) {
  const wrapperMatch =
    /^\s*'@vscode\/ripgrep@([^':]+)':\s*\r?\n\s*resolution:\s*\{integrity:\s*(sha512-[A-Za-z0-9+/=]+)\}/m.exec(
      lockfileText,
    );
  if (!wrapperMatch) {
    throw new Error("pnpm-lock.yaml holds no @vscode/ripgrep resolution");
  }
  const version = wrapperMatch[1];
  const wrapperIntegrity = wrapperMatch[2];
  const targets = new Map();
  const re = new RegExp(
    `^\\s*'@vscode\\/ripgrep-([a-z0-9-]+)@${version.replaceAll(".", "\\.")}':\\s*\\r?\\n\\s*resolution:\\s*\\{integrity:\\s*(sha512-[A-Za-z0-9+/=]+)\\}`,
    "gm",
  );
  for (const match of lockfileText.matchAll(re)) {
    targets.set(match[1], match[2]);
  }
  return { version, wrapperIntegrity, targets };
}

function verifySha512(bytes, expectedIntegrity, label) {
  const actual = `sha512-${createHash("sha512").update(bytes).digest("base64")}`;
  if (actual !== expectedIntegrity) {
    throw new Error(`${label}: integrity is ${actual}, lockfile pins ${expectedIntegrity}`);
  }
}

async function fetchVerifiedTarball(
  pkgName,
  version,
  integrity,
  cacheDir = CACHE,
  fetchImpl = fetch,
) {
  const short = pkgName.replace("@vscode/", "");
  const url = `https://registry.npmjs.org/${pkgName}/-/${short}-${version}.tgz`;
  const hashHex = createHash("sha256").update(integrity).digest("hex").slice(0, 16);
  await fsp.mkdir(cacheDir, { recursive: true });
  const cached = path.join(cacheDir, `${hashHex}-${short}-${version}.tgz`);
  if (fs.existsSync(cached)) {
    const bytes = await fsp.readFile(cached);
    verifySha512(bytes, integrity, pkgName);
    return cached;
  }
  const res = await fetchImpl(url);
  if (!res.ok) {
    throw new Error(`${url}: HTTP ${res.status}`);
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  verifySha512(bytes, integrity, pkgName);
  const tmp = `${cached}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
  await fsp.writeFile(tmp, bytes);
  await fsp.rename(tmp, cached);
  return cached;
}

async function unpackPackageTarball(tgzFile, destDir) {
  const scratch = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-rg-stage-"));
  try {
    await tar.x({ file: tgzFile, cwd: scratch, strict: true });
    const unpacked = path.join(scratch, "package");
    const staged = path.join(scratch, "out");
    await fsp.mkdir(staged, { recursive: true });
    for (const entry of await fsp.readdir(unpacked, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const abs = path.join(entry.parentPath, entry.name);
      const rel = path.relative(unpacked, abs);
      const out = path.join(staged, rel);
      await fsp.mkdir(path.dirname(out), { recursive: true });
      await fsp.copyFile(abs, out);
      const posixRel = rel.split(path.sep).join("/");
      await fsp.chmod(out, posixRel === "bin/rg" || posixRel === "bin/rg.exe" ? 0o755 : 0o644);
    }
    const upstreamPath = path.join(staged, UPSTREAM_LICENSE_FILENAME);
    await fsp.writeFile(upstreamPath, RIPGREP_UPSTREAM_LICENSE_MIT, { mode: 0o644 });
    await fsp.chmod(upstreamPath, 0o644);

    // Replace `destDir` only after all verified archive members and licenses are ready.
    await fsp.rm(destDir, { recursive: true, force: true });
    await fsp.mkdir(path.dirname(destDir), { recursive: true });
    await fsp.cp(staged, destDir, { recursive: true });
    for (const binRel of ["bin/rg", "bin/rg.exe"]) {
      const binFile = path.join(destDir, ...binRel.split("/"));
      if (fs.existsSync(binFile)) await fsp.chmod(binFile, 0o755);
    }
  } finally {
    await fsp.rm(scratch, { recursive: true, force: true });
  }
}

/**
 * Stages `@vscode/ripgrep` and the exact requested `targets` (`linux-x64`, `darwin-arm64`, …)
 * into `<nodeModulesDir>/@vscode/` exclusively from lockfile-verified tarballs, removing any
 * other `@vscode/ripgrep-*` directories and overwriting any pre-existing files so stale or
 * modified bytes can never persist across runs.
 */
export async function stageRipgrepTargets(
  nodeModulesDir,
  targets,
  { lockfilePath = path.join(ROOT, "pnpm-lock.yaml"), cacheDir = CACHE, fetchImpl = fetch } = {},
) {
  if (targets.length === 0) {
    throw new Error("stageRipgrepTargets requires at least one target");
  }
  const pins = parseLockfileRipgrepPins(await fsp.readFile(lockfilePath, "utf8"));
  for (const target of targets) {
    if (!pins.targets.has(target)) {
      throw new Error(`pnpm-lock.yaml has no @vscode/ripgrep-${target}@${pins.version} entry`);
    }
  }

  // Fetch and verify ALL tarballs up front before touching `<nodeModulesDir>/@vscode/`.
  const wrapperTgz = await fetchVerifiedTarball(
    "@vscode/ripgrep",
    pins.version,
    pins.wrapperIntegrity,
    cacheDir,
    fetchImpl,
  );
  const targetTarballs = new Map();
  for (const target of targets) {
    const pkgName = `@vscode/ripgrep-${target}`;
    targetTarballs.set(
      target,
      await fetchVerifiedTarball(
        pkgName,
        pins.version,
        pins.targets.get(target),
        cacheDir,
        fetchImpl,
      ),
    );
  }

  const vscodeScope = path.join(nodeModulesDir, "@vscode");
  await fsp.mkdir(vscodeScope, { recursive: true });
  await unpackPackageTarball(wrapperTgz, path.join(vscodeScope, "ripgrep"));

  const wantedDirs = new Set(targets.map((t) => `ripgrep-${t}`));
  for (const entry of await fsp.readdir(vscodeScope, { withFileTypes: true })) {
    if (entry.name.startsWith("ripgrep-") && !wantedDirs.has(entry.name)) {
      await fsp.rm(path.join(vscodeScope, entry.name), { recursive: true, force: true });
    }
  }

  for (const target of targets) {
    await unpackPackageTarball(
      targetTarballs.get(target),
      path.join(vscodeScope, `ripgrep-${target}`),
    );
  }
}

/**
 * Collects `[{ rel, abs, exec }]` (with `rel` under `node_modules/@vscode/…`) for `deploy.mjs`'s
 * `archives/ripgrep.tgz` push asset. Stages all five release targets from lockfile-verified
 * tarballs into a scratch directory (`cleanup()` removes it after packing); verification,
 * lockfile, and extraction errors propagate directly rather than degrading to a host-only archive.
 * An explicit `{ offlineLocalOnly: true }` (or `PENGUIN_OFFLINE_DEPLOY=1`) packs the verified
 * host target alone when running intentionally without registry access.
 */
export async function deployRipgrepArchiveEntries({
  root = ROOT,
  cacheDir = CACHE,
  fetchImpl = fetch,
  offlineLocalOnly = process.env.PENGUIN_OFFLINE_DEPLOY === "1",
} = {}) {
  if (offlineLocalOnly) {
    const entries = ripgrepPayload(
      path.join(root, "packages", "core"),
      process.platform,
      process.arch,
      cacheDir,
    ).map(({ rel, abs, exec }) => ({
      rel: `node_modules/${rel}`,
      abs,
      exec,
    }));
    return { entries, cleanup: async () => {} };
  }
  const scratch = await fsp.mkdtemp(path.join(os.tmpdir(), "penguin-deploy-rg-"));
  const cleanup = () => fsp.rm(scratch, { recursive: true, force: true });
  try {
    const nodeModulesDir = path.join(scratch, "node_modules");
    await stageRipgrepTargets(nodeModulesDir, RELEASE_RIPGREP_TARGETS, {
      lockfilePath: path.join(root, "pnpm-lock.yaml"),
      cacheDir,
      fetchImpl: (url, init) =>
        fetchImpl(url, { ...init, signal: init?.signal ?? AbortSignal.timeout(30_000) }),
    });
    const entries = [];
    const vscodeScope = path.join(nodeModulesDir, "@vscode");
    for (const entry of await fsp.readdir(vscodeScope, { recursive: true, withFileTypes: true })) {
      if (!entry.isFile()) continue;
      const abs = path.join(entry.parentPath, entry.name);
      const rel = path.relative(nodeModulesDir, abs).split(path.sep).join("/");
      const exec = rel.endsWith("/bin/rg") || rel.endsWith("/bin/rg.exe");
      entries.push({ rel: `node_modules/${rel}`, abs, exec });
    }
    return { entries, cleanup };
  } catch (err) {
    await cleanup();
    throw err;
  }
}

/**
 * The `@vscode/ripgrep-<target>` list required by `electron-builder.yml` for a desktop pack target.
 */
export function desktopPackTargets(forPlatform = process.platform) {
  if (forPlatform === "darwin" || forPlatform === "mac" || forPlatform === "--mac") {
    return ["darwin-arm64", "darwin-x64"];
  }
  if (forPlatform === "linux" || forPlatform === "--linux") {
    return ["linux-x64"];
  }
  if (forPlatform === "win32" || forPlatform === "win" || forPlatform === "--win") {
    return ["win32-x64"];
  }
  return [`${process.platform}-${process.arch}`];
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const desktopPackIdx = args.indexOf("--stage-desktop-pack");
  if (desktopPackIdx !== -1) {
    const dest = args[desktopPackIdx + 1] ?? "";
    if (!dest) {
      console.error(
        "usage: node scripts/ripgrep-payload.mjs --stage-desktop-pack <nodeModulesDir> [--platform mac|linux|win]",
      );
      process.exit(2);
    }
    const platIdx = args.indexOf("--platform");
    const platArg = platIdx === -1 ? process.platform : (args[platIdx + 1] ?? process.platform);
    const targets = desktopPackTargets(platArg);
    await stageRipgrepTargets(path.resolve(dest), targets);
    console.log(`[ripgrep-payload] staged ${targets.join(", ")} into ${dest}`);
    process.exit(0);
  }
  const stageIdx = args.indexOf("--stage");
  const targetsIdx = args.indexOf("--targets");
  const dest = stageIdx === -1 ? "" : (args[stageIdx + 1] ?? "");
  const rawTargets = targetsIdx === -1 ? "" : (args[targetsIdx + 1] ?? "");
  const targets = rawTargets
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (!dest || targets.length === 0) {
    console.error(
      "usage: node scripts/ripgrep-payload.mjs --stage <nodeModulesDir> --targets <t1,t2,...>",
    );
    process.exit(2);
  }
  await stageRipgrepTargets(path.resolve(dest), targets);
  console.log(`[ripgrep-payload] staged ${targets.join(", ")} into ${dest}`);
}
