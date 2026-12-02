/**
 * Bounded workspace inspection operations (`listFiles` and `searchFiles`) shared verbatim between
 * the in-process filesystem backend (`localFsPort`) and the confined sandbox worker subprocess
 * (`fs-worker.ts`).
 *
 * Running the full walk and line scanner inside the executing namespace avoids O(files) IPC
 * round-trips on confined Sessions while guaranteeing identical fd-verified symlink containment,
 * `.gitignore` handling, multi-hop secret-store filtering, binary skipping, bounded-time regex
 * evaluation, and per-call cooperative cancellation on both backends.
 */
import type { constants as fsConstantsType } from "node:fs";
import type fsPromises from "node:fs/promises";
import type pathModule from "node:path";
import type { GlobKit } from "./glob.js";
import type { GitignoreKit, GitignoreRuleSet } from "./gitignore.js";
import type { RegexKit } from "./safe-regex.js";
import type { SecretStoreKit } from "./secret-store.js";

export interface InspectionLimits {
  maxInspectedEntries?: number;
  maxVisitedDirs?: number;
  maxFileBytes?: number;
  maxTotalBytes?: number;
  regexTimeoutMs?: number;
}

export interface ListFilesRequest {
  targetPath: string;
  workspaceDir: string;
  glob?: string;
  /** Positive integer recursion depth cap below `targetPath`; omitted means full subtree. */
  maxDepth?: number;
  limit: number;
  limits?: InspectionLimits;
}

export type ListStopReason = "limit" | "entry_cap" | "dir_cap";

export type ListFilesResponse =
  | {
      kind: "ok";
      entries: string[];
      stopReason: ListStopReason | null;
      unreadableDirs: number;
      inspectedEntries: number;
      visitedDirs: number;
    }
  | { kind: "aborted" }
  | { kind: "secret_refused"; secretName: string }
  | { kind: "not_a_directory"; isRegularFile: boolean }
  | { kind: "not_found"; hint: string }
  | { kind: "invalid_glob"; message: string }
  | { kind: "fs_error"; code?: string; message: string };

export interface SearchFilesRequest {
  targetPath: string;
  workspaceDir: string;
  pattern: string;
  literal: boolean;
  glob?: string;
  limit: number;
  limits?: InspectionLimits;
}

export interface SearchMatchItem {
  /** Slash-normalized path relative to `targetPath`; empty string `""` for single-file searches. */
  relPath: string;
  line: number;
  text: string;
}

export type SearchStopReason = "limit" | "entry_cap" | "dir_cap" | "total_byte_cap";

export type SearchFilesResponse =
  | {
      kind: "ok";
      singleFile: boolean;
      matches: SearchMatchItem[];
      stopReason: SearchStopReason | null;
      oversizedFiles: number;
      unreadableFiles: number;
      unreadableDirs: number;
      maxFileBytes: number;
      maxTotalBytes: number;
      inspectedEntries: number;
      visitedDirs: number;
    }
  | { kind: "aborted" }
  | { kind: "secret_refused"; secretName: string }
  | { kind: "binary_file" }
  | { kind: "not_searchable_target" }
  | { kind: "not_found"; hint: string }
  | { kind: "invalid_glob"; message: string }
  | { kind: "invalid_pattern"; detail: string; hint: string }
  | { kind: "regex_timeout"; message: string }
  | { kind: "fs_error"; code?: string; message: string };

export interface InspectionOpsDeps {
  fs: Pick<
    typeof fsPromises,
    "stat" | "lstat" | "readdir" | "opendir" | "realpath" | "readlink" | "open" | "readFile"
  >;
  fsConstants: typeof fsConstantsType;
  path: typeof pathModule;
  processPlatform: string;
  toLocal: (hostPath: string) => string;
  fromLocal: (localPath: string, referenceHostPath: string) => string;
  globKit: GlobKit;
  gitignoreKit: GitignoreKit;
  regexKit: RegexKit;
  secretStoreKit: SecretStoreKit;
}

export interface InspectionOps {
  listFiles(req: ListFilesRequest, signal?: AbortSignal): Promise<ListFilesResponse>;
  searchFiles(req: SearchFilesRequest, signal?: AbortSignal): Promise<SearchFilesResponse>;
}

/**
 * Self-contained factory (captures zero outer module bindings so `fs-worker.ts` can embed it
 * verbatim inside the confined Node helper subprocess).
 */
export function createInspectionOps(deps: InspectionOpsDeps): InspectionOps {
  const {
    fs,
    fsConstants,
    path,
    processPlatform,
    toLocal,
    fromLocal,
    globKit,
    gitignoreKit,
    regexKit,
    secretStoreKit,
  } = deps;

  const DEFAULT_MAX_INSPECTED_ENTRIES = 20_000;
  const DEFAULT_MAX_VISITED_DIRS = 2_000;
  const DEFAULT_MAX_FILE_BYTES = 4 * 1024 * 1024;
  const DEFAULT_MAX_TOTAL_BYTES = 32 * 1024 * 1024;
  const MAX_IGNORE_FILE_BYTES = 2 * 1024 * 1024;
  const BINARY_PROBE_BYTES = 8 * 1024;
  const CHUNK_BYTES = 256 * 1024;
  const BATCH_LINES = 256;
  const MAX_DISPLAY_LINE_CHARS = 500;
  const HINT_MAX_LISTED = 8;
  const HINT_MAX_RANKED = 1024;
  const HINT_MAX_SYMLINK_PROBES = 32;

  const POSIX_SAFE_OPEN_FLAGS =
    processPlatform === "win32"
      ? "r"
      : fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0);

  const LINUX_SAFE_DIR_FLAGS =
    processPlatform === "linux"
      ? fsConstants.O_RDONLY |
        (fsConstants.O_DIRECTORY ?? 0) |
        (fsConstants.O_NOFOLLOW ?? 0) |
        (fsConstants.O_NONBLOCK ?? 0)
      : 0;

  async function openBoundDir(
    targetDir: string,
    containmentRoot: string | null,
    expectedStat?: { dev: bigint; ino: bigint },
  ): Promise<{
    dir: Awaited<ReturnType<typeof fs.opendir>>;
    closeExtra: () => Promise<void>;
  }> {
    if (processPlatform === "linux") {
      const dirFh = await fs.open(targetDir, LINUX_SAFE_DIR_FLAGS);
      try {
        const openedStat = (await dirFh.stat({ bigint: true })) as {
          isDirectory(): boolean;
          dev: bigint;
          ino: bigint;
        };
        if (
          !openedStat.isDirectory() ||
          (expectedStat !== undefined &&
            expectedStat.ino !== 0n &&
            (openedStat.dev !== expectedStat.dev || openedStat.ino !== expectedStat.ino))
        ) {
          throw Object.assign(new Error("directory changed concurrently"), { code: "EAGAIN" });
        }
        const fdPath = `/proc/self/fd/${dirFh.fd}`;
        try {
          const procReal = await fs.realpath(fdPath);
          if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, procReal)) !== null) {
            throw Object.assign(new Error("secret store directory refused"), { code: "EACCES" });
          }
          if (containmentRoot !== null && !isWithinRoot(procReal, containmentRoot)) {
            throw Object.assign(new Error("directory escaped containment root"), {
              code: "EAGAIN",
            });
          }
          const dir = await fs.opendir(fdPath);
          return {
            dir,
            closeExtra: () => dirFh.close().catch(() => undefined),
          };
        } catch (err) {
          const code = errCode(err);
          if (code === "EACCES" || code === "EAGAIN") throw err;
          // `/proc` unavailable in minimal chroot: fall back to `opendir(targetDir)` while keeping `dirFh` checked.
        }
        const dir = await fs.opendir(targetDir);
        return {
          dir,
          closeExtra: () => dirFh.close().catch(() => undefined),
        };
      } catch (err) {
        await dirFh.close().catch(() => undefined);
        throw err;
      }
    }
    const dir = await fs.opendir(targetDir);
    return { dir, closeExtra: async () => undefined };
  }

  const fsSecretAdapter = {
    realpath: (p: string) => fs.realpath(p),
    readlink: (p: string) => fs.readlink(p),
  };

  interface DirentLike {
    name: string;
    isFile(): boolean;
    isDirectory(): boolean;
    isSymbolicLink(): boolean;
  }

  function compareCodeUnits(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
  }

  function visibleSlashPath(p: string): string {
    return processPlatform === "win32" ? p.replace(/\\/g, "/") : p;
  }

  function normCanonical(p: string): string {
    return processPlatform === "win32" ? p.replace(/^[a-z]:/, (d) => d.toUpperCase()) : p;
  }

  function isWithinRoot(candidateReal: string, rootReal: string): boolean {
    const a = normCanonical(rootReal);
    const b = normCanonical(candidateReal);
    if (a === b) return true;
    const rel = path.relative(a, b);
    return rel !== "" && rel !== ".." && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
  }

  function relSlash(fromDir: string, toPath: string): string {
    const rel = path.relative(fromDir, toPath);
    return rel === "" ? "" : rel.split(path.sep).join("/");
  }

  function hasGitSegment(relFromRoot: string): boolean {
    if (relFromRoot === "") return false;
    return relFromRoot.split("/").includes(".git");
  }

  function errCode(err: unknown): string | undefined {
    const code = (err as { code?: unknown } | null)?.code;
    return typeof code === "string" ? code : undefined;
  }

  function errMsg(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
  }

  type VerifiedOpenResult =
    | {
        kind: "ok";
        fh: Awaited<ReturnType<typeof fs.open>>;
        size: number;
        realTarget: string;
      }
    | { kind: "secret"; secretName: string }
    | { kind: "out_of_root" }
    | { kind: "not_regular" }
    | { kind: "error"; err: unknown };

  /**
   * Opens a candidate file with TOCTOU binding: checks multi-hop secret names, resolves
   * `realpath`, enforces `containmentRoot` (and optional `.git` exclusion), verifies `lstat` is a
   * regular file, opens with `O_NOFOLLOW | O_NONBLOCK` on POSIX, and confirms `fh.stat()` matches
   * the regular file's `(dev, ino)` and canonical path.
   */
  async function openVerifiedRegularFile(
    candidatePath: string,
    containmentRoot: string | null,
    forbidGitWithinRoot: boolean,
  ): Promise<VerifiedOpenResult> {
    const preSecret = await secretStoreKit.secretStoreHit(fsSecretAdapter, candidatePath);
    if (preSecret !== null) return { kind: "secret", secretName: preSecret };

    let realTarget: string;
    try {
      realTarget = await fs.realpath(candidatePath);
    } catch (err) {
      return { kind: "error", err };
    }

    const realSecret = await secretStoreKit.secretStoreHit(fsSecretAdapter, realTarget);
    if (realSecret !== null) return { kind: "secret", secretName: realSecret };

    if (containmentRoot !== null) {
      if (!isWithinRoot(realTarget, containmentRoot)) return { kind: "out_of_root" };
      if (forbidGitWithinRoot && hasGitSegment(relSlash(containmentRoot, realTarget))) {
        return { kind: "out_of_root" };
      }
    }

    let expectedStat: Awaited<ReturnType<typeof fs.lstat>> & { dev: bigint; ino: bigint };
    try {
      expectedStat = (await fs.lstat(realTarget, { bigint: true })) as typeof expectedStat;
    } catch (err) {
      return { kind: "error", err };
    }
    if (!expectedStat.isFile()) return { kind: "not_regular" };

    let fh: Awaited<ReturnType<typeof fs.open>>;
    try {
      fh = await fs.open(realTarget, POSIX_SAFE_OPEN_FLAGS);
    } catch (err) {
      const code = errCode(err);
      if (code === "ELOOP" || code === "EMLINK" || code === "ENXIO") {
        return { kind: "not_regular" };
      }
      return { kind: "error", err };
    }

    try {
      const openedStat = (await fh.stat({ bigint: true })) as {
        isFile(): boolean;
        size: bigint;
        dev: bigint;
        ino: bigint;
      };
      if (!openedStat.isFile()) {
        await fh.close().catch(() => undefined);
        return { kind: "not_regular" };
      }
      if (
        expectedStat.ino !== 0n &&
        (openedStat.dev !== expectedStat.dev || openedStat.ino !== expectedStat.ino)
      ) {
        await fh.close().catch(() => undefined);
        return { kind: "not_regular" };
      }
      const postReal = await fs.realpath(realTarget);
      if (normCanonical(postReal) !== normCanonical(realTarget)) {
        await fh.close().catch(() => undefined);
        return { kind: "not_regular" };
      }
      const postStat = (await fs.lstat(postReal, { bigint: true })) as {
        isFile(): boolean;
        dev: bigint;
        ino: bigint;
      };
      if (
        !postStat.isFile() ||
        (postStat.ino !== 0n &&
          (postStat.dev !== openedStat.dev || postStat.ino !== openedStat.ino))
      ) {
        await fh.close().catch(() => undefined);
        return { kind: "not_regular" };
      }
      const postSecret = await secretStoreKit.secretStoreHit(fsSecretAdapter, postReal);
      if (postSecret !== null) {
        await fh.close().catch(() => undefined);
        return { kind: "secret", secretName: postSecret };
      }
      if (processPlatform === "linux") {
        try {
          const procReal = await fs.realpath(`/proc/self/fd/${fh.fd}`);
          const procSecret = await secretStoreKit.secretStoreHit(fsSecretAdapter, procReal);
          if (procSecret !== null) {
            await fh.close().catch(() => undefined);
            return { kind: "secret", secretName: procSecret };
          }
          if (containmentRoot !== null) {
            if (!isWithinRoot(procReal, containmentRoot)) {
              await fh.close().catch(() => undefined);
              return { kind: "out_of_root" };
            }
            if (forbidGitWithinRoot && hasGitSegment(relSlash(containmentRoot, procReal))) {
              await fh.close().catch(() => undefined);
              return { kind: "out_of_root" };
            }
          }
        } catch {
          // `/proc` unavailable inside minimal container: `(dev, ino)` sandwich check above still holds.
        }
      }
      return { kind: "ok", fh, size: Number(openedStat.size), realTarget };
    } catch (err) {
      await fh.close().catch(() => undefined);
      return { kind: "error", err };
    }
  }

  /**
   * Streams directory entries via `fs.opendir` up to `maxCollect` non-`.git`, non-secret entries
   * while checking `signal?.aborted` on every entry and verifying `(dev, ino)` + containment
   * before and after enumeration so concurrent directory swaps cannot inject external listings.
   */
  async function readBoundedDirents(
    dirCanonical: string,
    containmentRoot: string,
    maxCollect: number,
    signal?: AbortSignal,
  ): Promise<
    | { kind: "ok"; dirents: DirentLike[]; hitCap: boolean }
    | { kind: "aborted" }
    | { kind: "error"; err: unknown }
  > {
    if (signal?.aborted) return { kind: "aborted" };
    let preReal: string;
    let preStat: { isDirectory(): boolean; dev: bigint; ino: bigint };
    let bound: Awaited<ReturnType<typeof openBoundDir>>;
    try {
      preReal = await fs.realpath(dirCanonical);
      if (
        normCanonical(preReal) !== normCanonical(dirCanonical) ||
        !isWithinRoot(preReal, containmentRoot) ||
        (await secretStoreKit.secretStoreHit(fsSecretAdapter, preReal)) !== null
      ) {
        return {
          kind: "error",
          err: Object.assign(new Error("directory changed concurrently"), { code: "EAGAIN" }),
        };
      }
      preStat = (await fs.lstat(preReal, { bigint: true })) as typeof preStat;
      if (!preStat.isDirectory()) {
        return {
          kind: "error",
          err: Object.assign(new Error("not a directory"), { code: "ENOTDIR" }),
        };
      }
      bound = await openBoundDir(preReal, containmentRoot, preStat);
    } catch (err) {
      if (signal?.aborted) return { kind: "aborted" };
      return { kind: "error", err };
    }

    const collected: DirentLike[] = [];
    let hitCap = false;
    try {
      for await (const d of bound.dir) {
        if (signal?.aborted) return { kind: "aborted" };
        if (d.name === ".git" || secretStoreKit.isSecretBasename(d.name)) {
          continue;
        }
        if (collected.length >= maxCollect) {
          hitCap = true;
          break;
        }
        collected.push(d);
      }
      const postReal = await fs.realpath(preReal);
      const postStat = (await fs.lstat(postReal, { bigint: true })) as typeof preStat;
      if (
        normCanonical(postReal) !== normCanonical(preReal) ||
        !postStat.isDirectory() ||
        !isWithinRoot(postReal, containmentRoot) ||
        (preStat.ino !== 0n && (postStat.dev !== preStat.dev || postStat.ino !== preStat.ino))
      ) {
        return {
          kind: "error",
          err: Object.assign(new Error("directory changed concurrently"), { code: "EAGAIN" }),
        };
      }
    } catch (err) {
      if (signal?.aborted) return { kind: "aborted" };
      return { kind: "error", err };
    } finally {
      await bound.closeExtra();
    }

    collected.sort((a, b) => compareCodeUnits(a.name, b.name));
    return { kind: "ok", dirents: collected, hitCap };
  }

  /**
   * Bounded nearest-directory hint inside the executing namespace, omitting `.vault.toml` and
   * `.project_config.toml` across lexical names, intermediate symlink hops, and ancestor checks.
   */
  async function buildMissingPathHint(
    localResolved: string,
    referenceHostPath: string,
    signal?: AbortSignal,
  ): Promise<string> {
    let ancestor = path.dirname(localResolved);
    let missing = path.basename(localResolved);
    for (;;) {
      if (signal?.aborted) return "";
      if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, ancestor)) !== null) {
        return "";
      }
      try {
        const st = await fs.stat(ancestor);
        if (!st.isDirectory()) {
          const shownAncestor = visibleSlashPath(fromLocal(ancestor, referenceHostPath));
          return ` Note: "${shownAncestor}" exists but is a file, not a directory.`;
        }
        break;
      } catch {
        const parent = path.dirname(ancestor);
        if (parent === ancestor) return "";
        missing = path.basename(ancestor);
        ancestor = parent;
      }
    }
    const shownAncestor = visibleSlashPath(fromLocal(ancestor, referenceHostPath));
    const head = ` The directory "${shownAncestor}" exists but has no entry "${missing}".`;

    const candidates: DirentLike[] = [];
    let overflowHidden = 0;
    let totalSeen = 0;
    let hintBound: Awaited<ReturnType<typeof openBoundDir>> | null = null;
    try {
      const ancestorReal = await fs.realpath(ancestor);
      if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, ancestorReal)) !== null) {
        return "";
      }
      hintBound = await openBoundDir(ancestorReal, null);
      for await (const d of hintBound.dir) {
        if (signal?.aborted) return "";
        if (secretStoreKit.isSecretBasename(d.name)) continue;
        totalSeen += 1;
        if (candidates.length < HINT_MAX_RANKED) {
          candidates.push(d);
        } else {
          if (!d.isSymbolicLink()) overflowHidden += 1;
          if (totalSeen >= HINT_MAX_RANKED * 2) break;
        }
      }
    } catch {
      return head;
    } finally {
      if (hintBound !== null) await hintBound.closeExtra();
    }

    if (candidates.length === 0 && overflowHidden === 0) return `${head} It is empty.`;

    const targetLower = missing.toLowerCase();
    const scored = candidates.map((entry) => {
      const name = entry.name.toLowerCase();
      const max = Math.min(name.length, targetLower.length);
      let prefix = 0;
      while (prefix < max && name[prefix] === targetLower[prefix]) prefix += 1;
      return { entry, prefix };
    });
    scored.sort((a, b) => b.prefix - a.prefix || compareCodeUnits(a.entry.name, b.entry.name));

    const shown: string[] = [];
    let hiddenCount = overflowHidden;
    let symlinkProbes = 0;
    for (const { entry } of scored) {
      let isDir = entry.isDirectory();
      if (entry.isSymbolicLink()) {
        if (symlinkProbes >= HINT_MAX_SYMLINK_PROBES) continue;
        symlinkProbes += 1;
        const full = path.join(ancestor, entry.name);
        if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, full)) !== null) continue;
        if (shown.length < HINT_MAX_LISTED) {
          try {
            isDir = (await fs.stat(full)).isDirectory();
          } catch {
            isDir = false;
          }
        }
      }
      if (shown.length < HINT_MAX_LISTED) {
        shown.push(isDir ? `${entry.name}/` : entry.name);
      } else {
        hiddenCount += 1;
      }
    }
    if (shown.length === 0) return `${head} It is empty.`;
    return `${head} It contains: ${shown.join(", ")}${hiddenCount > 0 ? ` (+${hiddenCount} more)` : ""}.`;
  }

  type IgnoreLoadResult =
    { kind: "ok"; ruleset: GitignoreRuleSet | null } | { kind: "failed"; message: string };

  /**
   * Reads a regular ignore file (`<= 2 MiB`, non-secret, confined inside `containmentRoot` across
   * all parent and final symlinks) via a verified file descriptor. Fails closed if an existing
   * in-root ignore file is unreadable or exceeds 2 MiB (including concurrent growth past `stat`),
   * so user ignore rules are never dropped silently.
   */
  async function readIgnoreRules(
    filePath: string,
    containmentRoot: string,
    baseRelDir: string,
  ): Promise<IgnoreLoadResult> {
    // Distinguish absence or an unreadable/masked parent directory from genuine metadata errors
    // (`EIO`, etc.) on an existing ignore entry inside a readable directory.
    let rawIgnoreStat: Awaited<ReturnType<typeof fs.lstat>>;
    try {
      rawIgnoreStat = await fs.lstat(filePath);
    } catch (err) {
      const code = errCode(err);
      if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") {
        return { kind: "ok", ruleset: null };
      }
      if (code === "EACCES" || code === "EPERM") {
        // Confirm whether the parent directory itself is masked/unsearchable; if the parent IS
        // enumerable, an unreadable `.gitignore` inside it fails closed instead of failing open.
        try {
          const parentDir = await fs.opendir(path.dirname(filePath));
          await parentDir.close().catch(() => undefined);
        } catch {
          return { kind: "ok", ruleset: null };
        }
      }
      return {
        kind: "failed",
        message: `cannot inspect ignore file "${path.basename(filePath)}": ${errMsg(err)}`,
      };
    }
    if (!rawIgnoreStat.isFile() && !rawIgnoreStat.isSymbolicLink()) {
      return { kind: "ok", ruleset: null };
    }

    const opened = await openVerifiedRegularFile(filePath, containmentRoot, false);
    if (
      opened.kind === "out_of_root" ||
      opened.kind === "secret" ||
      opened.kind === "not_regular"
    ) {
      return { kind: "ok", ruleset: null };
    }
    if (opened.kind === "error") {
      const code = errCode(opened.err);
      if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") {
        return { kind: "ok", ruleset: null };
      }
      return {
        kind: "failed",
        message: `cannot read ignore file "${path.basename(filePath)}": ${errMsg(opened.err)}`,
      };
    }
    try {
      if (opened.size > MAX_IGNORE_FILE_BYTES) {
        return {
          kind: "failed",
          message: `ignore file "${path.basename(filePath)}" exceeds the 2 MiB limit (${opened.size} bytes); narrow path to a smaller subdirectory`,
        };
      }
      const chunks: Buffer[] = [];
      let total = 0;
      const buf = Buffer.allocUnsafe(Math.min(64 * 1024, MAX_IGNORE_FILE_BYTES + 1));
      for (;;) {
        const remain = MAX_IGNORE_FILE_BYTES + 1 - total;
        const { bytesRead } = await opened.fh.read(buf, 0, Math.min(buf.length, remain), total);
        if (bytesRead === 0) break;
        total += bytesRead;
        if (total > MAX_IGNORE_FILE_BYTES) {
          return {
            kind: "failed",
            message: `ignore file "${path.basename(filePath)}" exceeds the 2 MiB limit; narrow path to a smaller subdirectory`,
          };
        }
        chunks.push(Buffer.from(buf.subarray(0, bytesRead)));
      }
      if (total === 0) return { kind: "ok", ruleset: null };
      const slice = Buffer.concat(chunks, total);
      if (slice.includes(0)) return { kind: "ok", ruleset: null };
      const parsed = gitignoreKit.parseIgnoreFile(slice.toString("utf8"), baseRelDir);
      return { kind: "ok", ruleset: parsed.rules.length > 0 ? parsed : null };
    } catch (err) {
      return {
        kind: "failed",
        message: `cannot read ignore file "${path.basename(filePath)}": ${errMsg(err)}`,
      };
    } finally {
      await opened.fh.close().catch(() => undefined);
    }
  }

  async function readGitInfoExclude(rootDir: string): Promise<IgnoreLoadResult> {
    const gitDir = path.join(rootDir, ".git");
    try {
      const gitStat = await fs.lstat(gitDir);
      if (!gitStat.isDirectory()) return { kind: "ok", ruleset: null };
      return await readIgnoreRules(path.join(gitDir, "info", "exclude"), rootDir, "");
    } catch {
      return { kind: "ok", ruleset: null };
    }
  }

  /**
   * Initializes the ignore context for `canonicalRoot`. When `canonicalRoot` sits inside
   * `canonicalWorkspace` and is NOT itself ignored by ancestor rules, ancestor `.gitignore` and
   * `.git/info/exclude` rules stay active (contained within `canonicalWorkspace`), while any
   * `.gitignore` loaded later during the walk is contained strictly within `canonicalRoot`.
   */
  async function initIgnoreContext(
    canonicalRoot: string,
    localWorkspace: string,
    rootIsDirectory: boolean,
  ): Promise<
    { ok: true; ignoreRoot: string; baseStack: GitignoreRuleSet[] } | { ok: false; message: string }
  > {
    let canonicalWorkspace: string | null = null;
    try {
      canonicalWorkspace = await fs.realpath(localWorkspace);
    } catch {
      canonicalWorkspace = null;
    }

    if (
      canonicalWorkspace !== null &&
      normCanonical(canonicalWorkspace) !== normCanonical(canonicalRoot) &&
      isWithinRoot(canonicalRoot, canonicalWorkspace)
    ) {
      const relToWs = relSlash(canonicalWorkspace, canonicalRoot);
      const segs = relToWs.split("/").filter((s) => s.length > 0);
      if (!segs.includes(".git")) {
        const ancestorStack: GitignoreRuleSet[] = [];
        const exclude = await readGitInfoExclude(canonicalWorkspace);
        if (exclude.kind === "failed") return { ok: false, message: exclude.message };
        if (exclude.ruleset !== null) ancestorStack.push(exclude.ruleset);

        const rootIgnore = await readIgnoreRules(
          path.join(canonicalWorkspace, ".gitignore"),
          canonicalWorkspace,
          "",
        );
        if (rootIgnore.kind === "failed") return { ok: false, message: rootIgnore.message };
        if (rootIgnore.ruleset !== null) ancestorStack.push(rootIgnore.ruleset);

        let curDir = canonicalWorkspace;
        let curRel = "";
        let targetIgnoredByAncestors = false;
        for (let i = 0; i < segs.length; i += 1) {
          const seg = segs[i]!;
          curRel = curRel === "" ? seg : `${curRel}/${seg}`;
          const isLast = i === segs.length - 1;
          const segIsDir = isLast ? rootIsDirectory : true;
          if (gitignoreKit.isIgnored(ancestorStack, curRel, segIsDir)) {
            targetIgnoredByAncestors = true;
            break;
          }
          curDir = path.join(curDir, seg);
          if (!isLast) {
            const subIgnore = await readIgnoreRules(
              path.join(curDir, ".gitignore"),
              canonicalWorkspace,
              curRel,
            );
            if (subIgnore.kind === "failed") return { ok: false, message: subIgnore.message };
            if (subIgnore.ruleset !== null) ancestorStack.push(subIgnore.ruleset);
          }
        }

        if (!targetIgnoredByAncestors) {
          return { ok: true, ignoreRoot: canonicalWorkspace, baseStack: ancestorStack };
        }
      }
    }

    const baseStack: GitignoreRuleSet[] = [];
    if (rootIsDirectory) {
      const exclude = await readGitInfoExclude(canonicalRoot);
      if (exclude.kind === "failed") return { ok: false, message: exclude.message };
      if (exclude.ruleset !== null) baseStack.push(exclude.ruleset);
    }
    return { ok: true, ignoreRoot: canonicalRoot, baseStack };
  }

  interface ResolvedTarget {
    canonicalRoot: string;
    isFile: boolean;
    isDirectory: boolean;
  }

  async function resolveInspectionTarget(
    targetPath: string,
    signal?: AbortSignal,
  ): Promise<
    | { ok: true; target: ResolvedTarget }
    | { ok: false; failure: ListFilesResponse & SearchFilesResponse }
  > {
    if (signal?.aborted) return { ok: false, failure: { kind: "aborted" } };
    const localTarget = toLocal(targetPath);
    const secretHit = await secretStoreKit.secretStoreHit(fsSecretAdapter, localTarget);
    if (secretHit !== null) {
      return { ok: false, failure: { kind: "secret_refused", secretName: secretHit } };
    }
    if (signal?.aborted) return { ok: false, failure: { kind: "aborted" } };

    try {
      const canonicalRoot = await fs.realpath(localTarget);
      const canonicalSecret = await secretStoreKit.secretStoreHit(fsSecretAdapter, canonicalRoot);
      if (canonicalSecret !== null) {
        return {
          ok: false,
          failure: { kind: "secret_refused", secretName: canonicalSecret },
        };
      }
      const st = await fs.lstat(canonicalRoot);
      return {
        ok: true,
        target: {
          canonicalRoot,
          isFile: st.isFile(),
          isDirectory: st.isDirectory(),
        },
      };
    } catch (err) {
      if (signal?.aborted) return { ok: false, failure: { kind: "aborted" } };
      const code = errCode(err);
      if (code === "ENOENT" || code === "ENOTDIR") {
        try {
          const lst = await fs.lstat(localTarget);
          if (lst.isSymbolicLink()) {
            return {
              ok: false,
              failure: {
                kind: "fs_error",
                code: "ENOENT",
                message: `dangling symbolic link "${visibleSlashPath(targetPath)}"`,
              },
            };
          }
        } catch {
          // Missing path or ENOTDIR: fall through to nearest-directory hint.
        }
        const hint = await buildMissingPathHint(localTarget, targetPath, signal);
        if (signal?.aborted) return { ok: false, failure: { kind: "aborted" } };
        return { ok: false, failure: { kind: "not_found", hint } };
      }
      return {
        ok: false,
        failure: {
          kind: "fs_error",
          ...(code !== undefined ? { code } : {}),
          message: errMsg(err),
        },
      };
    }
  }

  function clipMatchedLine(
    line: string,
    matchStart: number,
    matchEnd: number,
    maxChars: number,
  ): string {
    if (line.length <= maxChars) return line;
    if (matchEnd <= maxChars) {
      return `${line.slice(0, maxChars)}… [line truncated]`;
    }
    const half = Math.floor(maxChars / 2);
    const start = Math.max(0, Math.min(matchStart - Math.floor(half / 2), line.length - maxChars));
    const end = Math.min(line.length, start + maxChars);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < line.length ? "… [line truncated]" : "";
    return `${prefix}${line.slice(start, end)}${suffix}`;
  }

  async function listFiles(
    req: ListFilesRequest,
    signal?: AbortSignal,
  ): Promise<ListFilesResponse> {
    const compiledGlob = req.glob !== undefined ? globKit.compileGlob(req.glob) : null;
    if (compiledGlob !== null && !compiledGlob.ok) {
      return { kind: "invalid_glob", message: compiledGlob.error };
    }
    const glob = compiledGlob?.glob ?? null;

    const resolved = await resolveInspectionTarget(req.targetPath, signal);
    if (!resolved.ok) return resolved.failure;
    const { canonicalRoot, isFile, isDirectory } = resolved.target;
    if (!isDirectory) {
      return { kind: "not_a_directory", isRegularFile: isFile };
    }

    const maxInspectedEntries = req.limits?.maxInspectedEntries ?? DEFAULT_MAX_INSPECTED_ENTRIES;
    const maxVisitedDirs = req.limits?.maxVisitedDirs ?? DEFAULT_MAX_VISITED_DIRS;
    const maxDepth = req.maxDepth ?? Number.POSITIVE_INFINITY;

    const rootScan = await readBoundedDirents(
      canonicalRoot,
      canonicalRoot,
      maxInspectedEntries,
      signal,
    );
    if (rootScan.kind === "aborted") return { kind: "aborted" };
    if (rootScan.kind === "error") {
      const code = errCode(rootScan.err);
      return {
        kind: "fs_error",
        ...(code !== undefined ? { code } : {}),
        message: errMsg(rootScan.err),
      };
    }

    const localWorkspace = toLocal(req.workspaceDir);
    const ignoreCtx = await initIgnoreContext(canonicalRoot, localWorkspace, true);
    if (!ignoreCtx.ok) {
      return { kind: "fs_error", message: ignoreCtx.message };
    }
    const { ignoreRoot, baseStack } = ignoreCtx;

    const visitedDirs = new Set<string>([normCanonical(canonicalRoot)]);
    const entries: string[] = [];
    let enumeratedEntries = rootScan.dirents.length;
    let inspectedEntries = 0;
    let unreadableDirs = 0;
    let stopReason: ListStopReason | null = null;
    let ignoreError: string | null = null;
    let aborted = false;

    async function walkDir(
      dirCanonical: string,
      relFromTarget: string,
      relFromIgnoreRoot: string,
      depth: number,
      ignoreStack: readonly GitignoreRuleSet[],
      preloaded?: { dirents: DirentLike[]; hitCap: boolean },
    ): Promise<void> {
      if (signal?.aborted) {
        aborted = true;
        return;
      }

      let dirents: DirentLike[];
      let hitDirEntryCap = false;
      if (preloaded !== undefined) {
        dirents = preloaded.dirents;
        hitDirEntryCap = preloaded.hitCap;
      } else {
        const remain = Math.max(0, maxInspectedEntries - enumeratedEntries);
        const scan = await readBoundedDirents(dirCanonical, canonicalRoot, remain, signal);
        if (scan.kind === "aborted") {
          aborted = true;
          return;
        }
        if (scan.kind === "error") {
          unreadableDirs += 1;
          return;
        }
        enumeratedEntries += scan.dirents.length;
        dirents = scan.dirents;
        hitDirEntryCap = scan.hitCap;
      }

      // Any `.gitignore` inside the walked subtree must stay contained within `canonicalRoot`
      // (never escaping to sibling workspace directories during a subdirectory call).
      let localStack = ignoreStack;
      const dirIgnore = await readIgnoreRules(
        path.join(dirCanonical, ".gitignore"),
        canonicalRoot,
        relFromIgnoreRoot,
      );
      if (dirIgnore.kind === "failed") {
        ignoreError = dirIgnore.message;
        return;
      }
      if (dirIgnore.ruleset !== null) {
        localStack = [...ignoreStack, dirIgnore.ruleset];
      }

      const realChildDirKeys = new Set<string>();
      for (const d of dirents) {
        if (!d.isSymbolicLink() && d.isDirectory()) {
          const dRelTarget = relFromTarget === "" ? d.name : `${relFromTarget}/${d.name}`;
          const dRelIgnore = relFromIgnoreRoot === "" ? d.name : `${relFromIgnoreRoot}/${d.name}`;
          if (gitignoreKit.isIgnored(localStack, dRelIgnore, true)) continue;
          const willEmit = glob === null ? true : glob.matches(dRelTarget, true);
          const willDescend = depth < maxDepth && (glob === null || glob.canDescend(dRelTarget));
          if (willEmit || willDescend) {
            realChildDirKeys.add(normCanonical(path.join(dirCanonical, d.name)));
          }
        }
      }

      for (const d of dirents) {
        if (signal?.aborted) {
          aborted = true;
          return;
        }
        if (inspectedEntries >= maxInspectedEntries) {
          stopReason = "entry_cap";
          return;
        }
        inspectedEntries += 1;

        const childFull = path.join(dirCanonical, d.name);
        const childRelTarget = relFromTarget === "" ? d.name : `${relFromTarget}/${d.name}`;
        const childRelIgnore = relFromIgnoreRoot === "" ? d.name : `${relFromIgnoreRoot}/${d.name}`;

        let childIsFile = d.isFile();
        let childIsDir = d.isDirectory();
        let childCanonical = childFull;

        if (d.isSymbolicLink()) {
          if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, childFull)) !== null) {
            continue;
          }
          try {
            const targetReal = await fs.realpath(childFull);
            if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, targetReal)) !== null) {
              continue;
            }
            if (!isWithinRoot(targetReal, canonicalRoot)) continue;
            if (hasGitSegment(relSlash(canonicalRoot, targetReal))) continue;
            const targetStat = await fs.lstat(targetReal);
            childIsFile = targetStat.isFile();
            childIsDir = targetStat.isDirectory();
            childCanonical = targetReal;
            if (childIsDir) {
              const key = normCanonical(targetReal);
              if (visitedDirs.has(key) || realChildDirKeys.has(key)) {
                continue;
              }
            }
          } catch (err) {
            const code = errCode(err);
            if (code === "EACCES" || code === "EPERM") {
              unreadableDirs += 1;
            }
            continue;
          }
        }

        if (!childIsFile && !childIsDir) {
          continue;
        }

        if (gitignoreKit.isIgnored(localStack, childRelIgnore, childIsDir)) {
          continue;
        }

        const matchesEntry = glob === null ? true : glob.matches(childRelTarget, childIsDir);
        if (matchesEntry) {
          if (entries.length >= req.limit) {
            stopReason = "limit";
            return;
          }
          entries.push(childIsDir ? `${childRelTarget}/` : childRelTarget);
        }

        if (childIsDir && depth < maxDepth) {
          if (glob !== null && !glob.canDescend(childRelTarget)) {
            continue;
          }
          const dirKey = normCanonical(childCanonical);
          if (visitedDirs.has(dirKey)) {
            continue;
          }
          if (visitedDirs.size >= maxVisitedDirs) {
            stopReason = "dir_cap";
            return;
          }
          visitedDirs.add(dirKey);
          await walkDir(childCanonical, childRelTarget, childRelIgnore, depth + 1, localStack);
          if (aborted || ignoreError !== null || stopReason !== null) return;
        }
      }

      if (hitDirEntryCap && stopReason === null) {
        stopReason = "entry_cap";
      }
    }

    const rootRelIgnore = relSlash(ignoreRoot, canonicalRoot);
    await walkDir(canonicalRoot, "", rootRelIgnore, 1, baseStack, rootScan);
    if (aborted || signal?.aborted) return { kind: "aborted" };
    if (ignoreError !== null) return { kind: "fs_error", message: ignoreError };

    return {
      kind: "ok",
      entries,
      stopReason,
      unreadableDirs,
      inspectedEntries,
      visitedDirs: visitedDirs.size,
    };
  }

  async function searchFiles(
    req: SearchFilesRequest,
    signal?: AbortSignal,
  ): Promise<SearchFilesResponse> {
    const patternCheck = regexKit.validatePattern(req.pattern, req.literal);
    if (!patternCheck.ok) {
      return { kind: "invalid_pattern", detail: patternCheck.detail, hint: patternCheck.hint };
    }
    const compiledGlob = req.glob !== undefined ? globKit.compileGlob(req.glob) : null;
    if (compiledGlob !== null && !compiledGlob.ok) {
      return { kind: "invalid_glob", message: compiledGlob.error };
    }
    const glob = compiledGlob?.glob ?? null;

    const resolved = await resolveInspectionTarget(req.targetPath, signal);
    if (!resolved.ok) return resolved.failure;
    const { canonicalRoot, isFile, isDirectory } = resolved.target;
    if (!isFile && !isDirectory) {
      return { kind: "not_searchable_target" };
    }

    const maxInspectedEntries = req.limits?.maxInspectedEntries ?? DEFAULT_MAX_INSPECTED_ENTRIES;
    const maxVisitedDirs = req.limits?.maxVisitedDirs ?? DEFAULT_MAX_VISITED_DIRS;
    const maxFileBytes = req.limits?.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
    const maxTotalBytes = req.limits?.maxTotalBytes ?? DEFAULT_MAX_TOTAL_BYTES;
    const matcher = regexKit.createMatcher(req.pattern, req.literal, req.limits?.regexTimeoutMs);

    const matches: SearchMatchItem[] = [];
    let totalScannedBytes = 0;
    let oversizedFiles = 0;
    let unreadableFiles = 0;
    let unreadableDirs = 0;
    let inspectedEntries = 0;
    let stopReason: SearchStopReason | null = null;
    let regexTimeoutMessage: string | null = null;
    let ignoreError: string | null = null;
    let aborted = false;

    async function scanCandidateFile(
      candidatePath: string,
      relPath: string,
      containmentRoot: string | null,
      isDirectSingleFile: boolean,
    ): Promise<
      | { kind: "ok" }
      | { kind: "binary" }
      | { kind: "skipped_non_candidate" }
      | { kind: "unreadable" }
      | { kind: "secret_refused"; secretName: string }
    > {
      if (signal?.aborted) {
        aborted = true;
        return { kind: "ok" };
      }

      const opened = await openVerifiedRegularFile(
        candidatePath,
        containmentRoot,
        !isDirectSingleFile,
      );
      if (opened.kind === "secret") {
        if (isDirectSingleFile) {
          return { kind: "secret_refused", secretName: opened.secretName };
        }
        return { kind: "skipped_non_candidate" };
      }
      if (opened.kind === "out_of_root" || opened.kind === "not_regular") {
        if (isDirectSingleFile) {
          throw Object.assign(new Error("target is no longer a regular file"), { code: "EINVAL" });
        }
        return { kind: "skipped_non_candidate" };
      }
      if (opened.kind === "error") {
        if (isDirectSingleFile) throw opened.err;
        return { kind: "unreadable" };
      }

      const { fh, size: initialFileSize } = opened;
      const fileMatchesStart = matches.length;
      let currentParts: Buffer[] = [];
      let currentHasBytes = false;
      const batch: Array<{ lineNo: number; text: string }> = [];

      const flushBatch = (): boolean => {
        if (batch.length === 0) return true;
        const outcome = matcher.matchBatch(batch.map((b) => b.text));
        if (!outcome.ok) {
          regexTimeoutMessage = outcome.message;
          batch.length = 0;
          return false;
        }
        for (const hit of outcome.hits) {
          if (matches.length >= req.limit) {
            stopReason = "limit";
            batch.length = 0;
            return false;
          }
          const item = batch[hit.lineIndex]!;
          matches.push({
            relPath,
            line: item.lineNo,
            text: clipMatchedLine(item.text, hit.matchStart, hit.matchEnd, MAX_DISPLAY_LINE_CHARS),
          });
        }
        batch.length = 0;
        return true;
      };

      try {
        let fileScanned = 0;
        let lineNo = 1;

        const pushDecodedLine = (): boolean => {
          let text = Buffer.concat(currentParts).toString("utf8");
          if (text.endsWith("\r")) text = text.slice(0, -1);
          currentParts = [];
          currentHasBytes = false;
          batch.push({ lineNo, text });
          lineNo += 1;
          if (batch.length >= BATCH_LINES) {
            return flushBatch();
          }
          return true;
        };

        let firstChunk = true;
        for (;;) {
          if (signal?.aborted) {
            aborted = true;
            return { kind: "ok" };
          }

          const fileRemain = maxFileBytes - fileScanned;
          const totalRemain = maxTotalBytes - totalScannedBytes;
          if (fileRemain <= 0 || totalRemain <= 0) {
            // Use `initialFileSize` (and a 1-byte probe ONLY when `totalRemain > 0` so physical
            // reads never exceed `maxTotalBytes`) to distinguish exact-boundary EOF from a cut.
            let hasUnread = initialFileSize > fileScanned;
            let cutAtNewline = false;
            if (totalRemain > 0) {
              const probe = Buffer.alloc(1);
              const { bytesRead: more } = await fh.read(probe, 0, 1, fileScanned);
              totalScannedBytes += more;
              if (more > 0) {
                hasUnread = true;
                cutAtNewline = probe[0] === 0x0a;
              } else {
                hasUnread = false;
              }
            }
            if (hasUnread) {
              if (currentHasBytes && cutAtNewline) {
                if (!pushDecodedLine()) return { kind: "ok" };
              }
              if (!flushBatch()) return { kind: "ok" };
              if (fileRemain <= 0) {
                oversizedFiles += 1;
              } else {
                stopReason = "total_byte_cap";
              }
              return { kind: "ok" };
            }
            if (currentHasBytes) {
              if (!pushDecodedLine()) return { kind: "ok" };
            }
            flushBatch();
            return { kind: "ok" };
          }

          const readCap = firstChunk ? BINARY_PROBE_BYTES : CHUNK_BYTES;
          firstChunk = false;
          const toRead = Math.min(readCap, fileRemain, totalRemain);
          const buf = Buffer.allocUnsafe(toRead);
          const { bytesRead } = await fh.read(buf, 0, toRead, fileScanned);
          if (signal?.aborted) {
            aborted = true;
            return { kind: "ok" };
          }
          if (bytesRead === 0) {
            if (currentHasBytes) {
              if (!pushDecodedLine()) return { kind: "ok" };
            }
            flushBatch();
            return { kind: "ok" };
          }

          fileScanned += bytesRead;
          totalScannedBytes += bytesRead;

          const slice = buf.subarray(0, bytesRead);
          if (slice.includes(0)) {
            matches.length = fileMatchesStart;
            return { kind: "binary" };
          }

          let from = 0;
          for (let i = 0; i < bytesRead; i += 1) {
            if (slice[i] === 0x0a) {
              if (i > from) {
                currentParts.push(Buffer.from(slice.subarray(from, i)));
                currentHasBytes = true;
              }
              if (!pushDecodedLine()) return { kind: "ok" };
              from = i + 1;
            }
          }
          if (from < bytesRead) {
            currentParts.push(Buffer.from(slice.subarray(from, bytesRead)));
            currentHasBytes = true;
          }
        }
      } catch (err) {
        if (isDirectSingleFile) throw err;
        // Keep matches from already-completed lines; discard only the incomplete trailing line.
        currentParts = [];
        currentHasBytes = false;
        flushBatch();
        return { kind: "unreadable" };
      } finally {
        await fh.close().catch(() => undefined);
      }
    }

    if (isFile) {
      try {
        const res = await scanCandidateFile(canonicalRoot, "", canonicalRoot, true);
        if (aborted || signal?.aborted) return { kind: "aborted" };
        if (res.kind === "secret_refused") {
          return { kind: "secret_refused", secretName: res.secretName };
        }
        if (regexTimeoutMessage !== null) {
          return { kind: "regex_timeout", message: regexTimeoutMessage };
        }
        if (res.kind === "binary") return { kind: "binary_file" };
        return {
          kind: "ok",
          singleFile: true,
          matches,
          stopReason,
          oversizedFiles,
          unreadableFiles: 0,
          unreadableDirs: 0,
          maxFileBytes,
          maxTotalBytes,
          inspectedEntries: 1,
          visitedDirs: 0,
        };
      } catch (err) {
        if (signal?.aborted) return { kind: "aborted" };
        const code = errCode(err);
        return {
          kind: "fs_error",
          ...(code !== undefined ? { code } : {}),
          message: errMsg(err),
        };
      }
    }

    const rootScan = await readBoundedDirents(
      canonicalRoot,
      canonicalRoot,
      maxInspectedEntries,
      signal,
    );
    if (rootScan.kind === "aborted") return { kind: "aborted" };
    if (rootScan.kind === "error") {
      const code = errCode(rootScan.err);
      return {
        kind: "fs_error",
        ...(code !== undefined ? { code } : {}),
        message: errMsg(rootScan.err),
      };
    }

    const localWorkspace = toLocal(req.workspaceDir);
    const ignoreCtx = await initIgnoreContext(canonicalRoot, localWorkspace, true);
    if (!ignoreCtx.ok) {
      return { kind: "fs_error", message: ignoreCtx.message };
    }
    const { ignoreRoot, baseStack } = ignoreCtx;
    const visitedDirs = new Set<string>([normCanonical(canonicalRoot)]);
    let enumeratedEntries = rootScan.dirents.length;

    async function walkSearchDir(
      dirCanonical: string,
      relFromTarget: string,
      relFromIgnoreRoot: string,
      ignoreStack: readonly GitignoreRuleSet[],
      preloaded?: { dirents: DirentLike[]; hitCap: boolean },
    ): Promise<void> {
      if (signal?.aborted) {
        aborted = true;
        return;
      }

      let dirents: DirentLike[];
      let hitDirEntryCap = false;
      if (preloaded !== undefined) {
        dirents = preloaded.dirents;
        hitDirEntryCap = preloaded.hitCap;
      } else {
        const remain = Math.max(0, maxInspectedEntries - enumeratedEntries);
        const scan = await readBoundedDirents(dirCanonical, canonicalRoot, remain, signal);
        if (scan.kind === "aborted") {
          aborted = true;
          return;
        }
        if (scan.kind === "error") {
          unreadableDirs += 1;
          return;
        }
        enumeratedEntries += scan.dirents.length;
        dirents = scan.dirents;
        hitDirEntryCap = scan.hitCap;
      }

      let localStack = ignoreStack;
      const dirIgnore = await readIgnoreRules(
        path.join(dirCanonical, ".gitignore"),
        canonicalRoot,
        relFromIgnoreRoot,
      );
      if (dirIgnore.kind === "failed") {
        ignoreError = dirIgnore.message;
        return;
      }
      if (dirIgnore.ruleset !== null) {
        localStack = [...ignoreStack, dirIgnore.ruleset];
      }

      const realChildDirKeys = new Set<string>();
      for (const d of dirents) {
        if (!d.isSymbolicLink() && d.isDirectory()) {
          const dRelTarget = relFromTarget === "" ? d.name : `${relFromTarget}/${d.name}`;
          const dRelIgnore = relFromIgnoreRoot === "" ? d.name : `${relFromIgnoreRoot}/${d.name}`;
          if (gitignoreKit.isIgnored(localStack, dRelIgnore, true)) continue;
          if (glob !== null && !glob.canDescend(dRelTarget)) continue;
          realChildDirKeys.add(normCanonical(path.join(dirCanonical, d.name)));
        }
      }

      for (const d of dirents) {
        if (signal?.aborted) {
          aborted = true;
          return;
        }
        if (inspectedEntries >= maxInspectedEntries) {
          stopReason = "entry_cap";
          return;
        }
        inspectedEntries += 1;

        const childFull = path.join(dirCanonical, d.name);
        const childRelTarget = relFromTarget === "" ? d.name : `${relFromTarget}/${d.name}`;
        const childRelIgnore = relFromIgnoreRoot === "" ? d.name : `${relFromIgnoreRoot}/${d.name}`;

        let childIsFile = d.isFile();
        let childIsDir = d.isDirectory();
        let childCanonical = childFull;

        if (d.isSymbolicLink()) {
          if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, childFull)) !== null) {
            continue;
          }
          try {
            const targetReal = await fs.realpath(childFull);
            if ((await secretStoreKit.secretStoreHit(fsSecretAdapter, targetReal)) !== null) {
              continue;
            }
            if (!isWithinRoot(targetReal, canonicalRoot)) continue;
            if (hasGitSegment(relSlash(canonicalRoot, targetReal))) continue;
            const targetStat = await fs.lstat(targetReal);
            childIsFile = targetStat.isFile();
            childIsDir = targetStat.isDirectory();
            childCanonical = targetReal;
            if (childIsDir) {
              const key = normCanonical(targetReal);
              if (visitedDirs.has(key) || realChildDirKeys.has(key)) {
                continue;
              }
            }
          } catch (err) {
            const code = errCode(err);
            if (code === "EACCES" || code === "EPERM") {
              unreadableDirs += 1;
            }
            continue;
          }
        }

        if (!childIsFile && !childIsDir) {
          continue;
        }

        if (gitignoreKit.isIgnored(localStack, childRelIgnore, childIsDir)) {
          continue;
        }

        if (childIsFile) {
          if (glob !== null && !glob.matches(childRelTarget, false)) {
            continue;
          }
          if (totalScannedBytes >= maxTotalBytes) {
            stopReason = "total_byte_cap";
            return;
          }
          const scanRes = await scanCandidateFile(
            childCanonical,
            childRelTarget,
            canonicalRoot,
            false,
          );
          if (scanRes.kind === "unreadable") {
            unreadableFiles += 1;
          }
          if (
            aborted ||
            ignoreError !== null ||
            regexTimeoutMessage !== null ||
            stopReason !== null
          ) {
            return;
          }
        } else if (childIsDir) {
          if (glob !== null && !glob.canDescend(childRelTarget)) {
            continue;
          }
          const dirKey = normCanonical(childCanonical);
          if (visitedDirs.has(dirKey)) continue;
          if (visitedDirs.size >= maxVisitedDirs) {
            stopReason = "dir_cap";
            return;
          }
          visitedDirs.add(dirKey);
          await walkSearchDir(childCanonical, childRelTarget, childRelIgnore, localStack);
          if (
            aborted ||
            ignoreError !== null ||
            regexTimeoutMessage !== null ||
            stopReason !== null
          ) {
            return;
          }
        }
      }

      if (hitDirEntryCap && stopReason === null) {
        stopReason = "entry_cap";
      }
    }

    const rootRelIgnore = relSlash(ignoreRoot, canonicalRoot);
    await walkSearchDir(canonicalRoot, "", rootRelIgnore, baseStack, rootScan);
    if (aborted || signal?.aborted) return { kind: "aborted" };
    if (ignoreError !== null) return { kind: "fs_error", message: ignoreError };
    if (regexTimeoutMessage !== null) {
      return { kind: "regex_timeout", message: regexTimeoutMessage };
    }

    return {
      kind: "ok",
      singleFile: false,
      matches,
      stopReason,
      oversizedFiles,
      unreadableFiles,
      unreadableDirs,
      maxFileBytes,
      maxTotalBytes,
      inspectedEntries,
      visitedDirs: visitedDirs.size,
    };
  }

  return { listFiles, searchFiles };
}
