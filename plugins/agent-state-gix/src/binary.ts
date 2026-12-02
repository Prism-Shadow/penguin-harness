/**
 * The native half, loaded once per process.
 *
 * Under PRFC-0027, `@penguinharness/agent-state-gix` is a pure-JS facade whose per-target native
 * `.node` addon ships in a companion backing package (`@penguinharness/agent-state-gix-<slug>`)
 * installed beside it in the same `node_modules/` prefix. When running from a local source build,
 * it falls back to `native/index.node` produced by `pnpm build:native`.
 */
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Map from canonical PRFC-0027 target triple to its native backing package name. */
export const TARGET_PACKAGES: Readonly<Record<string, string>> = Object.freeze({
  "x86_64-unknown-linux-gnu": "@penguinharness/agent-state-gix-linux-x64-gnu",
  "aarch64-unknown-linux-gnu": "@penguinharness/agent-state-gix-linux-arm64-gnu",
  "x86_64-unknown-linux-musl": "@penguinharness/agent-state-gix-linux-x64-musl",
  "aarch64-unknown-linux-musl": "@penguinharness/agent-state-gix-linux-arm64-musl",
  "aarch64-apple-darwin": "@penguinharness/agent-state-gix-darwin-arm64",
  "x86_64-apple-darwin": "@penguinharness/agent-state-gix-darwin-x64",
  "x86_64-pc-windows-msvc": "@penguinharness/agent-state-gix-win32-x64-msvc",
  "aarch64-pc-windows-msvc": "@penguinharness/agent-state-gix-win32-arm64-msvc",
});

export interface NativeIdentityInput {
  name: string;
  email: string;
  whenSeconds: number;
  whenOffsetMinutes: number;
}

export interface NativeTreeEntry {
  rel: string;
  oid: string;
  mode: string;
  size?: number;
}

export interface NativeHistoryEntry {
  commit: string;
  tree: string;
  committerTime: number;
}

export interface NativeExtractResult {
  files: string[];
  totalBytes: number;
}

export interface NativeRepoCommitFileInput {
  rel: string;
  filePath?: string;
  bodyBase64?: string;
  mode?: string;
}

export interface NativeRepoCommitInput {
  refName?: string;
  parent?: string;
  prefix: string;
  changeKind: "replace" | "patch";
  files?: NativeRepoCommitFileInput[];
  remove?: string[];
  message: string;
  author: NativeIdentityInput;
  committer: NativeIdentityInput;
}

export interface NativeRepo {
  resolveHead(): Promise<{ refName: string; commit?: string }>;
  listTree(commitOid: string, prefix: string, withSize: boolean): Promise<NativeTreeEntry[] | null>;
  walkHistory(
    fromCommit: string,
    prefix: string,
    limit: number,
    maxWalk: number,
  ): Promise<NativeHistoryEntry[]>;
  extractTree(
    commitOid: string,
    prefix: string,
    destDir: string,
    onlyPaths?: string[],
  ): Promise<NativeExtractResult>;
  prepareCommit(input: NativeRepoCommitInput): Promise<{ commit: string; tree: string }>;
  casRef(refName: string, newCommit: string, expectedParent?: string): Promise<void>;
  close(): void;
}

/** The addon's surface, as `native/src/lib.rs` declares it. */
export interface Native {
  engineVersion(): string;
  openRepo(gitdir: string): Promise<NativeRepo>;
  commit(input: {
    gitdir: string;
    refName: string;
    parent?: string;
    rel: string;
    files?: Array<{ rel: string; bodyBase64: string }>;
    message: string;
    author: NativeIdentityInput;
    committer: NativeIdentityInput;
  }): Promise<string>;
  readObjects(gitdir: string, oids: string[]): Promise<Array<Uint8Array | null>>;
}

function isLinuxMusl(): boolean {
  if (process.platform !== "linux") return false;
  try {
    const report = process.report?.getReport?.() as
      { header?: { glibcVersionRuntime?: string } } | undefined;
    if (report?.header?.glibcVersionRuntime) return false;
  } catch {
    // Fall through to filesystem probe.
  }
  try {
    const entries = fs.readdirSync("/lib");
    if (entries.some((e) => e.startsWith("ld-musl-"))) return true;
  } catch {
    // Ignore when /lib is unreadable.
  }
  return false;
}

/** Best-effort canonical target triple for the running Node host. */
export function hostTargetTriple(
  platform: string = process.platform,
  arch: string = process.arch,
  musl: boolean = platform === "linux" ? isLinuxMusl() : false,
): string | null {
  if (platform === "darwin") {
    if (arch === "arm64") return "aarch64-apple-darwin";
    if (arch === "x64") return "x86_64-apple-darwin";
    return null;
  }
  if (platform === "win32") {
    if (arch === "x64") return "x86_64-pc-windows-msvc";
    if (arch === "arm64") return "aarch64-pc-windows-msvc";
    return null;
  }
  if (platform === "linux") {
    const abi = musl ? "musl" : "gnu";
    if (arch === "x64") return `x86_64-unknown-linux-${abi}`;
    if (arch === "arm64") return `aarch64-unknown-linux-${abi}`;
    return null;
  }
  return null;
}

const localAddonPath = path.join(root, "native", "index.node");

function resolveBackingPackagePath(pkgName: string): string | null {
  try {
    return require.resolve(pkgName);
  } catch {
    return null;
  }
}

export function loadNative(): Native {
  const triple = hostTargetTriple();
  const backingPkg = triple !== null ? TARGET_PACKAGES[triple] : undefined;
  if (backingPkg !== undefined) {
    const resolved = resolveBackingPackagePath(backingPkg);
    if (resolved !== null) {
      return require(resolved) as Native;
    }
  }
  if (fs.existsSync(localAddonPath)) {
    return require(localAddonPath) as Native;
  }
  const detail = backingPkg
    ? `neither ${backingPkg} nor ${localAddonPath} is installed`
    : `unsupported target (${process.platform}-${process.arch}) and ${localAddonPath} is absent`;
  throw new Error(detail);
}

export function tryLoadNative(): Native | null {
  const triple = hostTargetTriple();
  const backingPkg = triple !== null ? TARGET_PACKAGES[triple] : undefined;
  if (backingPkg !== undefined) {
    const resolved = resolveBackingPackagePath(backingPkg);
    if (resolved !== null) {
      return require(resolved) as Native;
    }
  }
  if (fs.existsSync(localAddonPath)) {
    return require(localAddonPath) as Native;
  }
  return null;
}
