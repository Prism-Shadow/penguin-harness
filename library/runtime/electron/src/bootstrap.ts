import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import semver from "semver";
import {
  UpgradeStoreError,
  verifySha512,
  type InstalledArtifact,
} from "@prismshadow/penguin-library-runtime-node/store";

export interface ElectronBootloaderLaunchContext {
  /** Root directory of the active external bootloader (for resolving upgradable assets such as tray icons). */
  bootloaderDir?: string;
  preloadPath?: string;
  bootloaderVersion?: string;
  source: "bundled" | "external";
}

export type ElectronBootloaderEntry = (
  ctx: ElectronBootloaderLaunchContext,
) => void | Promise<void>;

/**
 * Single deterministic pointer (`<dataRoot>/hmr/active-bootloader-electron.json`) allowing
 * `library/bootloader/electron` to be upgraded as pure JS without replacing the signed Electron
 * binary. Committed only after full SHA-512 and `electronRange` verification; no silent fallback
 * on a damaged pointer.
 */
export interface ActiveElectronBootloaderPointer {
  schemaVersion: 1;
  name: string;
  version: string;
  electronRange: string;
  dir: string;
  mainEntry: string;
  mainIntegrity: string;
  preloadEntry?: string;
  preloadIntegrity?: string;
  activatedAt: string;
}

export function activeElectronBootloaderPointerPath(root: string): string {
  return path.join(root, "hmr", "active-bootloader-electron.json");
}

function isInsideDir(dir: string, target: string): boolean {
  return path.resolve(target).startsWith(path.resolve(dir) + path.sep);
}

/**
 * Atomically activates a bootloader artifact previously staged and verified by
 * `installArtifactFromFile({ expectedKind: "bootloader", ... })`.
 */
export function commitElectronBootloaderPointer(
  root: string,
  artifact: InstalledArtifact,
): ActiveElectronBootloaderPointer {
  if (artifact.kind !== "bootloader" || artifact.subkind !== "electron") {
    throw new UpgradeStoreError(
      "invalid_manifest",
      `Expected electron bootloader artifact, got ${artifact.kind}/${artifact.subkind}`,
    );
  }
  if (!artifact.electronRange || !artifact.entryIntegrity) {
    throw new UpgradeStoreError(
      "invalid_manifest",
      "Electron bootloader artifact requires electronRange and entryIntegrity",
    );
  }
  const pointer: ActiveElectronBootloaderPointer = {
    schemaVersion: 1,
    name: artifact.name,
    version: artifact.version,
    electronRange: artifact.electronRange,
    dir: artifact.dir,
    mainEntry: artifact.entryPath,
    mainIntegrity: artifact.entryIntegrity,
    ...(artifact.preloadPath !== undefined && artifact.preloadIntegrity !== undefined
      ? { preloadEntry: artifact.preloadPath, preloadIntegrity: artifact.preloadIntegrity }
      : {}),
    activatedAt: new Date().toISOString(),
  };
  const file = activeElectronBootloaderPointerPath(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(pointer, null, 2)}\n`, { mode: 0o644 });
  fs.renameSync(tmp, file);
  return pointer;
}

export type ResolvedElectronBootloaderLaunch =
  | { source: "bundled" }
  | { source: "external"; pointer: ActiveElectronBootloaderPointer };

/**
 * Single deterministic launch decision for `library/runtime/electron`:
 * - Absent pointer -> run the installer-bundled `library/bootloader/electron`.
 * - Present pointer -> fail-closed verify schema, `electronRange`, path containment, and SHA-512
 *   of `mainEntry` (and optional `preloadEntry`). Damaged pointers throw rather than silently
 *   falling back.
 */
export function resolveElectronBootloaderLaunch(opts: {
  root: string;
  electronVersion?: string;
}): ResolvedElectronBootloaderLaunch {
  const file = activeElectronBootloaderPointerPath(opts.root);
  if (!fs.existsSync(file)) return { source: "bundled" };

  let parsed: Partial<ActiveElectronBootloaderPointer>;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<ActiveElectronBootloaderPointer>;
  } catch (err) {
    throw new UpgradeStoreError(
      "invalid_manifest",
      `Damaged active-bootloader-electron.json: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  if (
    parsed.schemaVersion !== 1 ||
    typeof parsed.name !== "string" ||
    typeof parsed.version !== "string" ||
    !semver.valid(parsed.version) ||
    typeof parsed.electronRange !== "string" ||
    !semver.validRange(parsed.electronRange) ||
    typeof parsed.dir !== "string" ||
    typeof parsed.mainEntry !== "string" ||
    typeof parsed.mainIntegrity !== "string"
  ) {
    throw new UpgradeStoreError(
      "invalid_manifest",
      "active-bootloader-electron.json is missing required fields",
    );
  }

  const electronVersion = opts.electronVersion ?? process.versions.electron;
  if (
    electronVersion &&
    !semver.satisfies(electronVersion, parsed.electronRange, { includePrerelease: true })
  ) {
    throw new UpgradeStoreError(
      "compat_mismatch",
      `Electron bootloader ${parsed.version} requires Electron ${parsed.electronRange}, running ${electronVersion}`,
    );
  }

  if (!isInsideDir(parsed.dir, parsed.mainEntry) || !fs.existsSync(parsed.mainEntry)) {
    throw new UpgradeStoreError("missing_entry", `Bootloader main entry missing: ${parsed.mainEntry}`);
  }
  if (!verifySha512(fs.readFileSync(parsed.mainEntry), parsed.mainIntegrity)) {
    throw new UpgradeStoreError(
      "integrity_mismatch",
      `Bootloader main entry failed sha512 verification (${parsed.version})`,
    );
  }

  if (parsed.preloadEntry !== undefined) {
    if (
      typeof parsed.preloadIntegrity !== "string" ||
      !isInsideDir(parsed.dir, parsed.preloadEntry) ||
      !fs.existsSync(parsed.preloadEntry)
    ) {
      throw new UpgradeStoreError(
        "missing_entry",
        `Bootloader preload entry missing: ${parsed.preloadEntry}`,
      );
    }
    if (!verifySha512(fs.readFileSync(parsed.preloadEntry), parsed.preloadIntegrity)) {
      throw new UpgradeStoreError(
        "integrity_mismatch",
        `Bootloader preload entry failed sha512 verification (${parsed.version})`,
      );
    }
  }

  return { source: "external", pointer: parsed as ActiveElectronBootloaderPointer };
}

/**
 * Static runtime bootstrap owned by `library/runtime/electron`: executes either the verified
 * external pure-JS `library/bootloader/electron` upgrade or the bundled bootloader.
 */
export async function runElectronRuntimeBootstrap(opts: {
  dataRoot: string;
  electronVersion?: string;
  fallbackStart: ElectronBootloaderEntry;
}): Promise<{ source: "bundled" | "external"; version?: string }> {
  const launch = resolveElectronBootloaderLaunch({
    root: opts.dataRoot,
    electronVersion: opts.electronVersion,
  });

  if (launch.source === "external") {
    const mod = (await import(pathToFileURL(launch.pointer.mainEntry).href)) as {
      startElectronBootloader?: ElectronBootloaderEntry;
    };
    if (typeof mod.startElectronBootloader !== "function") {
      throw new UpgradeStoreError(
        "invalid_manifest",
        `External bootloader ${launch.pointer.version} does not export startElectronBootloader`,
      );
    }
    await mod.startElectronBootloader({
      bootloaderDir: launch.pointer.dir,
      ...(launch.pointer.preloadEntry !== undefined
        ? { preloadPath: launch.pointer.preloadEntry }
        : {}),
      bootloaderVersion: launch.pointer.version,
      source: "external",
    });
    return { source: "external", version: launch.pointer.version };
  }

  await opts.fallbackStart({ source: "bundled" });
  return { source: "bundled" };
}
