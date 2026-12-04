/**
 * Secret-store guard and filesystem-order path resolver shared by the file tools
 * (read_file, write_file, edit_file).
 *
 * `.vault.toml` and `.project_config.toml` hold the user's API keys, agent vault entries and
 * command policy. All three file tools refuse them before statting, reading, diffing, creating
 * directories, or writing: `read_file` is auto-approved under read-only approval, and under
 * `allow-all` approval `write_file` and `edit_file` would otherwise both mutate
 * `[command_policy]` or credentials and echo existing plaintext secrets back into the
 * conversation inside their unified diffs.
 *
 * The primary expansion preserves exact host/port path semantics (anchoring relative workspaces
 * to `process.cwd()`, expanding symlinks before `..`, verifying directories before stepping `..`,
 * and never adopting sibling names on non-secret paths), verifies hard-linked targets (`nlink > 1`)
 * and configured / `agent_state/.vault.toml` symlink backings (including uncreated targets and
 * `.tmp-*` staging files), and runs a refusal-only quirk pass for Windows/NTFS aliases.
 */
import path from "node:path";
import { errorCode, localFsPort } from "./fs-port.js";
import type { FsFileIdentity, FsPort, FsStat, ToolFs } from "./fs-port.js";

/** Basenames of the Harness secret and policy stores, compared in lowercase. */
const SECRET_BASENAMES: ReadonlySet<string> = new Set([".vault.toml", ".project_config.toml"]);

/** Symlink hops followed before reporting `ELOOP` (mirrors atomic-write.ts). */
const MAX_SYMLINK_HOPS = 40;

const WSL_UNC_PREFIX = /^(?:\\\\\?[\\/]UNC[\\/]|\\\\|\/\/)(?:wsl\.localhost|wsl\$)[\\/]/i;

const DIAGNOSTIC_TARGET = Symbol("diagnosticTarget");

export type SecretStoreAction = "read" | "write" | "edit";

export type CheckedPathOutcome =
  | { kind: "secret"; store: string }
  | {
      kind: "ok";
      /** Expanded non-symlink target path in the port's native path syntax. */
      targetPath: string;
      /** Symlink-expanded path preserving workspace spelling for missing-path hints. */
      diagnosticPath: string;
      /** Canonical realpath when `targetPath` already exists on disk, else `null`. */
      existingRealPath: string | null;
      /** `(dev, ino)` identity of `existingRealPath` when already present on disk, else `null`. */
      existingIdentity: FsFileIdentity | null;
      /** Canonical realpath of the deepest existing ancestor directory, when resolvable. */
      verifiedAncestorRealPath: string | null;
      /** `(dev, ino)` identity of `verifiedAncestorRealPath` when anchored for a missing path. */
      verifiedAncestorIdentity: FsFileIdentity | null;
      /** Missing relative segments below `verifiedAncestorRealPath` (empty when parent exists). */
      missingParentSegments: string[];
      /** `(dev, ino)` identities of known protected stores, re-checked on opened descriptors. */
      forbiddenIdentities: FsFileIdentity[];
    };

export function isWindowsWorkspace(workspaceDir: string): boolean {
  return process.platform === "win32" || /^(?:\\\\|[A-Za-z]:)/.test(workspaceDir);
}

export function isWslUncPath(targetPath: string): boolean {
  return WSL_UNC_PREFIX.test(targetPath);
}

export function pathOpsFor(targetPath: string): typeof path.posix | typeof path.win32 {
  return /^(?:\\\\|[A-Za-z]:)/.test(targetPath) ? path.win32 : path.posix;
}

export function parentDirectory(targetPath: string): string {
  return pathOpsFor(targetPath).dirname(targetPath);
}

export function isAbortError(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === "AbortError";
}

export function errorDiagnosticTarget(err: unknown): string | undefined {
  if (err !== null && typeof err === "object" && DIAGNOSTIC_TARGET in err) {
    const val = (err as Record<symbol, unknown>)[DIAGNOSTIC_TARGET];
    return typeof val === "string" ? val : undefined;
  }
  return undefined;
}

function attachDiagnosticTarget<T>(err: T, target: string): T {
  if (err !== null && typeof err === "object" && !(DIAGNOSTIC_TARGET in err)) {
    Object.defineProperty(err, DIAGNOSTIC_TARGET, {
      value: target,
      enumerable: false,
      configurable: true,
    });
  }
  return err;
}

/**
 * Anchors a relative `workspaceDir` (such as `"."` or `"packages/core"`) against `process.cwd()`
 * without collapsing `..` ahead of symlink expansion, so relative and absolute spellings of the
 * same workspace resolve `../...` identically.
 */
export function anchorWorkspaceDir(workspaceDir: string): string {
  if (isWindowsWorkspace(workspaceDir)) {
    if (/^(?:\\\\|[A-Za-z]:[\\/])/.test(workspaceDir)) return workspaceDir;
    return path.win32.resolve(workspaceDir);
  }
  if (workspaceDir.startsWith("/")) return workspaceDir;
  const cwd = process.cwd();
  if (workspaceDir === "" || workspaceDir === ".") return cwd;
  return cwd.endsWith("/") ? `${cwd}${workspaceDir}` : `${cwd}/${workspaceDir}`;
}

/**
 * Joins `workspaceDir` and `filePath` WITHOUT collapsing `..` segments ahead of symlink
 * expansion, so `symlink_dir/..` steps up from the symlink's physical target the way the OS
 * kernel does rather than stripping `symlink_dir` lexically.
 */
export function joinUncollapsedPath(workspaceDir: string, filePath: string): string {
  const anchoredWs = anchorWorkspaceDir(workspaceDir);
  if (isWindowsWorkspace(anchoredWs)) {
    const normInput = filePath.startsWith("//") ? filePath.replace(/\//g, "\\") : filePath;
    if (/^(?:\\\\|[A-Za-z]:[\\/])/.test(normInput)) return normInput;
    if (normInput.startsWith("\\") || normInput.startsWith("/")) {
      const { root } = parseRootAndRest(anchoredWs, true);
      const driveRoot = /^[A-Za-z]:[\\/]/.exec(root)?.[0] ?? root;
      return `${driveRoot}${normInput.slice(1)}`;
    }
    if (/^[A-Za-z]:/.test(normInput)) {
      const sameDrive = normInput[0]!.toLowerCase() === anchoredWs[0]?.toLowerCase();
      const rel = normInput.slice(2);
      if (!sameDrive) return `${normInput.slice(0, 2)}\\${rel}`;
      return anchoredWs.endsWith("\\") || anchoredWs.endsWith("/")
        ? `${anchoredWs}${rel}`
        : `${anchoredWs}\\${rel}`;
    }
    return anchoredWs.endsWith("\\") || anchoredWs.endsWith("/")
      ? `${anchoredWs}${normInput}`
      : `${anchoredWs}\\${normInput}`;
  }
  if (filePath.startsWith("/")) return filePath;
  return anchoredWs.endsWith("/") ? `${anchoredWs}${filePath}` : `${anchoredWs}/${filePath}`;
}

/** Standard lexical resolution used as the initial fallback for missing-path diagnostics. */
export function resolveDiagnosticPath(workspaceDir: string, filePath: string): string {
  const anchoredWs = anchorWorkspaceDir(workspaceDir);
  return isWindowsWorkspace(anchoredWs)
    ? path.win32.resolve(anchoredWs, filePath)
    : path.resolve(anchoredWs, filePath);
}

function parseRootAndRest(
  targetPath: string,
  winMode: boolean,
): {
  ops: typeof path.posix | typeof path.win32;
  root: string;
  rest: string;
} {
  if (!winMode) {
    if (targetPath.startsWith("/")) {
      return { ops: path.posix, root: "/", rest: targetPath.replace(/^\/+/, "") };
    }
    return { ops: path.posix, root: "", rest: targetPath };
  }
  const normalizedUnc = targetPath.startsWith("//") ? targetPath.replace(/\//g, "\\") : targetPath;
  const extMatch = /^(\\\\\?[\\/](?:UNC[\\/][^\\/]+[\\/][^\\/]+[\\/]|[A-Za-z]:[\\/]))(.*)$/i.exec(
    normalizedUnc,
  );
  if (extMatch) {
    return {
      ops: path.win32,
      root: extMatch[1]!.replace(/\//g, "\\"),
      rest: extMatch[2]!,
    };
  }
  const ops = /^(?:\\\\|[A-Za-z]:)/.test(normalizedUnc) ? path.win32 : path.posix;
  if (ops === path.posix && normalizedUnc.startsWith("/")) {
    return { ops: path.posix, root: "/", rest: normalizedUnc.replace(/^\/+/, "") };
  }
  const { root } = ops.parse(normalizedUnc);
  return { ops, root, rest: normalizedUnc.slice(root.length) };
}

function splitSegments(rest: string, ops: typeof path.posix | typeof path.win32): string[] {
  return (ops === path.win32 ? rest.split(/[\\/]+/) : rest.split(/\/+/)).filter(Boolean);
}

function joinFromRoot(
  ops: typeof path.posix | typeof path.win32,
  root: string,
  segments: string[],
): string {
  if (root.length === 0) return segments.join(ops.sep);
  if (segments.length === 0) return root;
  if (ops === path.win32) {
    if (/^[A-Za-z]:$/.test(root) || root.endsWith("\\") || root.endsWith("/")) {
      return `${root}${segments.join("\\")}`;
    }
    return `${root}\\${segments.join("\\")}`;
  }
  return root.endsWith("/") ? `${root}${segments.join("/")}` : `${root}/${segments.join("/")}`;
}

function normalizeSegment(raw: string): string {
  const withoutDrive = raw.replace(/^[A-Za-z]:/, "");
  const withoutStream = withoutDrive.split(":")[0]!;
  return withoutStream.replace(/[. ]+$/u, "").toLowerCase();
}

/**
 * Matches `.vault.toml`, `.project_config.toml`, and their in-place `atomicWriteFile` staging
 * files (`..vault.toml.tmp-*` / `..project_config.toml.tmp-*`).
 */
function matchedSecretStore(normalized: string): string | null {
  if (SECRET_BASENAMES.has(normalized)) return normalized;
  for (const store of SECRET_BASENAMES) {
    if (normalized.startsWith(`.${store}.tmp-`)) return store;
  }
  return null;
}

/**
 * Checks one or more path strings lexically (no filesystem I/O): returns the matched
 * secret-store basename when any `/` or `\` segment matches after case/ADS/trailing-dot
 * normalization, or `null` otherwise.
 */
export function lexicalSecretStoreHit(...candidates: string[]): string | null {
  for (const candidatePath of candidates) {
    for (const raw of candidatePath.split(/[\\/]+/)) {
      const hit = matchedSecretStore(normalizeSegment(raw));
      if (hit !== null) return hit;
    }
  }
  return null;
}

/**
 * Strips NTFS Alternate Data Stream suffixes and Win32 trailing dots/spaces from non-special
 * segments while preserving UNC (`\\server\share\`), device (`\\?\C:\`), drive (`C:\`), and
 * POSIX (`/`) roots intact. Used only by the refusal-only quirk check.
 */
export function stripWin32SegmentQuirks(targetPath: string, winMode: boolean): string {
  const { ops, root, rest } = parseRootAndRest(targetPath, winMode);
  const rawSegments = splitSegments(rest, path.win32);
  let changed = false;
  const cleaned = rawSegments.map((seg) => {
    if (seg === "." || seg === "..") return seg;
    const stripped = seg.split(":")[0]!.replace(/[. ]+$/u, "");
    if (stripped.length === 0 || stripped === seg) return seg;
    changed = true;
    return stripped;
  });
  return changed ? joinFromRoot(ops, root, cleaned) : targetPath;
}

async function realpathDeterminate(
  fs: FsPort,
  target: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    return await fs.realpath(target, signal);
  } catch (err) {
    const code = errorCode(err);
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") return null;
    throw err;
  }
}

async function readlinkDeterminate(
  fs: FsPort,
  target: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    return await fs.readlink(target, signal);
  } catch (err) {
    const code = errorCode(err);
    if (code === "EINVAL" || code === "EISDIR" || code === "ENOENT" || code === "ENOTDIR") {
      return null;
    }
    throw err;
  }
}

async function statDeterminateStrict(
  fs: FsPort,
  target: string,
  noFollow: boolean,
  signal?: AbortSignal,
): Promise<FsStat | null> {
  try {
    return await fs.stat(target, {
      ...(noFollow ? { noFollow: true } : {}),
      ...(signal ? { signal } : {}),
    });
  } catch (err) {
    const code = errorCode(err);
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") return null;
    throw err;
  }
}

export function appendSegment(
  ops: typeof path.posix | typeof path.win32,
  base: string,
  seg: string,
): string {
  if (base.length === 0) return seg;
  if (ops === path.win32) {
    if (base.endsWith("\\") || base.endsWith("/") || /^[A-Za-z]:$/.test(base)) {
      return `${base}${seg}`;
    }
    return `${base}\\${seg}`;
  }
  return base.endsWith("/") ? `${base}${seg}` : `${base}/${seg}`;
}

function stepParent(ops: typeof path.posix | typeof path.win32, cur: string, root: string): string {
  if (cur === root || cur.length <= root.length) return root;
  const parent = ops.dirname(cur);
  return parent.length < root.length ? root : parent;
}

function eloopError(target: string): Error & { code: string } {
  return Object.assign(new Error(`Too many levels of symbolic links: "${target}"`), {
    code: "ELOOP",
  });
}

function enotdirError(target: string): Error & { code: string } {
  return Object.assign(new Error(`ENOTDIR: not a directory, '${target}'`), { code: "ENOTDIR" });
}

function spliceSymlinkTarget(
  link: string,
  winMode: boolean,
  currentOps: typeof path.posix | typeof path.win32,
  currentRoot: string,
  currentCur: string,
  sandboxed: boolean,
): {
  ops: typeof path.posix | typeof path.win32;
  root: string;
  cur: string;
  segments: string[];
} {
  const allowWinSyntax = winMode || currentOps === path.win32;
  if (allowWinSyntax && /^(?:\\\\|\/\/|[A-Za-z]:[\\/])/.test(link)) {
    const norm = link.startsWith("//") ? link.replace(/\//g, "\\") : link;
    const parsed = parseRootAndRest(norm, true);
    return {
      ops: path.win32,
      root: parsed.root,
      cur: parsed.root,
      segments: splitSegments(parsed.rest, path.win32),
    };
  }
  if (
    currentOps === path.win32 &&
    (link.startsWith("\\") || (!sandboxed && link.startsWith("/")))
  ) {
    const driveRoot = /^[A-Za-z]:[\\/]/.exec(currentRoot)?.[0] ?? currentRoot;
    return {
      ops: path.win32,
      root: driveRoot,
      cur: driveRoot,
      segments: splitSegments(link.slice(1), path.win32),
    };
  }
  if (link.startsWith("/")) {
    return {
      ops: path.posix,
      root: "/",
      cur: "/",
      segments: splitSegments(link.replace(/^\/+/, ""), path.posix),
    };
  }
  const rel = currentOps === path.win32 ? link.replace(/^[A-Za-z]:/, "") : link;
  return {
    ops: currentOps,
    root: currentRoot,
    cur: currentCur,
    segments: splitSegments(rel, currentOps),
  };
}

function sameTargetPath(a: string, b: string): boolean {
  if (a === b) return true;
  if (
    process.platform === "win32" &&
    pathOpsFor(a) === path.win32 &&
    !isWslUncPath(a) &&
    !isWslUncPath(b)
  ) {
    return a.toLowerCase() === b.toLowerCase();
  }
  return false;
}

async function statDirectoryIdentity(
  fs: FsPort,
  dirPath: string | null,
  signal?: AbortSignal,
): Promise<FsFileIdentity | null> {
  if (dirPath === null) return null;
  const st = await statDeterminateStrict(fs, dirPath, true, signal);
  if (
    st !== null &&
    st.isDirectory &&
    typeof st.dev === "number" &&
    typeof st.ino === "number" &&
    (st.dev !== 0 || st.ino !== 0)
  ) {
    return { dev: st.dev, ino: st.ino };
  }
  return null;
}

async function sameExistingOrMissingDirectory(
  candDir: string,
  backDir: string,
  fs: FsPort,
  signal?: AbortSignal,
): Promise<boolean> {
  if (sameTargetPath(candDir, backDir)) return true;
  if (candDir.toLowerCase() !== backDir.toLowerCase()) return false;

  const candOps = pathOpsFor(candDir);
  const backOps = pathOpsFor(backDir);
  const { root: candRoot } = parseRootAndRest(candDir, candOps === path.win32);
  const { root: backRoot } = parseRootAndRest(backDir, backOps === path.win32);
  let curCand = candDir;
  let curBack = backDir;
  for (;;) {
    const [candId, backId] = await Promise.all([
      statDirectoryIdentity(fs, curCand, signal),
      statDirectoryIdentity(fs, curBack, signal),
    ]);
    if (candId !== null || backId !== null) {
      return (
        candId !== null && backId !== null && candId.dev === backId.dev && candId.ino === backId.ino
      );
    }
    if (curCand.length <= candRoot.length || curBack.length <= backRoot.length) return false;
    if (
      normalizeSegment(candOps.basename(curCand)) !== normalizeSegment(backOps.basename(curBack))
    ) {
      return false;
    }
    const nextCand = stepParent(candOps, curCand, candRoot);
    const nextBack = stepParent(backOps, curBack, backRoot);
    if (nextCand === curCand || nextBack === curBack) return false;
    curCand = nextCand;
    curBack = nextBack;
  }
}

async function matchesProtectedBacking(
  outcome: Extract<CheckedPathOutcome, { kind: "ok" }>,
  backing: Extract<CheckedPathOutcome, { kind: "ok" }>,
  fs: FsPort,
  signal?: AbortSignal,
): Promise<boolean> {
  const candidates =
    outcome.existingRealPath !== null && outcome.existingRealPath !== outcome.targetPath
      ? [outcome.targetPath, outcome.existingRealPath]
      : [outcome.targetPath];
  const backBase = normalizeSegment(pathOpsFor(backing.targetPath).basename(backing.targetPath));
  const backParent = parentDirectory(backing.targetPath);

  for (const candTarget of candidates) {
    if (sameTargetPath(candTarget, backing.targetPath)) return true;
    const candOps = pathOpsFor(candTarget);
    const { root } = parseRootAndRest(candTarget, candOps === path.win32);
    let probe = candTarget;
    while (probe !== root && probe.length > root.length) {
      const segNorm = normalizeSegment(candOps.basename(probe));
      if (segNorm === backBase || segNorm.startsWith(`.${backBase}.tmp-`)) {
        const candParent = parentDirectory(probe);
        if (await sameExistingOrMissingDirectory(candParent, backParent, fs, signal)) {
          return true;
        }
      }
      const nextProbe = stepParent(candOps, probe, root);
      if (nextProbe === probe) break;
      probe = nextProbe;
    }
  }
  return false;
}

function addAncestorDirectories(seed: string, into: Set<string>): void {
  const ops = pathOpsFor(seed);
  const { root } = parseRootAndRest(seed, ops === path.win32);
  let cur = seed;
  for (;;) {
    into.add(cur);
    into.add(appendSegment(ops, cur, "agent_state"));
    if (cur === root || cur.length <= root.length) break;
    const next = stepParent(ops, cur, root);
    if (next === cur) break;
    cur = next;
  }
}

function addAncestorStoreCandidates(seed: string, into: Set<string>): void {
  const ops = pathOpsFor(seed);
  const { root } = parseRootAndRest(seed, ops === path.win32);
  let cur = seed;
  for (;;) {
    into.add(appendSegment(ops, cur, ".vault.toml"));
    into.add(appendSegment(ops, cur, ".project_config.toml"));
    into.add(appendSegment(ops, appendSegment(ops, cur, "agent_state"), ".vault.toml"));
    if (cur === root || cur.length <= root.length) break;
    const next = stepParent(ops, cur, root);
    if (next === cur) break;
    cur = next;
  }
}

async function expandStoreSymlinkTarget(
  storeLinkPath: string,
  initialLinkTarget: string,
  fs: ToolFs,
  signal?: AbortSignal,
): Promise<Extract<CheckedPathOutcome, { kind: "ok" }> | null> {
  const lexicalParent = parentDirectory(storeLinkPath);
  const realParent = (await realpathDeterminate(fs, lexicalParent, signal)) ?? lexicalParent;
  const winMode = isWindowsWorkspace(storeLinkPath) || isWindowsWorkspace(realParent);
  let { ops, root } = parseRootAndRest(realParent, winMode);
  let cur = realParent;
  const firstSpliced = spliceSymlinkTarget(
    initialLinkTarget,
    winMode,
    ops,
    root,
    cur,
    fs.sandboxed,
  );
  ops = firstSpliced.ops;
  root = firstSpliced.root;
  cur = firstSpliced.cur;
  const queue = [...firstSpliced.segments];
  let hops = 1;

  while (queue.length > 0) {
    const seg = queue.shift()!;
    if (seg === ".") continue;
    if (seg === "..") {
      if (cur !== root) {
        const st = await statDeterminateStrict(fs, cur, true, signal);
        if (st === null || !st.isDirectory) return null;
      }
      cur = stepParent(ops, cur, root);
      continue;
    }
    const nextCur = appendSegment(ops, cur, seg);
    const link = await readlinkDeterminate(fs, nextCur, signal);
    if (link === null) {
      cur = nextCur;
      continue;
    }
    hops += 1;
    if (hops > MAX_SYMLINK_HOPS) return null;
    const spliced = spliceSymlinkTarget(link, winMode, ops, root, cur, fs.sandboxed);
    ops = spliced.ops;
    root = spliced.root;
    cur = spliced.cur;
    queue.unshift(...spliced.segments);
  }

  const out = await canonicalizeExpandedPath(cur, ops === path.win32, fs, signal, false);
  return out.kind === "ok" ? out : null;
}

async function findHardlinkedStageInDirectory(
  dir: string,
  baseLower: string | null,
  fallbackStore: string,
  targetDev: number,
  targetIno: number,
  fs: FsPort,
  ignorePermErrors: boolean,
  signal?: AbortSignal,
): Promise<string | null> {
  if (signal?.aborted) {
    throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
  }
  const dirOps = pathOpsFor(dir);
  let entries;
  try {
    entries = await fs.readdir(dir, signal);
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
    const code = errorCode(err);
    if (code === "ENOENT" || code === "ENOTDIR") return null;
    if (ignorePermErrors && (code === "EACCES" || code === "EPERM")) return null;
    throw err;
  }

  for (const entry of entries) {
    const normEntry = normalizeSegment(entry.name);
    const storeHit = matchedSecretStore(normEntry);
    const backingStageHit =
      baseLower !== null && normEntry.startsWith(`.${baseLower}.tmp-`) ? fallbackStore : null;
    const matched = storeHit ?? backingStageHit;
    if (matched === null) continue;
    const cand = appendSegment(dirOps, dir, entry.name);
    const st = await statDeterminateStrict(fs, cand, true, signal);
    if (st !== null && st.isFile && st.dev === targetDev && st.ino === targetIno) {
      return matched;
    }
    if (st !== null && st.isDirectory) {
      const stageSt = await statDeterminateStrict(
        fs,
        appendSegment(dirOps, cand, "stage"),
        true,
        signal,
      );
      if (
        stageSt !== null &&
        stageSt.isFile &&
        stageSt.dev === targetDev &&
        stageSt.ino === targetIno
      ) {
        return matched;
      }
    }
  }
  return null;
}

const TREE_SCAN_BATCH_SIZE = 16;

async function findHardlinkedStoreInWorkspaceTree(
  workspaceRoot: string,
  targetDev: number,
  targetIno: number,
  fs: FsPort,
  signal?: AbortSignal,
): Promise<string | null> {
  if (fs.findHardlinkedSecretStore !== undefined) {
    const delegated = await fs.findHardlinkedSecretStore(
      workspaceRoot,
      targetDev,
      targetIno,
      signal,
    );
    if (delegated !== undefined) return delegated;
  }

  const wsOps = pathOpsFor(workspaceRoot);
  const visitedDirs = new Set<string>();
  const frontier: string[] = [workspaceRoot];

  while (frontier.length > 0) {
    if (signal?.aborted) {
      throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
    }
    const batch = frontier.splice(0, TREE_SCAN_BATCH_SIZE).filter((dir) => {
      if (visitedDirs.has(dir)) return false;
      visitedDirs.add(dir);
      return true;
    });
    if (batch.length === 0) continue;

    const batchResults = await Promise.all(
      batch.map(async (dir): Promise<{ hit: string | null; subdirs: string[] }> => {
        if (signal?.aborted) {
          throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
        }
        let entries;
        try {
          entries = await fs.readdir(dir, signal);
        } catch (err) {
          if (signal?.aborted || isAbortError(err)) throw err;
          const code = errorCode(err);
          if (code === "ENOENT" || code === "ENOTDIR") return { hit: null, subdirs: [] };
          throw err;
        }

        const subdirs: string[] = [];
        for (const entry of entries) {
          if (signal?.aborted) {
            throw Object.assign(new Error("The operation was aborted"), { name: "AbortError" });
          }
          const storeHit = matchedSecretStore(normalizeSegment(entry.name));
          if (storeHit !== null) {
            const cand = appendSegment(wsOps, dir, entry.name);
            const st = await statDeterminateStrict(fs, cand, true, signal);
            if (st !== null && st.isFile && st.dev === targetDev && st.ino === targetIno) {
              return { hit: storeHit, subdirs: [] };
            }
            if (st !== null && st.isDirectory) {
              const stageSt = await statDeterminateStrict(
                fs,
                appendSegment(wsOps, cand, "stage"),
                true,
                signal,
              );
              if (
                stageSt !== null &&
                stageSt.isFile &&
                stageSt.dev === targetDev &&
                stageSt.ino === targetIno
              ) {
                return { hit: storeHit, subdirs: [] };
              }
            }
            continue;
          }
          if (entry.isDirectory) {
            // `readdir` Dirent.isDirectory is false for symlinks in Node `withFileTypes: true`.
            subdirs.push(appendSegment(wsOps, dir, entry.name));
          }
        }
        return { hit: null, subdirs };
      }),
    );

    for (const res of batchResults) {
      if (res.hit !== null) return res.hit;
      for (const sub of res.subdirs) frontier.push(sub);
    }
  }
  return null;
}

/**
 * When a confined sandbox masks a configured store (e.g. bubblewrap `--ro-bind /dev/null <store>`
 * or `--tmpfs <dir>`), `fs.stat` inside the sandbox sees a non-regular entry (`!st.isFile`). On a
 * same-kernel POSIX host (`localFsPort`), inspect the unmasked host path so its real underlying
 * regular-file `(dev, ino)` is still protected against hard-link aliases inside the sandbox.
 */
async function probeHostMaskedStoreIdentity(
  maskedStorePath: string,
  signal?: AbortSignal,
): Promise<FsStat | null> {
  if (process.platform === "win32" || isWindowsWorkspace(maskedStorePath)) return null;
  try {
    const hostReal = await realpathDeterminate(localFsPort, maskedStorePath, signal);
    if (hostReal === null) return null;
    const hostSt = await statDeterminateStrict(localFsPort, hostReal, true, signal);
    if (
      hostSt !== null &&
      hostSt.isFile &&
      typeof hostSt.dev === "number" &&
      typeof hostSt.ino === "number" &&
      (hostSt.dev !== 0 || hostSt.ino !== 0)
    ) {
      return hostSt;
    }
    return null;
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
    return null;
  }
}

type VerifyStoresOutcome = CheckedPathOutcome | { kind: "retry" };

/**
 * Enforces alias & backing-file protection with O(1) metadata cost on ordinary files:
 * 1. Configured stores (`protectedPaths` + `<workspaceDir>/agent_state/.vault.toml`) fail
 *    closed on indeterminate errors (`EACCES`), resolve host inodes/backings or fail
 *    conservatively when hidden by `/dev/null` or `--tmpfs` directory masks, and protect
 *    existing targets, uncreated backing paths of dangling store symlinks (case-insensitively),
 *    and `.tmp-<suffix>/stage` staging directories and files.
 * 2. Hard links are only physically possible on regular files when `targetSt.nlink !== 1`:
 *    ordinary files (`nlink === 1`) and directories pay zero workspace-tree scans, while
 *    hard-linked files (`nlink > 1` or unknown `nlink`) check configured/ancestor stores
 *    (including `.tmp-*` stages) and the full workspace directory tree uncapped.
 */
async function verifyAgainstProtectedStores(
  outcome: Extract<CheckedPathOutcome, { kind: "ok" }>,
  anchoredWorkspaceDir: string,
  protectedPaths: readonly string[] | undefined,
  fs: ToolFs,
  signal?: AbortSignal,
): Promise<VerifyStoresOutcome> {
  const wsOps = pathOpsFor(anchoredWorkspaceDir);
  const configuredStores = new Set<string>(protectedPaths ?? []);
  configuredStores.add(
    appendSegment(wsOps, appendSegment(wsOps, anchoredWorkspaceDir, "agent_state"), ".vault.toml"),
  );

  const storesByIdentity: Array<{ store: string; dev: number; ino: number }> = [];
  const configuredStageDirs: Array<{
    dir: string;
    baseLower: string;
    store: string;
    port: FsPort;
  }> = [];
  let unresolvedMaskedStore: string | null = null;
  const addConfiguredStageDir = (
    dir: string,
    baseLower: string,
    store: string,
    port: FsPort,
  ): void => {
    if (
      !configuredStageDirs.some(
        (entry) => entry.dir === dir && entry.baseLower === baseLower && entry.port === port,
      )
    ) {
      configuredStageDirs.push({ dir, baseLower, store, port });
    }
  };
  const recordIdentity = (store: string, st: FsStat): void => {
    if (
      typeof st.dev === "number" &&
      typeof st.ino === "number" &&
      (st.dev !== 0 || st.ino !== 0) &&
      !storesByIdentity.some((x) => x.dev === st.dev && x.ino === st.ino)
    ) {
      storesByIdentity.push({ store, dev: st.dev, ino: st.ino });
    }
  };

  for (const cand of configuredStores) {
    const store = cand.toLowerCase().endsWith(".project_config.toml")
      ? ".project_config.toml"
      : ".vault.toml";
    addConfiguredStageDir(parentDirectory(cand), store, store, fs);
    let resolvedRegularInSandbox = false;
    let sawNonFileInSandbox = false;

    const link = await readlinkDeterminate(fs, cand, signal);
    if (link !== null) {
      const backing = await expandStoreSymlinkTarget(cand, link, fs, signal);
      if (backing !== null) {
        if (await matchesProtectedBacking(outcome, backing, fs, signal)) {
          return { kind: "secret", store };
        }
        addConfiguredStageDir(
          parentDirectory(backing.targetPath),
          normalizeSegment(pathOpsFor(backing.targetPath).basename(backing.targetPath)),
          store,
          fs,
        );
        if (backing.existingRealPath !== null) {
          const bst = await statDeterminateStrict(fs, backing.existingRealPath, true, signal);
          if (bst !== null) {
            if (bst.isFile) {
              recordIdentity(store, bst);
              resolvedRegularInSandbox = true;
            } else {
              sawNonFileInSandbox = true;
            }
          }
        }
      }
    } else {
      const st = await statDeterminateStrict(fs, cand, true, signal);
      if (st !== null) {
        if (st.isFile) {
          recordIdentity(store, st);
          resolvedRegularInSandbox = true;
        } else {
          sawNonFileInSandbox = true;
        }
      }
    }

    // When confined (`fs.sandboxed`), a `--tmpfs` directory mount or `--ro-bind /dev/null` mask
    // hides a real host store (`ENOENT` or non-regular entry inside `fs`). Inspect the unmasked
    // host path via `localFsPort` to distinguish a genuinely absent store from a masked one.
    if (fs.sandboxed && !resolvedRegularInSandbox) {
      const sameKernelPosix = process.platform !== "win32" && !isWindowsWorkspace(cand);
      try {
        const hostLink = await readlinkDeterminate(localFsPort, cand, signal);
        if (hostLink !== null) {
          const hostBacking = await expandStoreSymlinkTarget(cand, hostLink, localFsPort, signal);
          if (hostBacking === null) {
            unresolvedMaskedStore ??= store;
          } else {
            if (await matchesProtectedBacking(outcome, hostBacking, localFsPort, signal)) {
              return { kind: "secret", store };
            }
            if (sameKernelPosix) {
              addConfiguredStageDir(
                parentDirectory(hostBacking.targetPath),
                normalizeSegment(
                  pathOpsFor(hostBacking.targetPath).basename(hostBacking.targetPath),
                ),
                store,
                localFsPort,
              );
              if (hostBacking.existingRealPath !== null) {
                const hostBst = await statDeterminateStrict(
                  localFsPort,
                  hostBacking.existingRealPath,
                  true,
                  signal,
                );
                if (hostBst !== null) {
                  if (
                    hostBst.isFile &&
                    typeof hostBst.dev === "number" &&
                    typeof hostBst.ino === "number" &&
                    (hostBst.dev !== 0 || hostBst.ino !== 0)
                  ) {
                    recordIdentity(store, hostBst);
                  } else {
                    unresolvedMaskedStore ??= store;
                  }
                }
              }
            } else if (hostBacking.existingRealPath !== null) {
              unresolvedMaskedStore ??= store;
            }
          }
        } else {
          if (sameKernelPosix) {
            addConfiguredStageDir(parentDirectory(cand), store, store, localFsPort);
          }
          const hostSt = await statDeterminateStrict(localFsPort, cand, true, signal);
          if (hostSt !== null) {
            if (
              sameKernelPosix &&
              hostSt.isFile &&
              typeof hostSt.dev === "number" &&
              typeof hostSt.ino === "number" &&
              (hostSt.dev !== 0 || hostSt.ino !== 0)
            ) {
              recordIdentity(store, hostSt);
            } else {
              unresolvedMaskedStore ??= store;
            }
          } else if (sawNonFileInSandbox) {
            unresolvedMaskedStore ??= store;
          }
        }
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) throw err;
        unresolvedMaskedStore ??= store;
      }
    }
  }

  let existingIdentity: FsFileIdentity | null = null;
  if (outcome.existingRealPath !== null) {
    const targetSt = await statDeterminateStrict(fs, outcome.existingRealPath, true, signal);
    if (targetSt === null) {
      // Entry vanished or changed right after `realpath`: re-run full expansion + store checks
      // from scratch so a changed target cannot bypass configured backing comparisons.
      return { kind: "retry" };
    }

    if (
      typeof targetSt.dev !== "number" ||
      typeof targetSt.ino !== "number" ||
      (targetSt.dev === 0 && targetSt.ino === 0)
    ) {
      throw eloopError(outcome.targetPath);
    }
    existingIdentity = { dev: targetSt.dev, ino: targetSt.ino };
    const configuredHit = storesByIdentity.find(
      (s) => s.dev === targetSt.dev && s.ino === targetSt.ino,
    );
    if (configuredHit !== undefined) {
      return { kind: "secret", store: configuredHit.store };
    }

    // Only a regular file with > 1 hard link (or a custom port that omits `nlink`) can share
    // an inode with another file entry on disk; directories (`isFile === false`) never scan.
    if (targetSt.isFile && (targetSt.nlink === undefined || targetSt.nlink > 1)) {
      if (unresolvedMaskedStore !== null) {
        return { kind: "secret", store: unresolvedMaskedStore };
      }

      for (const stageEntry of configuredStageDirs) {
        const stageHit = await findHardlinkedStageInDirectory(
          stageEntry.dir,
          stageEntry.baseLower,
          stageEntry.store,
          targetSt.dev,
          targetSt.ino,
          stageEntry.port,
          stageEntry.port === localFsPort,
          signal,
        );
        if (stageHit !== null) return { kind: "secret", store: stageHit };
      }

      const ancestorCandidates = new Set<string>();
      addAncestorStoreCandidates(anchoredWorkspaceDir, ancestorCandidates);
      addAncestorStoreCandidates(parentDirectory(outcome.targetPath), ancestorCandidates);
      addAncestorStoreCandidates(parentDirectory(outcome.existingRealPath), ancestorCandidates);
      for (const cand of ancestorCandidates) {
        if (configuredStores.has(cand)) continue;
        const store = cand.toLowerCase().endsWith(".project_config.toml")
          ? ".project_config.toml"
          : ".vault.toml";
        const st = await statDeterminateStrict(fs, cand, true, signal);
        if (st !== null && st.isFile) {
          recordIdentity(store, st);
          if (st.dev === targetSt.dev && st.ino === targetSt.ino) {
            return { kind: "secret", store };
          }
          continue;
        }
        if (fs.sandboxed) {
          const hostSt = await probeHostMaskedStoreIdentity(cand, signal);
          if (hostSt !== null) {
            recordIdentity(store, hostSt);
            if (hostSt.dev === targetSt.dev && hostSt.ino === targetSt.ino) {
              return { kind: "secret", store };
            }
          }
        }
      }

      const ancestorDirs = new Set<string>();
      addAncestorDirectories(anchoredWorkspaceDir, ancestorDirs);
      addAncestorDirectories(parentDirectory(outcome.targetPath), ancestorDirs);
      addAncestorDirectories(parentDirectory(outcome.existingRealPath), ancestorDirs);
      for (const ancDir of ancestorDirs) {
        const stageHit = await findHardlinkedStageInDirectory(
          ancDir,
          null,
          ".vault.toml",
          targetSt.dev,
          targetSt.ino,
          fs,
          true,
          signal,
        );
        if (stageHit !== null) return { kind: "secret", store: stageHit };
        if (fs.sandboxed && process.platform !== "win32" && !isWindowsWorkspace(ancDir)) {
          const hostStageHit = await findHardlinkedStageInDirectory(
            ancDir,
            null,
            ".vault.toml",
            targetSt.dev,
            targetSt.ino,
            localFsPort,
            true,
            signal,
          );
          if (hostStageHit !== null) return { kind: "secret", store: hostStageHit };
        }
      }

      const treeHit = await findHardlinkedStoreInWorkspaceTree(
        anchoredWorkspaceDir,
        targetSt.dev,
        targetSt.ino,
        fs,
        signal,
      );
      if (treeHit !== null) return { kind: "secret", store: treeHit };
    }
  }

  return {
    ...outcome,
    existingIdentity,
    forbiddenIdentities: storesByIdentity.map(({ dev, ino }) => ({ dev, ino })),
  };
}

async function canonicalizeExpandedPath(
  expanded: string,
  winMode: boolean,
  fs: FsPort,
  signal?: AbortSignal,
  allowLexicalStoreRefusal = true,
): Promise<CheckedPathOutcome> {
  const existingReal = await realpathDeterminate(fs, expanded, signal);
  if (existingReal !== null) {
    if (allowLexicalStoreRefusal) {
      const hit = lexicalSecretStoreHit(existingReal);
      if (hit !== null) return { kind: "secret", store: hit };
    }
    const parentReal = await realpathDeterminate(fs, parentDirectory(existingReal), signal);
    return {
      kind: "ok",
      targetPath: existingReal,
      diagnosticPath: expanded,
      existingRealPath: existingReal,
      existingIdentity: null,
      verifiedAncestorRealPath: parentReal,
      verifiedAncestorIdentity: null,
      missingParentSegments: [],
      forbiddenIdentities: [],
    };
  }

  const { ops, root } = parseRootAndRest(expanded, winMode);
  const leaf = ops.basename(expanded);
  const missingParentSegments: string[] = [];
  let ancestor = stepParent(ops, expanded, root);
  for (;;) {
    const real = await realpathDeterminate(fs, ancestor, signal);
    if (real !== null) {
      if (allowLexicalStoreRefusal) {
        const hit = lexicalSecretStoreHit(real);
        if (hit !== null) return { kind: "secret", store: hit };
      }
      const verifiedAncestorIdentity = await statDirectoryIdentity(fs, real, signal);
      const realOps = pathOpsFor(real);
      const tail = [...missingParentSegments, leaf];
      let targetPath = real;
      for (const seg of tail) targetPath = appendSegment(realOps, targetPath, seg);
      return {
        kind: "ok",
        targetPath,
        diagnosticPath: expanded,
        existingRealPath: null,
        existingIdentity: null,
        verifiedAncestorRealPath: real,
        verifiedAncestorIdentity,
        missingParentSegments,
        forbiddenIdentities: [],
      };
    }
    if (ancestor === root) {
      return {
        kind: "ok",
        targetPath: expanded,
        diagnosticPath: expanded,
        existingRealPath: null,
        existingIdentity: null,
        verifiedAncestorRealPath: null,
        verifiedAncestorIdentity: null,
        missingParentSegments: [],
        forbiddenIdentities: [],
      };
    }
    const parent = stepParent(ops, ancestor, root);
    if (parent === ancestor) {
      return {
        kind: "ok",
        targetPath: expanded,
        diagnosticPath: expanded,
        existingRealPath: null,
        existingIdentity: null,
        verifiedAncestorRealPath: null,
        verifiedAncestorIdentity: null,
        missingParentSegments: [],
        forbiddenIdentities: [],
      };
    }
    missingParentSegments.unshift(ops.basename(ancestor));
    ancestor = parent;
  }
}

function hasWin32PathQuirk(candidatePath: string, winMode: boolean): boolean {
  if (!winMode && candidatePath.includes("\\")) return true;
  return stripWin32SegmentQuirks(candidatePath, true) !== candidatePath;
}

/**
 * Drops `.` segments and, on Win32, respells `/` as `\` (outside `\\?\` paths, which take `/`
 * literally), so a path that holds no symlinks compares equal to its own realpath. A trailing
 * `.` is kept, and so is a trailing separator when only the slashes would change: both ask for
 * a directory, which only the full walk checks.
 */
function collapseSingleDotSegments(targetPath: string, winMode: boolean): string {
  const { ops, root, rest } = parseRootAndRest(targetPath, winMode);
  if (/(?:^|[\\/])\.$/.test(rest)) return targetPath;
  const segs = splitSegments(rest, ops);
  const win32Slashes =
    ops === path.win32 &&
    !root.startsWith("\\\\?\\") &&
    !/[\\/]$/.test(rest) &&
    `${root}${rest}`.includes("/");
  if (!segs.includes(".") && !win32Slashes) return targetPath;
  return joinFromRoot(
    ops,
    win32Slashes ? root.replace(/\//g, "\\") : root,
    segs.filter((s) => s !== "."),
  );
}

/**
 * Exact filesystem-order path expansion: preserves host/workspace path syntax, verifies an
 * existing directory before stepping `..`, and never substitutes sibling names.
 */
async function expandExactPath(
  startPath: string,
  winMode: boolean,
  fs: ToolFs,
  signal?: AbortSignal,
  quirkState?: { sawQuirk: boolean },
): Promise<{ outcome: CheckedPathOutcome; sawQuirk: boolean }> {
  let { ops, root, rest } = parseRootAndRest(startPath, winMode);
  const initialSegs = splitSegments(rest, ops);
  const hasParentSegments = initialSegs.some((s) => s === "..");

  if (!hasParentSegments) {
    const dotNormalized = collapseSingleDotSegments(startPath, winMode);
    const real = await realpathDeterminate(fs, startPath, signal);
    if (real !== null) {
      const hit = lexicalSecretStoreHit(real);
      if (hit !== null) return { outcome: { kind: "secret", store: hit }, sawQuirk: false };
      if (real === dotNormalized) {
        const parentReal = await realpathDeterminate(fs, parentDirectory(real), signal);
        return {
          outcome: {
            kind: "ok",
            targetPath: real,
            diagnosticPath: dotNormalized,
            existingRealPath: real,
            existingIdentity: null,
            verifiedAncestorRealPath: parentReal,
            verifiedAncestorIdentity: null,
            missingParentSegments: [],
            forbiddenIdentities: [],
          },
          sawQuirk: false,
        };
      }
    } else {
      // Missing path without `..`: walk up only the uncreated tail segments on `dotNormalized`. If
      // none is a dangling symlink and the deepest existing ancestor equals its own realpath, no
      // symlinks exist anywhere along `startPath` (`O(missing_tail)` instead of `O(depth)`).
      const missingTail: string[] = [];
      let probe = dotNormalized;
      while (probe !== root && probe.length > root.length) {
        const link = await readlinkDeterminate(fs, probe, signal);
        if (link !== null) break;
        missingTail.unshift(ops.basename(probe));
        const nextProbe = stepParent(ops, probe, root);
        if (nextProbe === probe) break;
        probe = nextProbe;
        const ancReal = await realpathDeterminate(fs, probe, signal);
        if (ancReal !== null) {
          const hit = lexicalSecretStoreHit(ancReal);
          if (hit !== null) return { outcome: { kind: "secret", store: hit }, sawQuirk: false };
          if (ancReal === probe && missingTail.length > 0) {
            missingTail.pop();
            const verifiedAncestorIdentity = await statDirectoryIdentity(fs, ancReal, signal);
            return {
              outcome: {
                kind: "ok",
                targetPath: dotNormalized,
                diagnosticPath: dotNormalized,
                existingRealPath: null,
                existingIdentity: null,
                verifiedAncestorRealPath: ancReal,
                verifiedAncestorIdentity,
                missingParentSegments: missingTail,
                forbiddenIdentities: [],
              },
              sawQuirk: false,
            };
          }
          break;
        }
      }
    }
  }

  let cur = root;
  const queue = splitSegments(rest, ops);
  let hops = 0;
  let sawQuirk = false;

  while (queue.length > 0) {
    const seg = queue.shift()!;
    if (seg === ".") continue;
    if (seg === "..") {
      if (cur !== root) {
        let st: FsStat;
        try {
          st = await fs.stat(cur, { noFollow: true, ...(signal ? { signal } : {}) });
        } catch (err) {
          throw attachDiagnosticTarget(err, cur);
        }
        if (!st.isDirectory) {
          throw attachDiagnosticTarget(enotdirError(cur), appendSegment(ops, cur, ".._"));
        }
      }
      cur = stepParent(ops, cur, root);
      continue;
    }
    const segHit = matchedSecretStore(normalizeSegment(seg));
    if (segHit !== null) return { outcome: { kind: "secret", store: segHit }, sawQuirk };

    const nextCur = appendSegment(ops, cur, seg);
    const link = await readlinkDeterminate(fs, nextCur, signal);
    if (link === null) {
      cur = nextCur;
      continue;
    }

    hops += 1;
    if (hops > MAX_SYMLINK_HOPS) throw eloopError(startPath);
    const linkHit = lexicalSecretStoreHit(link);
    if (linkHit !== null) return { outcome: { kind: "secret", store: linkHit }, sawQuirk };
    if (hasWin32PathQuirk(link, winMode)) {
      sawQuirk = true;
      if (quirkState) quirkState.sawQuirk = true;
    }

    const spliced = spliceSymlinkTarget(link, winMode, ops, root, cur, fs.sandboxed);
    ops = spliced.ops;
    root = spliced.root;
    cur = spliced.cur;
    queue.unshift(...spliced.segments);
  }

  const curHit = lexicalSecretStoreHit(cur);
  if (curHit !== null) return { outcome: { kind: "secret", store: curHit }, sawQuirk };
  return {
    outcome: await canonicalizeExpandedPath(cur, ops === path.win32, fs, signal),
    sawQuirk,
  };
}

/**
 * Refusal-only secondary pass for Windows/NTFS trailing-dot, space, and Alternate Data Stream
 * aliases (e.g. `notes.txt::$DATA`, `sub./notes.txt.`, `outer.txt -> notes.txt.`). Errors other
 * than `AbortError` are absorbed if the primary walk succeeds, and any non-secret path
 * discovered here is discarded so POSIX paths are never redirected to a sibling.
 */
async function findQuirkSecretStoreHit(
  startPath: string,
  winMode: boolean,
  fs: ToolFs,
  signal?: AbortSignal,
): Promise<string | null> {
  const candidates = new Set<string>();
  const stripped = stripWin32SegmentQuirks(startPath, winMode);
  if (stripped !== startPath) candidates.add(stripped);

  let { ops, root, rest } = parseRootAndRest(stripped, winMode);
  let cur = root;
  const queue = splitSegments(rest, path.win32);
  let hops = 0;

  try {
    for (const cand of candidates) {
      const real = await realpathDeterminate(fs, cand, signal);
      if (real !== null) {
        const hit = lexicalSecretStoreHit(real);
        if (hit !== null) return hit;
      }
    }

    while (queue.length > 0) {
      const seg = queue.shift()!;
      if (seg === ".") continue;
      if (seg === "..") {
        cur = stepParent(ops, cur, root);
        continue;
      }
      const cleanSeg = seg.split(":")[0]!.replace(/[. ]+$/u, "") || seg;
      const segHit = matchedSecretStore(normalizeSegment(cleanSeg));
      if (segHit !== null) return segHit;

      const rawNext = appendSegment(ops, cur, seg);
      const cleanNext = cleanSeg !== seg ? appendSegment(ops, cur, cleanSeg) : rawNext;
      const link =
        (await readlinkDeterminate(fs, rawNext, signal)) ??
        (cleanNext !== rawNext ? await readlinkDeterminate(fs, cleanNext, signal) : null);
      if (link === null) {
        cur = cleanNext;
        continue;
      }
      hops += 1;
      if (hops > MAX_SYMLINK_HOPS) break;
      const spliced = spliceSymlinkTarget(link, true, ops, root, cur, fs.sandboxed);
      ops = spliced.ops;
      root = spliced.root;
      cur = spliced.cur;
      queue.unshift(...spliced.segments);
    }

    const curHit = lexicalSecretStoreHit(cur);
    if (curHit !== null) return curHit;
    const finalReal = await realpathDeterminate(fs, cur, signal);
    return finalReal !== null ? lexicalSecretStoreHit(finalReal) : null;
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
    return null;
  }
}

function restoreWorkspaceSpelling(
  expandedDiagnostic: string,
  anchoredWs: string,
  realWorkspaceDir: string | null,
): string {
  if (realWorkspaceDir === null || realWorkspaceDir === anchoredWs) return expandedDiagnostic;
  const ops = pathOpsFor(realWorkspaceDir);
  if (expandedDiagnostic === realWorkspaceDir) return anchoredWs;
  const prefix = realWorkspaceDir.endsWith(ops.sep)
    ? realWorkspaceDir
    : `${realWorkspaceDir}${ops.sep}`;
  if (expandedDiagnostic.startsWith(prefix)) {
    const tail = expandedDiagnostic.slice(prefix.length);
    return appendSegment(pathOpsFor(anchoredWs), anchoredWs, tail);
  }
  return expandedDiagnostic;
}

/**
 * Expands and checks `(workspaceDir, filePath)` through `fs`: returns `{ kind: "secret" }`
 * when any lexical, symlink, configured backing/staging, hard-link, or quirk-normalized hop
 * touches a secret store, and otherwise returns the exact expanded `targetPath` plus verified
 * realpath/inode anchors for I/O binding.
 */
export async function resolveCheckedPath(
  workspaceDir: string,
  filePath: string,
  fs: ToolFs,
  signal?: AbortSignal,
  protectedPaths?: readonly string[],
): Promise<CheckedPathOutcome> {
  const lexical = lexicalSecretStoreHit(workspaceDir, filePath);
  if (lexical !== null) return { kind: "secret", store: lexical };

  const anchoredWs = anchorWorkspaceDir(workspaceDir);
  const winMode = isWindowsWorkspace(anchoredWs);
  const startPath = joinUncollapsedPath(anchoredWs, filePath);
  const startHit = lexicalSecretStoreHit(startPath);
  if (startHit !== null) return { kind: "secret", store: startHit };

  const startHasQuirk = hasWin32PathQuirk(startPath, winMode);
  if (startHasQuirk) {
    const quirkHit = await findQuirkSecretStoreHit(startPath, winMode, fs, signal);
    if (quirkHit !== null) return { kind: "secret", store: quirkHit };
  }

  let realWs: string | null | undefined;
  const getRealWs = async (): Promise<string | null> => {
    if (realWs === undefined) {
      try {
        realWs = await fs.realpath(anchoredWs, signal);
      } catch (err) {
        if (signal?.aborted || isAbortError(err)) throw err;
        realWs = null;
      }
    }
    return realWs;
  };

  const quirkState = { sawQuirk: false };
  try {
    for (let pass = 0; pass < 2; pass += 1) {
      const { outcome: expanded, sawQuirk } = await expandExactPath(
        startPath,
        winMode,
        fs,
        signal,
        quirkState,
      );
      if (expanded.kind === "secret") return expanded;
      if (!startHasQuirk && sawQuirk) {
        const quirkHit = await findQuirkSecretStoreHit(startPath, winMode, fs, signal);
        if (quirkHit !== null) return { kind: "secret", store: quirkHit };
      }
      const verified = await verifyAgainstProtectedStores(
        expanded,
        anchoredWs,
        protectedPaths,
        fs,
        signal,
      );
      if (verified.kind === "retry") {
        if (pass === 0) continue;
        throw eloopError(startPath);
      }
      if (verified.kind === "secret") return verified;
      return {
        ...verified,
        diagnosticPath: restoreWorkspaceSpelling(
          verified.diagnosticPath,
          anchoredWs,
          await getRealWs(),
        ),
      };
    }
    throw eloopError(startPath);
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
    const code = errorCode(err);
    if (!startHasQuirk && quirkState.sawQuirk && (code === "ENOENT" || code === "ENOTDIR")) {
      const quirkHit = await findQuirkSecretStoreHit(startPath, winMode, fs, signal);
      if (quirkHit !== null) return { kind: "secret", store: quirkHit };
    }
    const diag = errorDiagnosticTarget(err);
    if (diag !== undefined) {
      const restored = restoreWorkspaceSpelling(diag, anchoredWs, await getRealWs());
      if (restored !== diag && err !== null && typeof err === "object") {
        Object.defineProperty(err, DIAGNOSTIC_TARGET, {
          value: restored,
          enumerable: false,
          configurable: true,
        });
      }
    }
    throw err;
  }
}

/** Expected canonical parent realpath implied by `outcome`, or `null` when unanchored. */
export function expectedOutcomeParentRealPath(
  outcome: Extract<CheckedPathOutcome, { kind: "ok" }>,
): string | null {
  if (outcome.verifiedAncestorRealPath === null) return null;
  const ops = pathOpsFor(outcome.verifiedAncestorRealPath);
  let expectedParent = outcome.verifiedAncestorRealPath;
  for (const seg of outcome.missingParentSegments) {
    expectedParent = appendSegment(ops, expectedParent, seg);
  }
  return expectedParent;
}

/**
 * Ensures `verifiedAncestorIdentity` `(dev, ino)` is populated on `outcome` so a writer's first
 * authorized parent directory inode survives across revalidation, lock retries, and promotion.
 */
export async function ensureVerifiedAncestorIdentity(
  outcome: Extract<CheckedPathOutcome, { kind: "ok" }>,
  fs: FsPort,
  signal?: AbortSignal,
): Promise<Extract<CheckedPathOutcome, { kind: "ok" }>> {
  if (outcome.verifiedAncestorIdentity !== null || outcome.verifiedAncestorRealPath === null) {
    return outcome;
  }
  const verifiedAncestorIdentity = await statDirectoryIdentity(
    fs,
    outcome.verifiedAncestorRealPath,
    signal,
  );
  return { ...outcome, verifiedAncestorIdentity };
}

/**
 * Carries `anchor`'s `(verifiedAncestorRealPath, verifiedAncestorIdentity, missingParentSegments)`
 * tuple together across revalidation and lock retries so the ancestor pathname, its `(dev, ino)`,
 * and the relative segments beneath it never diverge when intermediate directories appear.
 */
export function withPinnedParentAnchor(
  outcome: Extract<CheckedPathOutcome, { kind: "ok" }>,
  anchor: Extract<CheckedPathOutcome, { kind: "ok" }> | null,
): Extract<CheckedPathOutcome, { kind: "ok" }> {
  if (anchor === null || anchor.verifiedAncestorRealPath === null) {
    return outcome;
  }
  return {
    ...outcome,
    verifiedAncestorRealPath: anchor.verifiedAncestorRealPath,
    verifiedAncestorIdentity: anchor.verifiedAncestorIdentity,
    missingParentSegments: [...anchor.missingParentSegments],
  };
}

/**
 * Verifies that a newly appeared or re-resolved outcome still sits inside the exact parent
 * directory authorized by `anchor`, checking BOTH canonical pathname AND live directory `(dev, ino)`
 * so a replacement directory under the same pathname cannot adopt the file.
 */
export async function matchesAuthorizedParent(
  rechecked: Extract<CheckedPathOutcome, { kind: "ok" }>,
  anchor: Extract<CheckedPathOutcome, { kind: "ok" }>,
  fs: FsPort,
  signal?: AbortSignal,
): Promise<boolean> {
  const expectedParent = expectedOutcomeParentRealPath(anchor);
  const actualParent =
    rechecked.existingRealPath !== null
      ? parentDirectory(rechecked.existingRealPath)
      : expectedOutcomeParentRealPath(rechecked);
  if (expectedParent === null || actualParent === null || actualParent !== expectedParent) {
    return false;
  }
  if (anchor.verifiedAncestorRealPath === null) return false;
  const liveAncReal = await realpathDeterminate(fs, anchor.verifiedAncestorRealPath, signal);
  if (liveAncReal !== anchor.verifiedAncestorRealPath) return false;
  if (anchor.verifiedAncestorIdentity !== null) {
    const liveAncId = await statDirectoryIdentity(fs, anchor.verifiedAncestorRealPath, signal);
    if (
      liveAncId === null ||
      liveAncId.dev !== anchor.verifiedAncestorIdentity.dev ||
      liveAncId.ino !== anchor.verifiedAncestorIdentity.ino
    ) {
      return false;
    }
  }
  return true;
}

function canonicalizeWslUncRoot(targetPath: string): string {
  const m =
    /^(?:\\\\\?[\\/]UNC[\\/]|\\\\|\/\/)(?:wsl\.localhost|wsl\$)[\\/]([^\\/]+)(?:[\\/](.*))?$/i.exec(
      targetPath,
    );
  if (!m) return targetPath;
  const distro = m[1]!.toLowerCase();
  const tail = (m[2] ?? "")
    .split(/[\\/]+/)
    .filter(Boolean)
    .join("\\");
  return tail.length > 0 ? `\\\\wsl.localhost\\${distro}\\${tail}` : `\\\\wsl.localhost\\${distro}`;
}

/**
 * Verifies that `outcome` resolves strictly inside `writableRoot` once both paths are expanded
 * through `fs` using identical filesystem-order symlink and `..` semantics. Rejects cross-namespace
 * comparisons, never folds guest path case on WSL UNC paths, and on Win32 drive paths accepts a
 * case difference only when `noFollow` `stat` proves a shared directory `(dev, ino)` on disk.
 */
export async function isCheckedPathInsideRoot(
  outcome: Extract<CheckedPathOutcome, { kind: "ok" }>,
  writableRoot: string,
  fs: ToolFs,
  signal?: AbortSignal,
): Promise<boolean> {
  const anchoredRoot = anchorWorkspaceDir(writableRoot);
  const { outcome: rootOutcome } = await expandExactPath(
    anchoredRoot,
    isWindowsWorkspace(anchoredRoot),
    fs,
    signal,
  );
  if (rootOutcome.kind !== "ok") return false;
  const rawRootTarget = rootOutcome.targetPath;
  const rawCandTarget = outcome.targetPath;
  const rootIsWsl = isWslUncPath(rawRootTarget);
  const candIsWsl = isWslUncPath(rawCandTarget);
  if (rootIsWsl !== candIsWsl) return false;

  const rootTarget = rootIsWsl ? canonicalizeWslUncRoot(rawRootTarget) : rawRootTarget;
  const candTarget = candIsWsl ? canonicalizeWslUncRoot(rawCandTarget) : rawCandTarget;
  const ops = pathOpsFor(rootTarget);
  if (ops !== pathOpsFor(candTarget)) return false;

  const resRoot = ops.resolve(rootTarget);
  const resCand = ops.resolve(candTarget);
  const rootPrefix = resRoot.endsWith(ops.sep) ? resRoot : `${resRoot}${ops.sep}`;
  if (resCand !== resRoot && resCand.startsWith(rootPrefix)) {
    return true;
  }

  if (ops !== path.win32 || rootIsWsl || candIsWsl) {
    return false;
  }

  const rootParsedObj = ops.parse(resRoot);
  const candParsedObj = ops.parse(resCand);
  if (rootParsedObj.root.toLowerCase() !== candParsedObj.root.toLowerCase()) {
    return false;
  }
  const rootSegs = splitSegments(resRoot.slice(rootParsedObj.root.length), ops);
  const candSegs = splitSegments(resCand.slice(candParsedObj.root.length), ops);
  if (candSegs.length <= rootSegs.length) {
    return false;
  }
  for (let i = 0; i < rootSegs.length; i += 1) {
    const a = rootSegs[i]!;
    const b = candSegs[i]!;
    if (a !== b && a.toLowerCase() !== b.toLowerCase()) return false;
  }

  // Case-variant prefix on a Win32 drive path: extract the prefix by path segments (immune to
  // Unicode lowercasing length changes such as `İ`) and require a real directory `(dev, ino)` match.
  const candRootPrefix = joinFromRoot(ops, candParsedObj.root, candSegs.slice(0, rootSegs.length));
  const rootParsed = rootParsedObj.root;
  const candParsed = candParsedObj.root;
  let curRoot = resRoot;
  let curCand = candRootPrefix;
  for (;;) {
    const [rootSt, candSt] = await Promise.all([
      statDeterminateStrict(fs, curRoot, true, signal),
      statDeterminateStrict(fs, curCand, true, signal),
    ]);
    if (rootSt !== null || candSt !== null) {
      return Boolean(
        rootSt?.isDirectory &&
        candSt?.isDirectory &&
        typeof rootSt.dev === "number" &&
        typeof rootSt.ino === "number" &&
        (rootSt.dev !== 0 || rootSt.ino !== 0) &&
        rootSt.dev === candSt.dev &&
        rootSt.ino === candSt.ino,
      );
    }
    if (curRoot.length <= rootParsed.length || curCand.length <= candParsed.length) return false;
    if (ops.basename(curRoot) !== ops.basename(curCand)) return false;
    const nextRoot = ops.dirname(curRoot);
    const nextCand = ops.dirname(curCand);
    if (nextRoot === curRoot || nextCand === curCand) return false;
    curRoot = nextRoot;
    curCand = nextCand;
  }
}

/**
 * Verifies an existing parent directory for `edit_file` / `write_file`, rejecting case-distinct
 * directories unless `noFollow` stat proves they share the exact same non-zero `(dev, ino)` inode,
 * and preserving the pinned ancestor tuple when missing subdirectories appeared concurrently.
 */
export async function verifyWriteParentRealPath(
  outcome: Extract<CheckedPathOutcome, { kind: "ok" }>,
  fs: FsPort,
  signal?: AbortSignal,
): Promise<{
  expectedParentRealPath: string;
  verifiedAncestorRealPath: string;
  verifiedAncestorIdentity: FsFileIdentity | null;
  missingParentSegments: string[];
}> {
  const expectedParent = expectedOutcomeParentRealPath(outcome);
  if (expectedParent === null || outcome.verifiedAncestorRealPath === null) {
    throw eloopError(outcome.targetPath);
  }
  const parentDir = parentDirectory(outcome.targetPath);
  const realParent = await fs.realpath(parentDir, signal);
  const hit = lexicalSecretStoreHit(realParent);
  if (hit !== null) {
    throw eloopError(outcome.targetPath);
  }
  const realSt = await fs.stat(realParent, { noFollow: true, ...(signal ? { signal } : {}) });
  if (!realSt.isDirectory) throw eloopError(outcome.targetPath);
  if (realParent !== expectedParent) {
    const expSt = await fs.stat(expectedParent, { noFollow: true, ...(signal ? { signal } : {}) });
    const sameInode =
      expSt.isDirectory &&
      typeof realSt.dev === "number" &&
      typeof realSt.ino === "number" &&
      (realSt.dev !== 0 || realSt.ino !== 0) &&
      realSt.dev === expSt.dev &&
      realSt.ino === expSt.ino;
    if (!sameInode) throw eloopError(outcome.targetPath);
  }
  const liveParentIdentity =
    typeof realSt.dev === "number" &&
    typeof realSt.ino === "number" &&
    (realSt.dev !== 0 || realSt.ino !== 0)
      ? { dev: realSt.dev, ino: realSt.ino }
      : null;

  if (outcome.missingParentSegments.length > 0) {
    const ancReal = await realpathDeterminate(fs, outcome.verifiedAncestorRealPath, signal);
    if (ancReal !== outcome.verifiedAncestorRealPath) {
      throw eloopError(outcome.targetPath);
    }
    const liveAncIdentity = await statDirectoryIdentity(
      fs,
      outcome.verifiedAncestorRealPath,
      signal,
    );
    if (
      outcome.verifiedAncestorIdentity !== null &&
      (liveAncIdentity === null ||
        liveAncIdentity.dev !== outcome.verifiedAncestorIdentity.dev ||
        liveAncIdentity.ino !== outcome.verifiedAncestorIdentity.ino)
    ) {
      throw eloopError(outcome.targetPath);
    }
    return {
      expectedParentRealPath: realParent,
      verifiedAncestorRealPath: outcome.verifiedAncestorRealPath,
      verifiedAncestorIdentity: outcome.verifiedAncestorIdentity ?? liveAncIdentity,
      missingParentSegments: outcome.missingParentSegments,
    };
  }

  if (
    outcome.verifiedAncestorIdentity !== null &&
    (liveParentIdentity === null ||
      liveParentIdentity.dev !== outcome.verifiedAncestorIdentity.dev ||
      liveParentIdentity.ino !== outcome.verifiedAncestorIdentity.ino)
  ) {
    throw eloopError(outcome.targetPath);
  }
  return {
    expectedParentRealPath: realParent,
    verifiedAncestorRealPath: realParent,
    verifiedAncestorIdentity: outcome.verifiedAncestorIdentity ?? liveParentIdentity,
    missingParentSegments: [],
  };
}

/**
 * Best-effort destination path for initial per-file mutex bucketing before entering the lock
 * (so a dangling symlink and its future target take the same initial lock). Once inside the
 * lock, callers always re-verify that the live `resolveCheckedPath` target maps to the held key.
 */
export async function resolveInitialLockTarget(
  workspaceDir: string,
  filePath: string,
  fs: ToolFs,
  signal?: AbortSignal,
): Promise<string> {
  const anchoredWs = anchorWorkspaceDir(workspaceDir);
  try {
    const { outcome: checked } = await expandExactPath(
      joinUncollapsedPath(anchoredWs, filePath),
      isWindowsWorkspace(anchoredWs),
      fs,
      signal,
    );
    if (checked.kind === "ok") return checked.targetPath;
  } catch (err) {
    if (signal?.aborted || isAbortError(err)) throw err;
  }
  return resolveDiagnosticPath(anchoredWs, filePath);
}

/** Model-facing refusal message when a compaction tool round resolves a write outside its scratchpad. */
export const COMPACTION_SCRATCHPAD_REFUSAL =
  "only read_file, and write_file/edit_file inside this Session's scratchpad, are available while compacting";

/** Model-facing refusal message for a secret-store hit; never includes file contents. */
export function secretStoreRefusal(
  action: SecretStoreAction,
  filePath: string,
  store: string,
): string {
  if (action === "read") {
    return `Refusing to read "${filePath}": ${store} holds the user's secrets and must never enter the conversation.`;
  }
  return `Refusing to ${action} "${filePath}": ${store} holds the user's secrets and configuration; ask the user to update it outside the chat (e.g. via \`penguin config\`).`;
}
