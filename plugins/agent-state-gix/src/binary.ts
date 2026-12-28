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
  body?: Uint8Array;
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
}

const TARGET_MAP: Readonly<Record<string, string>> = {
  "darwin:arm64": "aarch64-apple-darwin",
  "darwin:x64": "x86_64-apple-darwin",
  "win32:x64": "x86_64-pc-windows-msvc",
  "win32:arm64": "aarch64-pc-windows-msvc",
  "linux:x64:gnu": "x86_64-unknown-linux-gnu",
  "linux:arm64:gnu": "aarch64-unknown-linux-gnu",
  "linux:x64:musl": "x86_64-unknown-linux-musl",
  "linux:arm64:musl": "aarch64-unknown-linux-musl",
};

function isLinuxMusl(): boolean {
  if (process.platform !== "linux") return false;
  const report = process.report?.getReport?.() as
    { header?: { glibcVersionRuntime?: string } } | undefined;
  // When process.report is unavailable, do not falsely assume musl.
  if (!report?.header) return false;
  return !report.header.glibcVersionRuntime;
}

/** Canonical PRFC-0027 target triple for the running Node host. */
export function hostTargetTriple(
  platform: string = process.platform,
  arch: string = process.arch,
  musl: boolean = platform === "linux" ? isLinuxMusl() : false,
): string | null {
  const key =
    platform === "linux" ? `${platform}:${arch}:${musl ? "musl" : "gnu"}` : `${platform}:${arch}`;
  return TARGET_MAP[key] ?? null;
}

const localAddonPath = path.join(root, "native", "index.node");

function resolveNativePath(): { resolved: string | null; backingPkg: string | undefined } {
  const triple = hostTargetTriple();
  const backingPkg = triple !== null ? TARGET_PACKAGES[triple] : undefined;
  if (backingPkg !== undefined) {
    try {
      return { resolved: require.resolve(backingPkg), backingPkg };
    } catch (err) {
      if ((err as NodeJS.ErrnoException | null)?.code !== "MODULE_NOT_FOUND") {
        throw err;
      }
      // Backing package is not installed; fall back to local source-build addon if present.
    }
  }
  return { resolved: fs.existsSync(localAddonPath) ? localAddonPath : null, backingPkg };
}

export function tryLoadNative(): Native | null {
  const { resolved } = resolveNativePath();
  return resolved !== null ? (require(resolved) as Native) : null;
}

export function loadNative(): Native {
  const { resolved, backingPkg } = resolveNativePath();
  if (resolved !== null) return require(resolved) as Native;
  throw new Error(
    backingPkg
      ? `neither ${backingPkg} nor ${localAddonPath} is installed`
      : `unsupported target (${process.platform}-${process.arch}) and ${localAddonPath} is absent`,
  );
}
