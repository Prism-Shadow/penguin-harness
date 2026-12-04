/**
 * What a compaction's tool rounds may run (see ContextEngineDeps.compactionToolGate). A round
 * writes hand-off files for the next context, so `read_file` reads what the sandbox allows and
 * `write_file` / `edit_file` write only under this Session's scratchpad (it lives as long as the
 * Session and a fork copies it); nothing may change the Workspace. The check requires an absolute
 * path inside the scratchpad both lexically and after filesystem-order symlink + `..` expansion
 * (matching the writer's own resolution).
 */
import { lstatSync, readlinkSync, realpathSync } from "node:fs";
import path from "node:path";
import type { AmspRecord, ToolCallPayload } from "@prismshadow/amsp/records";
import type { CompactionToolGate, CompactionToolVerdict } from "../engine/context-engine.js";
import { EDIT_FILE_NAME } from "../environment/tools/edit-file.js";
import { READ_FILE_NAME } from "../environment/tools/read-file.js";
import { COMPACTION_SCRATCHPAD_REFUSAL, isWslUncPath } from "../environment/tools/secret-store.js";
import { WRITE_FILE_NAME } from "../environment/tools/write-file.js";

/** The reason every refused call reads in its `[tool error]` output. */
export const COMPACTION_TOOL_REFUSAL = COMPACTION_SCRATCHPAD_REFUSAL;

const REFUSED: CompactionToolVerdict = { allow: false, reason: COMPACTION_TOOL_REFUSAL };
const ALLOWED: CompactionToolVerdict = { allow: true };
const MAX_SYMLINK_HOPS = 40;

const gateScratchpadDirs = new WeakMap<CompactionToolGate, string>();

/** Scratchpad directory associated with a `compactionToolGate(...)` instance, if known. */
export function compactionGateScratchpad(gate: CompactionToolGate | undefined): string | undefined {
  return gate ? gateScratchpadDirs.get(gate) : undefined;
}

/** The call's `file_path` argument, or undefined when the arguments carry none. */
function filePathOf(toolCall: AmspRecord<ToolCallPayload>): string | undefined {
  try {
    const args: unknown = JSON.parse(toolCall.payload.arguments || "{}");
    if (args === null || typeof args !== "object") return undefined;
    const value = (args as Record<string, unknown>)["file_path"];
    return typeof value === "string" && value !== "" ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether `target` is strictly under `dir`, for the platform's path rules: POSIX and WSL UNC
 * paths compare case-sensitively; Win32 drive paths compare case-insensitively when synthetic
 * and require matching directory inodes when case differs on the live host.
 */
function isInside(
  dir: string,
  target: string,
  platform: NodeJS.Platform,
  verifyLiveCaseInode: boolean,
): boolean {
  const p = platform === "win32" ? path.win32 : path.posix;
  const resolvedDir = p.resolve(dir);
  const resolvedTarget = p.resolve(target);
  const dirPrefix = resolvedDir.endsWith(p.sep) ? resolvedDir : `${resolvedDir}${p.sep}`;
  if (resolvedTarget !== resolvedDir && resolvedTarget.startsWith(dirPrefix)) {
    return true;
  }

  if (platform !== "win32" || isWslUncPath(dir) || isWslUncPath(target)) {
    return false;
  }

  const parsedDir = p.parse(resolvedDir);
  const parsedTarget = p.parse(resolvedTarget);
  if (parsedDir.root.toLowerCase() !== parsedTarget.root.toLowerCase()) {
    return false;
  }
  const dirSegs = splitSegs(resolvedDir.slice(parsedDir.root.length), p);
  const targetSegs = splitSegs(resolvedTarget.slice(parsedTarget.root.length), p);
  if (targetSegs.length <= dirSegs.length) {
    return false;
  }
  for (let i = 0; i < dirSegs.length; i += 1) {
    const a = dirSegs[i]!;
    const b = targetSegs[i]!;
    if (a !== b && a.toLowerCase() !== b.toLowerCase()) return false;
  }

  if (!verifyLiveCaseInode) return true;
  let targetPrefix = parsedTarget.root;
  for (let i = 0; i < dirSegs.length; i += 1) {
    targetPrefix = appendSeg(p, targetPrefix, targetSegs[i]!);
  }
  const rootA = parsedDir.root;
  const rootB = parsedTarget.root;
  let curA = resolvedDir;
  let curB = targetPrefix;
  for (;;) {
    let dirSt = null;
    let candSt = null;
    try {
      dirSt = lstatSync(curA);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code !== "ENOENT") return false;
    }
    try {
      candSt = lstatSync(curB);
    } catch (err) {
      if ((err as { code?: unknown } | null)?.code !== "ENOENT") return false;
    }
    if (dirSt !== null || candSt !== null) {
      return Boolean(
        dirSt !== null &&
        candSt !== null &&
        dirSt.isDirectory() &&
        candSt.isDirectory() &&
        (dirSt.dev !== 0 || dirSt.ino !== 0) &&
        dirSt.dev === candSt.dev &&
        dirSt.ino === candSt.ino,
      );
    }
    if (curA.length <= rootA.length || curB.length <= rootB.length) return false;
    if (p.basename(curA) !== p.basename(curB)) return false;
    const nextA = p.dirname(curA);
    const nextB = p.dirname(curB);
    if (nextA === curA || nextB === curB) return false;
    curA = nextA;
    curB = nextB;
  }
}

function appendSeg(ops: typeof path.posix | typeof path.win32, base: string, seg: string): string {
  if (base.length === 0) return seg;
  if (ops === path.win32) {
    if (base.endsWith("\\") || base.endsWith("/") || /^[A-Za-z]:$/.test(base)) {
      return `${base}${seg}`;
    }
    return `${base}\\${seg}`;
  }
  return base.endsWith("/") ? `${base}${seg}` : `${base}/${seg}`;
}

function splitSegs(rest: string, ops: typeof path.posix | typeof path.win32): string[] {
  return (ops === path.win32 ? rest.split(/[\\/]+/) : rest.split(/\/+/)).filter(Boolean);
}

/**
 * Whether a probe error means nothing exists at `probed`. Beyond `ENOENT` / `ENOTDIR`, a UNC
 * path whose server or share cannot be reached (`ERROR_BAD_NETPATH` / `ERROR_BAD_NET_NAME`,
 * which libuv reports as `UNKNOWN`, or `ENETUNREACH`) holds no link to expand either, and any
 * write through it fails the same way.
 */
function isAbsentCode(code: unknown, probed: string, platform: NodeJS.Platform): boolean {
  if (code === "ENOENT" || code === "ENOTDIR") return true;
  return (
    platform === "win32" &&
    /^[\\/]{2}[^\\/?.]/.test(probed) &&
    (code === "UNKNOWN" || code === "ENETUNREACH" || code === "EHOSTUNREACH")
  );
}

/**
 * Expands existing symlinks along `targetPath` in filesystem order before resolving `..`,
 * canonicalizing the deepest existing ancestor via `realpathSync` so the gate authorizes the
 * exact same destination `write_file` / `edit_file` resolve.
 */
function expandPhysicalTargetSync(targetPath: string, platform: NodeJS.Platform): string | null {
  const ops = platform === "win32" ? path.win32 : path.posix;
  let { root } = ops.parse(targetPath);
  let cur = root;
  const queue = splitSegs(targetPath.slice(root.length), ops);
  let hops = 0;

  while (queue.length > 0) {
    const seg = queue.shift()!;
    if (seg === ".") continue;
    if (seg === "..") {
      if (cur !== root) {
        try {
          const st = lstatSync(cur);
          if (!st.isDirectory()) return null;
        } catch (err) {
          const code = (err as { code?: unknown } | null)?.code;
          if (code === "ENOTDIR" || !isAbsentCode(code, cur, platform)) return null;
        }
      }
      const parent = cur === root ? root : ops.dirname(cur);
      cur = parent.length < root.length ? root : parent;
      continue;
    }

    const nextCur = appendSeg(ops, cur, seg);
    let link: string | null = null;
    try {
      link = readlinkSync(nextCur);
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (code === "EINVAL" || code === "EISDIR" || isAbsentCode(code, nextCur, platform)) {
        link = null;
      } else {
        return null;
      }
    }
    if (link === null) {
      cur = nextCur;
      continue;
    }
    hops += 1;
    if (hops > MAX_SYMLINK_HOPS) return null;
    if (ops.isAbsolute(link)) {
      const parsed = ops.parse(link);
      root = parsed.root;
      cur = root;
      queue.unshift(...splitSegs(link.slice(root.length), ops));
    } else if (ops === path.win32 && (link.startsWith("\\") || link.startsWith("/"))) {
      const driveRoot = /^[A-Za-z]:[\\/]/.exec(root)?.[0] ?? root;
      cur = driveRoot;
      queue.unshift(...splitSegs(link.slice(1), ops));
    } else {
      const rel = ops === path.win32 ? link.replace(/^[A-Za-z]:/, "") : link;
      queue.unshift(...splitSegs(rel, ops));
    }
  }

  try {
    return realpathSync(cur);
  } catch (err) {
    const code = (err as { code?: unknown } | null)?.code;
    if (!isAbsentCode(code, cur, platform)) return null;
  }

  const below: string[] = [];
  let ancestor = cur;
  for (;;) {
    if (ancestor === root || ancestor.length <= root.length) return cur;
    below.unshift(ops.basename(ancestor));
    const parent = ops.dirname(ancestor);
    if (parent === ancestor) return cur;
    ancestor = parent;
    try {
      const realAnc = realpathSync(ancestor);
      let joined = realAnc;
      for (const seg of below) joined = appendSeg(ops, joined, seg);
      return joined;
    } catch (err) {
      const code = (err as { code?: unknown } | null)?.code;
      if (!isAbsentCode(code, ancestor, platform)) return null;
    }
  }
}

/** The gate for one Session's scratchpad. */
export function compactionToolGate(
  scratchpadDir: string,
  platform: NodeJS.Platform = process.platform,
): CompactionToolGate {
  const absolute = platform === "win32" ? path.win32.isAbsolute : path.posix.isAbsolute;
  const liveHost = platform === process.platform;
  const gate: CompactionToolGate = (toolCall) => {
    const name = toolCall.payload.name;
    if (name === READ_FILE_NAME) return ALLOWED;
    if (name !== WRITE_FILE_NAME && name !== EDIT_FILE_NAME) return REFUSED;
    const filePath = filePathOf(toolCall);
    if (filePath === undefined || !absolute(filePath)) return REFUSED;
    if (!isInside(scratchpadDir, filePath, platform, liveHost)) return REFUSED;
    if (liveHost) {
      const resolvedPad = expandPhysicalTargetSync(scratchpadDir, platform);
      const resolvedTarget = expandPhysicalTargetSync(filePath, platform);
      if (
        resolvedPad === null ||
        resolvedTarget === null ||
        !isInside(resolvedPad, resolvedTarget, platform, true)
      ) {
        return REFUSED;
      }
    }
    return ALLOWED;
  };
  gateScratchpadDirs.set(gate, scratchpadDir);
  return gate;
}
