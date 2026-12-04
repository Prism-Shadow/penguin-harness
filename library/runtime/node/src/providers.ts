import { execFileSync } from "node:child_process";
import fs from "node:fs";
import semver from "semver";
import {
  readActiveRuntimePointer,
  type ActiveRuntimePointer,
  type RuntimeProviderKind,
} from "./pointer.js";
import { UpgradeStoreError } from "./store.js";

export interface ResolvedRuntime {
  provider: RuntimeProviderKind;
  runtime: string;
  version: string;
  binaryPath: string;
  dir?: string;
  pinnedRange?: string;
}

export interface SystemRuntimeOptions {
  /** Explicit host binary path; defaults to `process.execPath`. */
  binaryPath?: string;
  /** Compatibility floor required by the active HMR layer / platform (SemVer range). */
  compatRange: string;
  /** Optional version probe override for testing; defaults to running `<bin> --version`. */
  probeVersion?: (binaryPath: string) => string;
}

function defaultProbeNodeVersion(binaryPath: string): string {
  const raw = execFileSync(binaryPath, ["--version"], {
    encoding: "utf8",
    timeout: 5000,
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  return raw.replace(/^v/, "");
}

/**
 * PRFC-0012 `system` provider: validates a host-installed runtime executable fail-closed
 * against `compatRange`. Performs zero downloads, writes nothing into `runtimes/`, and
 * never mutates or deletes the host binary.
 */
export function resolveSystemRuntime(opts: SystemRuntimeOptions): ResolvedRuntime {
  const binaryPath = opts.binaryPath ?? process.execPath;
  if (!fs.existsSync(binaryPath)) {
    throw new UpgradeStoreError(
      "missing_entry",
      `System runtime binary not found: ${binaryPath}`,
    );
  }
  const probe = opts.probeVersion ?? defaultProbeNodeVersion;
  const rawVersion = probe(binaryPath).replace(/^v/, "");
  const version = semver.valid(rawVersion);
  if (!version) {
    throw new UpgradeStoreError(
      "invalid_version",
      `System runtime ${binaryPath} reported invalid semver version: ${rawVersion}`,
    );
  }
  if (!semver.satisfies(version, opts.compatRange, { includePrerelease: true })) {
    throw new UpgradeStoreError(
      "compat_mismatch",
      `System runtime ${binaryPath} (${version}) does not satisfy required range ${opts.compatRange}`,
    );
  }
  return {
    provider: "system",
    runtime: "node",
    version,
    binaryPath,
  };
}

export interface EmbeddedRuntimeOptions {
  /** Embedded runtime binary (for example, Electron with `ELECTRON_RUN_AS_NODE=1` / `utilityProcess`). */
  binaryPath: string;
  /** Embedded Node SemVer version (for example, `process.versions.node`). */
  version: string;
  compatRange: string;
}

/**
 * PRFC-0012 `embedded` provider: supplied by an enclosing bundled GUI runtime (such as
 * `library/runtime/electron`), suppressing redundant `managed` server-runtime downloads.
 */
export function resolveEmbeddedRuntime(opts: EmbeddedRuntimeOptions): ResolvedRuntime {
  const version = semver.valid(opts.version.replace(/^v/, ""));
  if (!version) {
    throw new UpgradeStoreError(
      "invalid_version",
      `Embedded runtime reported invalid semver version: ${opts.version}`,
    );
  }
  if (!semver.satisfies(version, opts.compatRange, { includePrerelease: true })) {
    throw new UpgradeStoreError(
      "compat_mismatch",
      `Embedded runtime (${version}) does not satisfy required range ${opts.compatRange}`,
    );
  }
  return {
    provider: "embedded",
    runtime: "node",
    version,
    binaryPath: opts.binaryPath,
  };
}

/**
 * Validates an operator-pinned managed runtime range against the active compatibility floor
 * and selects the highest matching version from `availableVersions`.
 */
export function selectManagedVersion(opts: {
  availableVersions: readonly string[];
  recommendedVersion?: string;
  pinnedRange?: string;
  compatRange: string;
}): string {
  if (!semver.validRange(opts.compatRange)) {
    throw new UpgradeStoreError("invalid_manifest", `Invalid compatRange: ${opts.compatRange}`);
  }
  if (opts.pinnedRange !== undefined && !semver.validRange(opts.pinnedRange)) {
    throw new UpgradeStoreError("invalid_manifest", `Invalid pinnedRange: ${opts.pinnedRange}`);
  }

  const eligible = opts.availableVersions.filter((v) => {
    if (!semver.valid(v)) return false;
    if (!semver.satisfies(v, opts.compatRange, { includePrerelease: true })) return false;
    if (opts.pinnedRange && !semver.satisfies(v, opts.pinnedRange, { includePrerelease: true })) {
      return false;
    }
    return true;
  });

  if (eligible.length === 0) {
    throw new UpgradeStoreError(
      "compat_mismatch",
      `No managed runtime version satisfies compat=${opts.compatRange}` +
        (opts.pinnedRange ? ` and pin=${opts.pinnedRange}` : ""),
    );
  }

  if (!opts.pinnedRange && opts.recommendedVersion && eligible.includes(opts.recommendedVersion)) {
    return opts.recommendedVersion;
  }

  eligible.sort((a, b) => semver.rcompare(a, b));
  return eligible[0]!;
}

/**
 * Resolves the active runtime from `hmr/active-runtime.json` and verifies it still exists and
 * satisfies `compatRange` (used by both Bootloader Command Dispatch and HMR Layer).
 */
export function resolveActiveRuntime(opts: {
  root: string;
  compatRange?: string;
}): ActiveRuntimePointer | null {
  const read = readActiveRuntimePointer(opts.root);
  if (read.kind === "none") return null;
  if (read.kind === "damaged") {
    throw new UpgradeStoreError("invalid_manifest", read.reason);
  }
  const ptr = read.pointer;
  if (opts.compatRange && !semver.satisfies(ptr.version, opts.compatRange, { includePrerelease: true })) {
    throw new UpgradeStoreError(
      "compat_mismatch",
      `Active ${ptr.provider} runtime (${ptr.version}) does not satisfy ${opts.compatRange}`,
    );
  }
  if (ptr.provider !== "embedded" && !fs.existsSync(ptr.binaryPath)) {
    throw new UpgradeStoreError(
      "missing_entry",
      `Active ${ptr.provider} runtime binary is missing: ${ptr.binaryPath}`,
    );
  }
  return ptr;
}
