import { createHash, randomUUID, timingSafeEqual } from "node:crypto";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import semver from "semver";
import { extractTarballToDirectory } from "@prismshadow/penguin-library-plugin/tarball";
import { writeActiveRuntimePointer } from "./pointer.js";

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._+-]+$/;
const MAX_UNPACKED_BYTES = 512 * 1024 * 1024;
const MAX_FILES = 10_000;

export type UpgradeStoreErrorCode =
  | "integrity_mismatch"
  | "invalid_manifest"
  | "platform_mismatch"
  | "invalid_version"
  | "missing_entry"
  | "compat_mismatch";

export class UpgradeStoreError extends Error {
  constructor(
    readonly code: UpgradeStoreErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "UpgradeStoreError";
  }
}

/**
 * PRFC-0012 / PRFC-0002 artifact kinds below Platform:
 *  - `runtime`: pure OS-native execution base (`<root>/runtimes/<runtime>/<ver>/`, active-only)
 *  - `hmr-layer`: resident HMR layer (`<root>/hmr/layers/<layer>/<ver>/`)
 */
export type ArtifactKind = "runtime" | "hmr-layer" | "bootloader";

export interface InstalledArtifact {
  kind: ArtifactKind;
  name: string;
  subkind: string;
  version: string;
  dir: string;
  entryPath: string;
  integrity: string;
  runtime?: string;
  runtimeRange?: string;
  electronRange?: string;
  entryIntegrity?: string;
  preloadPath?: string;
  preloadIntegrity?: string;
  hmrProtocol?: number;
  os?: string;
  arch?: string;
  installedAt: string;
}

export interface ActiveLayerPointer {
  kind: ArtifactKind;
  name: string;
  subkind: string;
  version: string;
  dir: string;
  entryPath: string;
  integrity: string;
  runtimeRange?: string;
  hmrProtocol?: number;
  activatedAt: string;
}

export function sha512Integrity(buf: Buffer): string {
  return `sha512-${createHash("sha512").update(buf).digest("base64")}`;
}

export function sha256Hex(buf: Buffer): string {
  return createHash("sha256").update(buf).digest("hex");
}

export function sha512ToBase64Url(integrity: string): string {
  if (integrity.startsWith("sha512-")) {
    const raw = Buffer.from(integrity.slice(7), "base64");
    if (raw.length !== 64) {
      throw new UpgradeStoreError("integrity_mismatch", `Malformed sha512 integrity: ${integrity}`);
    }
    return raw.toString("base64url");
  }
  if (integrity.startsWith("sha512:")) {
    const raw = Buffer.from(integrity.slice(7), "base64url");
    if (raw.length !== 64) {
      throw new UpgradeStoreError("integrity_mismatch", `Malformed sha512 integrity: ${integrity}`);
    }
    return raw.toString("base64url");
  }
  throw new UpgradeStoreError("integrity_mismatch", `Unsupported integrity format: ${integrity}`);
}

function decodeSha512Digest(expected: string): Buffer | null {
  if (expected.startsWith("sha512-")) {
    const buf = Buffer.from(expected.slice(7), "base64");
    return buf.length === 64 ? buf : null;
  }
  if (expected.startsWith("sha512:")) {
    const buf = Buffer.from(expected.slice(7), "base64url");
    return buf.length === 64 ? buf : null;
  }
  return null;
}

export function verifySha512(buf: Buffer, expected: string): boolean {
  const want = decodeSha512Digest(expected);
  if (want === null) return false;
  const got = createHash("sha512").update(buf).digest();
  return got.length === want.length && timingSafeEqual(got, want);
}

export async function computeFileSha512(filePath: string): Promise<string> {
  const hash = createHash("sha512");
  for await (const chunk of fs.createReadStream(filePath)) {
    hash.update(chunk as Buffer);
  }
  return `sha512-${hash.digest("base64")}`;
}

function assertSafeSegment(value: string, label: string): string {
  if (!value || !SAFE_SEGMENT_RE.test(value) || value === "." || value === "..") {
    throw new UpgradeStoreError("invalid_manifest", `Unsafe ${label}: ${JSON.stringify(value)}`);
  }
  return value;
}

function kindBaseDir(root: string, kind: ArtifactKind, subkind: string): string {
  const seg = assertSafeSegment(subkind, kind);
  if (kind === "runtime") return path.join(root, "runtimes", seg);
  if (kind === "bootloader") return path.join(root, "hmr", "bootloaders", seg);
  return path.join(root, "hmr", "layers", seg);
}

function resolveInside(dir: string, rel: string): string {
  if (!rel || path.isAbsolute(rel)) {
    throw new UpgradeStoreError("missing_entry", `Entry must be a relative path: ${rel}`);
  }
  const resolved = path.resolve(dir, rel);
  const prefix = path.resolve(dir) + path.sep;
  if (!resolved.startsWith(prefix)) {
    throw new UpgradeStoreError("missing_entry", `Entry escapes package directory: ${rel}`);
  }
  return resolved;
}

function atomicWriteJson(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode: 0o644 });
  fs.renameSync(tmp, filePath);
}

export interface InstallArtifactOptions {
  root: string;
  expectedKind: ArtifactKind;
  tarballPath: string;
  expectedIntegrity?: string;
  platform?: NodeJS.Platform;
  arch?: string;
  activeRuntimeVersion?: string;
  activeElectronVersion?: string;
}

interface RawPackageJson {
  name?: unknown;
  version?: unknown;
  penguin?: {
    kind?: unknown;
    runtime?: unknown;
    layer?: unknown;
    bootloader?: unknown;
    os?: unknown;
    arch?: unknown;
    entry?: unknown;
    preload?: unknown;
    runtimeRange?: unknown;
    electronRange?: unknown;
    hmrProtocol?: unknown;
  };
}

/**
 * Verifies SHA-512 integrity fail-closed, extracts via streaming `extractTarballToDirectory`,
 * validates target `(os, arch)` and SemVer compatibility, and stages into an immutable
 * directory. Does NOT flip the active pointer until handoff succeeds.
 */
export async function installArtifactFromFile(
  opts: InstallArtifactOptions,
): Promise<InstalledArtifact> {
  const actualIntegrity = await computeFileSha512(opts.tarballPath);
  if (opts.expectedIntegrity !== undefined) {
    const want = decodeSha512Digest(opts.expectedIntegrity);
    const got = decodeSha512Digest(actualIntegrity);
    if (want === null || got === null || !timingSafeEqual(got, want)) {
      throw new UpgradeStoreError(
        "integrity_mismatch",
        `Tarball integrity mismatch: expected ${opts.expectedIntegrity}, got ${actualIntegrity}`,
      );
    }
  }

  const stageRoot = path.join(opts.root, ".upgrade-staging");
  const stageDir = path.join(stageRoot, `${opts.expectedKind}-${randomUUID()}`);
  try {
    const extracted = await extractTarballToDirectory(opts.tarballPath, stageDir, {
      maxUnpackedBytes: MAX_UNPACKED_BYTES,
      maxFiles: MAX_FILES,
    });
    if (extracted.manifestText === null) {
      throw new UpgradeStoreError("invalid_manifest", "Package tarball is missing package.json");
    }
    let pkg: RawPackageJson;
    try {
      pkg = JSON.parse(extracted.manifestText) as RawPackageJson;
    } catch {
      throw new UpgradeStoreError("invalid_manifest", "Package tarball has invalid package.json");
    }

    const name = typeof pkg.name === "string" && pkg.name.length > 0 ? pkg.name : null;
    const rawVersion = typeof pkg.version === "string" ? pkg.version : null;
    if (!name || !rawVersion) {
      throw new UpgradeStoreError("invalid_manifest", "package.json requires name and version");
    }
    if (!semver.valid(rawVersion)) {
      throw new UpgradeStoreError("invalid_version", `Invalid semver version: ${rawVersion}`);
    }
    const version = assertSafeSegment(rawVersion, "version");

    const meta = pkg.penguin;
    if (!meta || typeof meta !== "object" || meta.kind !== opts.expectedKind) {
      throw new UpgradeStoreError(
        "invalid_manifest",
        `Expected penguin.kind="${opts.expectedKind}", got ${JSON.stringify(meta?.kind)}`,
      );
    }

    const targetOs = opts.platform ?? process.platform;
    const targetArch = opts.arch ?? process.arch;
    const entryRel = typeof meta.entry === "string" ? meta.entry : null;
    if (!entryRel) {
      throw new UpgradeStoreError("invalid_manifest", "penguin.entry is required");
    }

    let subkind: string;
    let runtimeName: string | undefined;
    let runtimeRange: string | undefined;
    let electronRange: string | undefined;
    let preloadRel: string | undefined;
    let hmrProtocol: number | undefined;
    let metaOs: string | undefined;
    let metaArch: string | undefined;

    if (opts.expectedKind === "runtime") {
      if (typeof meta.runtime !== "string" || !meta.runtime) {
        throw new UpgradeStoreError("invalid_manifest", "runtime package requires penguin.runtime");
      }
      if (typeof meta.os !== "string" || typeof meta.arch !== "string") {
        throw new UpgradeStoreError(
          "invalid_manifest",
          "runtime package requires penguin.os and penguin.arch",
        );
      }
      if (meta.os !== targetOs || meta.arch !== targetArch) {
        throw new UpgradeStoreError(
          "platform_mismatch",
          `Runtime package is for ${meta.os}-${meta.arch}, but host is ${targetOs}-${targetArch}`,
        );
      }
      subkind = assertSafeSegment(meta.runtime, "runtime");
      runtimeName = subkind;
      metaOs = meta.os;
      metaArch = meta.arch;
    } else if (opts.expectedKind === "bootloader") {
      if (typeof meta.bootloader !== "string" || !meta.bootloader) {
        throw new UpgradeStoreError("invalid_manifest", "bootloader package requires penguin.bootloader");
      }
      if (typeof meta.electronRange === "string") {
        if (!semver.validRange(meta.electronRange)) {
          throw new UpgradeStoreError("invalid_manifest", `Invalid penguin.electronRange: ${meta.electronRange}`);
        }
        electronRange = meta.electronRange;
        if (
          opts.activeElectronVersion !== undefined &&
          !semver.satisfies(opts.activeElectronVersion, electronRange, { includePrerelease: true })
        ) {
          throw new UpgradeStoreError(
            "compat_mismatch",
            `Bootloader ${name}@${version} requires Electron ${electronRange}, active Electron is ${opts.activeElectronVersion}`,
          );
        }
      }
      if (typeof meta.preload === "string" && meta.preload.length > 0) {
        preloadRel = meta.preload;
      }
      subkind = assertSafeSegment(meta.bootloader, "bootloader");
    } else {
      if (typeof meta.layer !== "string" || !meta.layer) {
        throw new UpgradeStoreError("invalid_manifest", "hmr-layer package requires penguin.layer");
      }
      if (typeof meta.os === "string" && meta.os !== targetOs) {
        throw new UpgradeStoreError(
          "platform_mismatch",
          `HMR layer package is for os=${meta.os}, but host is ${targetOs}`,
        );
      }
      if (typeof meta.arch === "string" && meta.arch !== targetArch) {
        throw new UpgradeStoreError(
          "platform_mismatch",
          `HMR layer package is for arch=${meta.arch}, but host is ${targetArch}`,
        );
      }
      if (typeof meta.runtimeRange === "string") {
        if (!semver.validRange(meta.runtimeRange)) {
          throw new UpgradeStoreError(
            "invalid_manifest",
            `Invalid penguin.runtimeRange: ${meta.runtimeRange}`,
          );
        }
        runtimeRange = meta.runtimeRange;
        if (
          opts.activeRuntimeVersion !== undefined &&
          !semver.satisfies(opts.activeRuntimeVersion, runtimeRange, { includePrerelease: true })
        ) {
          throw new UpgradeStoreError(
            "compat_mismatch",
            `HMR layer ${name}@${version} requires runtime ${runtimeRange}, active runtime is ${opts.activeRuntimeVersion}`,
          );
        }
      }
      if (typeof meta.hmrProtocol === "number" && Number.isInteger(meta.hmrProtocol)) {
        hmrProtocol = meta.hmrProtocol;
      }
      subkind = assertSafeSegment(meta.layer, "layer");
      runtimeName = typeof meta.runtime === "string" ? meta.runtime : undefined;
      metaOs = typeof meta.os === "string" ? meta.os : undefined;
      metaArch = typeof meta.arch === "string" ? meta.arch : undefined;
    }

    const stagedEntry = resolveInside(stageDir, entryRel);
    if (!fs.existsSync(stagedEntry) || !fs.statSync(stagedEntry).isFile()) {
      throw new UpgradeStoreError("missing_entry", `Entry file missing in tarball: ${entryRel}`);
    }
    const entryIntegrity =
      opts.expectedKind === "bootloader" ? sha512Integrity(fs.readFileSync(stagedEntry)) : undefined;
    let preloadIntegrity: string | undefined;
    if (preloadRel !== undefined) {
      const stagedPreload = resolveInside(stageDir, preloadRel);
      if (!fs.existsSync(stagedPreload) || !fs.statSync(stagedPreload).isFile()) {
        throw new UpgradeStoreError("missing_entry", `Preload file missing in tarball: ${preloadRel}`);
      }
      preloadIntegrity = sha512Integrity(fs.readFileSync(stagedPreload));
    }
    if (opts.expectedKind === "runtime" && process.platform !== "win32") {
      fs.chmodSync(stagedEntry, 0o755);
    }

    const baseDir = kindBaseDir(opts.root, opts.expectedKind, subkind);
    const finalDir = path.join(baseDir, version);
    const markerPath = path.join(finalDir, ".installed.json");

    if (fs.existsSync(markerPath)) {
      const existing = JSON.parse(fs.readFileSync(markerPath, "utf8")) as InstalledArtifact;
      if (existing.integrity === actualIntegrity && fs.existsSync(existing.entryPath)) {
        await fsp.rm(stageDir, { recursive: true, force: true });
        return existing;
      }
      const obsolete = path.join(stageRoot, `obsolete-${randomUUID()}`);
      await fsp.rename(finalDir, obsolete);
      await fsp.rm(obsolete, { recursive: true, force: true });
    } else if (fs.existsSync(finalDir)) {
      await fsp.rm(finalDir, { recursive: true, force: true });
    }

    await fsp.mkdir(baseDir, { recursive: true });
    const artifact: InstalledArtifact = {
      kind: opts.expectedKind,
      name,
      subkind,
      version,
      dir: finalDir,
      entryPath: resolveInside(finalDir, entryRel),
      integrity: actualIntegrity,
      ...(runtimeName !== undefined ? { runtime: runtimeName } : {}),
      ...(runtimeRange !== undefined ? { runtimeRange } : {}),
      ...(electronRange !== undefined ? { electronRange } : {}),
      ...(entryIntegrity !== undefined ? { entryIntegrity } : {}),
      ...(preloadRel !== undefined ? { preloadPath: resolveInside(finalDir, preloadRel) } : {}),
      ...(preloadIntegrity !== undefined ? { preloadIntegrity } : {}),
      ...(hmrProtocol !== undefined ? { hmrProtocol } : {}),
      ...(metaOs !== undefined ? { os: metaOs } : {}),
      ...(metaArch !== undefined ? { arch: metaArch } : {}),
      installedAt: new Date().toISOString(),
    };
    atomicWriteJson(path.join(stageDir, ".installed.json"), artifact);
    await fsp.rename(stageDir, finalDir);
    return artifact;
  } catch (err) {
    await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export function activePointerPath(root: string, kind: ArtifactKind, subkind: string): string {
  return path.join(kindBaseDir(root, kind, subkind), "current.json");
}

export function readActivePointer(
  root: string,
  kind: ArtifactKind,
  subkind: string,
): ActiveLayerPointer | null {
  const file = activePointerPath(root, kind, subkind);
  if (!fs.existsSync(file)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ActiveLayerPointer>;
    if (
      typeof parsed.version !== "string" ||
      typeof parsed.entryPath !== "string" ||
      typeof parsed.dir !== "string"
    ) {
      return null;
    }
    return parsed as ActiveLayerPointer;
  } catch {
    return null;
  }
}

/**
 * Commits an artifact's active pointer atomically. For `runtime` artifacts, also updates the
 * shared PRFC-0012/PRFC-0013 `hmr/active-runtime.{json,env}` pointer.
 */
export function commitActivePointer(root: string, artifact: InstalledArtifact): ActiveLayerPointer {
  const pointer: ActiveLayerPointer = {
    kind: artifact.kind,
    name: artifact.name,
    subkind: artifact.subkind,
    version: artifact.version,
    dir: artifact.dir,
    entryPath: artifact.entryPath,
    integrity: artifact.integrity,
    ...(artifact.runtimeRange !== undefined ? { runtimeRange: artifact.runtimeRange } : {}),
    ...(artifact.hmrProtocol !== undefined ? { hmrProtocol: artifact.hmrProtocol } : {}),
    activatedAt: new Date().toISOString(),
  };
  atomicWriteJson(activePointerPath(root, artifact.kind, artifact.subkind), pointer);
  if (artifact.kind === "runtime") {
    writeActiveRuntimePointer(root, {
      provider: "managed",
      runtime: artifact.subkind,
      version: artifact.version,
      binaryPath: artifact.entryPath,
      dir: artifact.dir,
      integrity: artifact.integrity,
    });
  }
  return pointer;
}

/**
 * PRFC-0012 §7 Active-Only Managed Runtime Cleanup:
 * Removes all non-active version directories under `<root>/runtimes/<runtime>/` so `runtimes/`
 * never accumulates historical archives (HMR's `hmr/store/` owns all retention & GC).
 * Retries briefly to tolerate Windows executable file locks while `P0` finishes exiting.
 */
export async function pruneInactiveManagedRuntimes(
  root: string,
  runtime: string,
  activeDir: string | null,
  opts: { retries?: number; retryDelayMs?: number } = {},
): Promise<string[]> {
  const baseDir = kindBaseDir(root, "runtime", runtime);
  if (!fs.existsSync(baseDir)) return [];
  const activeResolved = activeDir ? path.resolve(activeDir) : null;
  const removed: string[] = [];
  const retries = opts.retries ?? 5;
  const delayMs = opts.retryDelayMs ?? 150;

  for (const entry of fs.readdirSync(baseDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const candidate = path.resolve(baseDir, entry.name);
    if (activeResolved !== null && candidate === activeResolved) continue;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        await fsp.rm(candidate, { recursive: true, force: true });
        removed.push(candidate);
        break;
      } catch {
        if (attempt === retries) break;
        await new Promise((r) => setTimeout(r, delayMs));
      }
    }
  }
  return removed;
}
