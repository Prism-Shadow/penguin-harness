import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  readActiveRuntimePointer,
  type ActiveRuntimePointer,
  type RuntimeProviderKind,
} from "@prismshadow/penguin-library-runtime-node/pointer";

export type BootChannel =
  | "npm"
  | "release-tarball"
  | "universal"
  | "docker"
  | "desktop"
  | "source-checkout"
  | "machines-peer";

export type BootCapabilityTier =
  | "bootstrap"
  | "command-dispatch"
  | "service-host"
  | "desktop-shell";

export type BootInvocationMode = "command-dispatch" | "cold-boot";

export type BootErrorCode =
  | "no_record"
  | "damaged_record"
  | "missing_runtime"
  | "damaged_runtime_pointer"
  | "missing_entry";

export class BootContractError extends Error {
  constructor(
    readonly code: BootErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "BootContractError";
  }
}

export type HarnessMetaRead =
  | {
      kind: "record";
      recordPath: string;
      cliBundle: string | null;
      platformBundle: string | null;
    }
  | { kind: "no_record"; recordPath: string }
  | { kind: "damaged_record"; recordPath: string; reason: string };

/**
 * PRFC-0023 / PRFC-0013 faithful meta reader: strictly keeps `no_record` and `damaged_record`
 * distinct and never collapses a corrupt `hmr/harness.json` into `no_record`.
 */
export function readHarnessMetaForBoot(root: string): HarnessMetaRead {
  const hmrDir = path.join(root, "hmr");
  const recordPath = path.join(hmrDir, "harness.json");
  if (!fs.existsSync(recordPath)) {
    return { kind: "no_record", recordPath };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(recordPath, "utf8"));
  } catch (err) {
    return {
      kind: "damaged_record",
      recordPath,
      reason: `Failed to parse harness.json: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { kind: "damaged_record", recordPath, reason: "harness.json must be a JSON object" };
  }
  const obj = parsed as { platform?: { bundle?: unknown }; cli?: { bundle?: unknown } };
  const resolveRel = (raw: unknown): string | null => {
    if (typeof raw !== "string" || raw.length === 0) return null;
    if (path.isAbsolute(raw)) return null;
    const resolved = path.resolve(hmrDir, raw);
    if (!resolved.startsWith(path.resolve(hmrDir) + path.sep)) return null;
    return resolved;
  };

  const cliBundle = resolveRel(obj.cli?.bundle);
  const platformBundle = resolveRel(obj.platform?.bundle);
  if (obj.cli?.bundle !== undefined && cliBundle === null) {
    return { kind: "damaged_record", recordPath, reason: "harness.json cli.bundle path is invalid" };
  }
  if (obj.platform?.bundle !== undefined && platformBundle === null) {
    return {
      kind: "damaged_record",
      recordPath,
      reason: "harness.json platform.bundle path is invalid",
    };
  }
  return { kind: "record", recordPath, cliBundle, platformBundle };
}

export function resolveBootDataRoot(opts: {
  env?: NodeJS.ProcessEnv;
  defaultRoot?: string;
}): string {
  const envRoot = opts.env?.PENGUIN_HOME?.trim();
  if (envRoot) return path.resolve(envRoot);
  if (opts.defaultRoot) return path.resolve(opts.defaultRoot);
  return path.join(os.homedir(), ".penguin", "data");
}

export interface BootContextEnv {
  PENGUIN_HOME: string;
  PENGUIN_BOOT_CHANNEL: BootChannel;
  PENGUIN_BOOT_TIER: BootCapabilityTier;
  PENGUIN_BOOT_MODE: BootInvocationMode;
  PENGUIN_RUNTIME_PROVIDER: RuntimeProviderKind;
  PENGUIN_RUNTIME_VERSION: string;
}

export interface ChannelOverride {
  runtimeBin: string;
  runtimeVersion: string;
  provider: RuntimeProviderKind;
  entryPath: string;
}

export interface ResolveBootOptions {
  channel: BootChannel;
  tier: BootCapabilityTier;
  mode: BootInvocationMode;
  target: "cli" | "server";
  env?: NodeJS.ProcessEnv;
  defaultRoot?: string;
  /** PRFC-0021 / PRFC-0013 explicit channel override (e.g. source checkout dev run). */
  channelOverride?: ChannelOverride | null;
  /** Fallback runtime when no active-runtime pointer exists yet (e.g. system/embedded host). */
  fallbackRuntime?: { provider: RuntimeProviderKind; version: string; binaryPath: string } | null;
  /** Optional channel-shipped fallback entry used ONLY on `no_record` (never on `damaged_record`). */
  fallbackEntryPath?: string | null;
}

export interface ResolvedBootPlan {
  root: string;
  source: "channel-override" | "harness-record" | "unprovisioned-fallback";
  runtime: Pick<ActiveRuntimePointer, "provider" | "version" | "binaryPath" | "dir">;
  entryPath: string;
  bootEnv: BootContextEnv;
}

/**
 * PRFC-0013 §1 Deterministic 4-Step Boot Contract Resolution:
 *   1. Resolve data root (`PENGUIN_HOME` -> channel default)
 *   2. Evaluate explicit channel overrides (e.g. source checkout dev override)
 *   3. Resolve active runtime via PRFC-0012 pointer (`managed`/`system`/`embedded`)
 *   4. Resolve target entry via PRFC-0023 meta reader (`record` / `no_record` / `damaged_record`)
 */
export function resolveBootContract(opts: ResolveBootOptions): ResolvedBootPlan {
  const root = resolveBootDataRoot({ env: opts.env, defaultRoot: opts.defaultRoot });

  // Step 2: Explicit channel override (e.g. source-checkout dev run bypasses harness.json).
  if (opts.channelOverride) {
    const ov = opts.channelOverride;
    return {
      root,
      source: "channel-override",
      runtime: {
        provider: ov.provider,
        version: ov.runtimeVersion,
        binaryPath: ov.runtimeBin,
      },
      entryPath: ov.entryPath,
      bootEnv: {
        PENGUIN_HOME: root,
        PENGUIN_BOOT_CHANNEL: opts.channel,
        PENGUIN_BOOT_TIER: opts.tier,
        PENGUIN_BOOT_MODE: opts.mode,
        PENGUIN_RUNTIME_PROVIDER: ov.provider,
        PENGUIN_RUNTIME_VERSION: ov.runtimeVersion,
      },
    };
  }

  // Step 3: Resolve active runtime (fail closed if pointer is corrupt or binary missing).
  const rtRead = readActiveRuntimePointer(root);
  let runtime: Pick<ActiveRuntimePointer, "provider" | "version" | "binaryPath" | "dir">;
  if (rtRead.kind === "damaged") {
    throw new BootContractError("damaged_runtime_pointer", rtRead.reason);
  } else if (rtRead.kind === "ok") {
    runtime = rtRead.pointer;
  } else if (opts.fallbackRuntime) {
    runtime = opts.fallbackRuntime;
  } else {
    throw new BootContractError(
      "missing_runtime",
      `No active runtime pointer found under ${root} and no fallback runtime is configured`,
    );
  }
  if (runtime.provider !== "embedded" && !fs.existsSync(runtime.binaryPath)) {
    throw new BootContractError(
      "missing_runtime",
      `Resolved ${runtime.provider} runtime binary does not exist: ${runtime.binaryPath}`,
    );
  }

  // Step 4: Consult hmr/harness.json preserving PRFC-0023 no_record vs damaged_record distinction.
  const meta = readHarnessMetaForBoot(root);
  if (meta.kind === "damaged_record") {
    throw new BootContractError("damaged_record", `${meta.recordPath}: ${meta.reason}`);
  }

  let entryPath: string | null = null;
  let source: ResolvedBootPlan["source"];
  if (meta.kind === "record") {
    entryPath = opts.target === "cli" ? meta.cliBundle : meta.platformBundle;
    source = "harness-record";
    if (!entryPath || !fs.existsSync(entryPath)) {
      throw new BootContractError(
        "damaged_record",
        `harness.json references missing ${opts.target} bundle: ${entryPath ?? "(null)"}`,
      );
    }
  } else {
    if (opts.fallbackEntryPath && fs.existsSync(opts.fallbackEntryPath)) {
      entryPath = opts.fallbackEntryPath;
      source = "unprovisioned-fallback";
    } else {
      throw new BootContractError(
        "no_record",
        `Data root ${root} has no hmr/harness.json record and no fallback ${opts.target} entry`,
      );
    }
  }

  return {
    root,
    source,
    runtime,
    entryPath,
    bootEnv: {
      PENGUIN_HOME: root,
      PENGUIN_BOOT_CHANNEL: opts.channel,
      PENGUIN_BOOT_TIER: opts.tier,
      PENGUIN_BOOT_MODE: opts.mode,
      PENGUIN_RUNTIME_PROVIDER: runtime.provider,
      PENGUIN_RUNTIME_VERSION: runtime.version,
    },
  };
}
