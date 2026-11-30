/**
 * PRFC-0027 built-in PartitionFeature classifiers and host target triple utilities.
 *
 * `TargetFeature` treats standard target triples as first-class values
 * (`x86_64-unknown-linux-gnu`, `x86_64-unknown-linux-musl`, `aarch64-apple-darwin`,
 * `x86_64-pc-windows-msvc`, ...) and supports VS Code platform target aliases
 * (`win32-x64`, `linux-x64`, `alpine-x64`, `darwin-arm64`, ...).
 */
import os from "node:os";
import { platformArchTriples } from "@napi-rs/triples";
import { familySync as detectLibcFamilySync, GLIBC, MUSL } from "detect-libc";

export interface PartitionFeatureMeta {
  readonly namespace: string;
  readonly values?: readonly string[];
  readonly pattern?: string;
}

export interface PartitionProbeCtx {
  /** Machine-scoped read-only cache slot to avoid repeated host probing. */
  cached<T>(key: string, compute: () => T): T;
}

/** Zero-dependency, read-only, cache-safe host classifier. */
export interface PartitionFeature {
  readonly namespace: string;
  check(ctx: PartitionProbeCtx, name: string): boolean | Promise<boolean>;
}

// ── Host environment probing (detect-libc + @napi-rs/triples) ────────────────

function detectLinuxLibc(): "gnu" | "musl" | null {
  if (process.platform !== "linux") return null;
  const family = detectLibcFamilySync();
  if (family === MUSL) return "musl";
  if (family === GLIBC) return "gnu";
  return null;
}

function detectArmFacts(): { armVersion: string | null; armFloatAbi: "hard" | "soft" | null } {
  if (process.platform !== "linux" || process.arch !== "arm") {
    return { armVersion: null, armFloatAbi: null };
  }
  const vars = (process.config as { variables?: Record<string, unknown> } | undefined)?.variables;
  const armVersion =
    vars?.arm_version !== undefined && vars.arm_version !== null && String(vars.arm_version) !== ""
      ? String(vars.arm_version)
      : null;
  const rawAbi = vars?.arm_float_abi;
  const armFloatAbi = rawAbi === "hard" || rawAbi === "soft" ? rawAbi : null;
  return { armVersion, armFloatAbi };
}

export interface HostEnvironment {
  readonly platform: string;
  readonly arch: string;
  /** Linux libc family (`"gnu"` or `"musl"`), or `null` when unknown / non-Linux. */
  readonly libc?: "gnu" | "musl" | null;
  /** Host byte order (`"LE"` or `"BE"`), required to disambiguate `ppc64` vs `ppc64le`. */
  readonly endianness?: "BE" | "LE";
  /** ARM ISA version for 32-bit Linux ARM (e.g. `"7"`), or `null` when unknown / non-ARM. */
  readonly armVersion?: string | null;
  /** ARM float ABI for 32-bit Linux ARM (`"hard"` | `"soft"`), or `null` when unknown / non-ARM. */
  readonly armFloatAbi?: "hard" | "soft" | null;
}

export function currentHostEnvironment(): HostEnvironment {
  const { armVersion, armFloatAbi } = detectArmFacts();
  return {
    platform: process.platform,
    arch: process.arch,
    libc: detectLinuxLibc(),
    endianness: os.endianness(),
    ...(armVersion !== null ? { armVersion } : {}),
    ...(armFloatAbi !== null ? { armFloatAbi } : {}),
  };
}

// ── Standard Target Triples + VS Code Aliases (PRFC-0027) ────────────────────

/**
 * VS Code platform-specific extension target aliases (`vsce --target`) mapped to
 * their canonical standard target triple. Authors may write either full target
 * triples (first-class) or these standard VS Code target names.
 */
export const TARGET_ALIASES: Readonly<Record<string, string>> = Object.assign(
  Object.create(null) as Record<string, string>,
  {
    "win32-x64": "x86_64-pc-windows-msvc",
    "win32-arm64": "aarch64-pc-windows-msvc",
    "win32-ia32": "i686-pc-windows-msvc",
    "linux-x64": "x86_64-unknown-linux-gnu",
    "linux-arm64": "aarch64-unknown-linux-gnu",
    "linux-armhf": "armv7-unknown-linux-gnueabihf",
    "alpine-x64": "x86_64-unknown-linux-musl",
    "alpine-arm64": "aarch64-unknown-linux-musl",
    "darwin-x64": "x86_64-apple-darwin",
    "darwin-arm64": "aarch64-apple-darwin",
  },
);

/** Standard target triple regex (3 or 4 hyphen-separated components, e.g. `x86_64-unknown-linux-gnu`). */
export const TARGET_TRIPLE_PATTERN = /^[a-z0-9_]+-[a-z0-9]+-[a-z0-9]+(?:-[a-z0-9]+)?$/;

/** Normalizes a target value (VS Code alias or canonical target triple) to its canonical target triple. */
export function normalizeTargetValue(value: string): string {
  return Object.hasOwn(TARGET_ALIASES, value) ? TARGET_ALIASES[value]! : value;
}

/** Whether `value` is a recognized target alias or a syntactically valid standard target triple. */
export function isValidTargetValue(value: string): boolean {
  return Object.hasOwn(TARGET_ALIASES, value) || TARGET_TRIPLE_PATTERN.test(value);
}

interface NapiTripleEntry {
  readonly triple?: string;
  readonly raw?: string;
  readonly abi: string | null;
}

function tripleString(entry: NapiTripleEntry): string | undefined {
  return entry.triple ?? entry.raw;
}

function isObservedArmv7HardFloat(host: HostEnvironment): boolean {
  return host.armVersion === "7" && host.armFloatAbi === "hard";
}

/**
 * Resolves the host machine's canonical standard target triple via `@napi-rs/triples`
 * and process-bound ABI evidence. Returns `null` when the host ABI/target cannot be confirmed
 * (never guesses an incompatible ABI such as GNU on an unknown Linux libc).
 */
export function currentHostTargetTriple(env?: HostEnvironment): string | null {
  const host = env ?? currentHostEnvironment();
  const byPlatform = Object.hasOwn(platformArchTriples, host.platform)
    ? platformArchTriples[host.platform]
    : undefined;
  const candidates = (
    byPlatform && Object.hasOwn(byPlatform, host.arch) ? byPlatform[host.arch] : undefined
  ) as readonly NapiTripleEntry[] | undefined;
  if (!candidates || candidates.length === 0) return null;

  let matching: readonly NapiTripleEntry[];
  if (host.platform === "linux") {
    if (host.libc !== "gnu" && host.libc !== "musl") return null;
    if (host.arch === "arm") {
      if (!isObservedArmv7HardFloat(host)) return null;
      const wantAbi = host.libc === "musl" ? "musleabihf" : "gnueabihf";
      matching = candidates.filter(
        (c) => c.abi === wantAbi && tripleString(c)?.startsWith("armv7-"),
      );
    } else if (host.arch === "ppc64") {
      // Only confirm little-endian PPC64 (ELFv2); big-endian GNU systems may use ELFv1 or custom
      // ELFv2 calling conventions that cannot be distinguished from endianness alone.
      if (host.endianness !== "LE") return null;
      const wantAbi = host.libc === "musl" ? "musl" : "gnu";
      matching = candidates.filter(
        (c) => c.abi === wantAbi && tripleString(c)?.startsWith("powerpc64le-"),
      );
    } else {
      const wantAbi = host.libc === "musl" ? "musl" : "gnu";
      matching = candidates.filter((c) => c.abi === wantAbi);
    }
  } else if (host.platform === "win32") {
    matching = candidates.filter((c) => c.abi === "msvc");
  } else {
    matching = candidates.filter((c) => c.abi === null);
  }
  // Never guess when multiple triples share the same (platform, arch, abi) key.
  return matching.length === 1 ? (tripleString(matching[0]!) ?? null) : null;
}

/**
 * Built-in `target` PartitionFeature.
 * First-class values are standard target triples (`x86_64-unknown-linux-gnu`,
 * `x86_64-unknown-linux-musl`, `aarch64-apple-darwin`, `x86_64-pc-windows-msvc`, ...);
 * VS Code target names (`linux-x64`, `alpine-x64`, `darwin-arm64`, `win32-x64`, ...) resolve via `TARGET_ALIASES`.
 */
export class TargetFeature implements PartitionFeature {
  static readonly namespace = "target";
  readonly namespace = "target";

  constructor(private readonly env?: HostEnvironment) {}

  check(ctx: PartitionProbeCtx, value: string): boolean {
    const hostTriple = ctx.cached("builtin:host-target-triple", () =>
      currentHostTargetTriple(this.env),
    );
    if (hostTriple === null) return false;
    return normalizeTargetValue(value) === hostTriple;
  }
}

/** Built-in `os` PartitionFeature (`os:linux`, `os:darwin`, `os:win32`, `os:posix`). */
export class OsFeature implements PartitionFeature {
  static readonly namespace = "os";
  static readonly values = ["linux", "darwin", "win32", "posix"] as const;
  readonly namespace = "os";

  constructor(private readonly env?: HostEnvironment) {}

  check(ctx: PartitionProbeCtx, value: string): boolean {
    const platform = ctx.cached(
      "builtin:host-platform",
      () => this.env?.platform ?? process.platform,
    );
    if (value === "posix") return platform === "linux" || platform === "darwin";
    return platform === value;
  }
}

/** Built-in `arch` PartitionFeature (`arch:x64`, `arch:arm64`). */
export class ArchFeature implements PartitionFeature {
  static readonly namespace = "arch";
  static readonly values = ["x64", "arm64"] as const;
  readonly namespace = "arch";

  constructor(private readonly env?: HostEnvironment) {}

  check(ctx: PartitionProbeCtx, value: string): boolean {
    const arch = ctx.cached("builtin:host-arch", () => this.env?.arch ?? process.arch);
    return arch === value;
  }
}

/** Built-in `libc` PartitionFeature (`libc:gnu`, `libc:musl`). */
export class LibcFeature implements PartitionFeature {
  static readonly namespace = "libc";
  static readonly values = ["gnu", "musl"] as const;
  readonly namespace = "libc";

  constructor(private readonly env?: HostEnvironment) {}

  check(ctx: PartitionProbeCtx, value: string): boolean {
    const libc = ctx.cached("builtin:host-libc", () =>
      this.env !== undefined ? (this.env.libc ?? null) : detectLinuxLibc(),
    );
    return libc === value;
  }
}

export function createBuiltinPartitionEvaluator(env?: HostEnvironment): {
  checkPartition(ns: string, value: string): Promise<boolean>;
} {
  const probeCache = new Map<string, unknown>();
  const ctx: PartitionProbeCtx = {
    cached<T>(key: string, compute: () => T): T {
      if (probeCache.has(key)) return probeCache.get(key) as T;
      const val = compute();
      probeCache.set(key, val);
      return val;
    },
  };
  const classifiers = new Map<string, PartitionFeature>([
    ["target", new TargetFeature(env)],
    ["os", new OsFeature(env)],
    ["arch", new ArchFeature(env)],
    ["libc", new LibcFeature(env)],
  ]);
  const resultCache = new Map<string, boolean>();

  return {
    async checkPartition(ns: string, value: string): Promise<boolean> {
      const normalized = ns === "target" ? normalizeTargetValue(value) : value;
      const key = `${ns}:${normalized}`;
      if (resultCache.has(key)) return resultCache.get(key)!;
      const classifier = classifiers.get(ns);
      if (!classifier) {
        resultCache.set(key, false);
        return false;
      }
      const ok = Boolean(await classifier.check(ctx, value));
      resultCache.set(key, ok);
      return ok;
    },
  };
}
