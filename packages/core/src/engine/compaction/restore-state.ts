/**
 * Confined zero-LLM working-state restoration (`restore_state`).
 *
 * Restores conversational user prompts, active workspace file slices, Session scratchpad state,
 * and running background task handles while enforcing `deny-all`, confined `ToolFs` access,
 * `O_NOFOLLOW` + `(dev, ino)` symlink/hardlink containment, `maskPaths`, and secret-store bans.
 */
import { constants as fsConstants } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import {
  dualFormPatterns,
  MARKER_TAGS,
  matchDualForm,
  parseBackgroundTaskDoneMessage,
  parseHandoffMessage,
  parseInPlaceModelSwitch,
  parseModelSwitchMessage,
  parseUserSteeringText,
  startsWithMarker,
  unwrapSyntheticBlock,
} from "@prismshadow/amsp/markers";
import type { AmspRecord, ToolCallPayload, ToolCallOutputPayload } from "@prismshadow/amsp/records";
import { localFsPort } from "../../environment/tools/fs-port.js";
import type { ToolFs } from "../../environment/tools/fs-port.js";
import type { EnvironmentInterface } from "../../interfaces/environment.js";
import { modelVisiblePath } from "../../internal/model-visible-path.js";
import { approximateTokens } from "../../llm/context-limits.js";
import {
  DEFAULT_RESTORE_RECENT_FILES_MAX_FILES,
  DEFAULT_RESTORE_RECENT_FILES_MAX_TOKENS_PER_FILE,
  DEFAULT_RESTORE_RECENT_FILES_MAX_TOTAL_TOKENS,
  DEFAULT_RESTORE_SCRATCHPAD_MAX_FILES,
  DEFAULT_RESTORE_SCRATCHPAD_MAX_PLAN_TOKENS,
} from "../../state/compaction-config.js";
import type { ResolvedRestoreState } from "../../state/compaction-config.js";
import { parseUntruncatedReadFileWindow } from "./mask-observations.js";
import type { CanonicalTurn, RestorationPolicy } from "./types.js";

const SECRET_BASENAMES = new Set([".vault.toml", ".project_config.toml", "agent_state"]);
const IMAGE_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".ico",
  ".tiff",
  ".avif",
]);
const CASE_INSENSITIVE_FS = process.platform === "darwin" || process.platform === "win32";

function normalizeForCompare(p: string): string {
  const resolved = path.resolve(p);
  return CASE_INSENSITIVE_FS ? resolved.toLowerCase() : resolved;
}

function isInsideOrEqualPath(target: string, root: string): boolean {
  const normTarget = normalizeForCompare(target);
  const normRoot = normalizeForCompare(root);
  if (normTarget === normRoot) return true;
  const withSep = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
  return normTarget.startsWith(withSep);
}

function isStrictlyInsideRoot(target: string, root: string): boolean {
  const normTarget = normalizeForCompare(target);
  const normRoot = normalizeForCompare(root);
  if (normTarget === normRoot) return false;
  const withSep = normRoot.endsWith(path.sep) ? normRoot : `${normRoot}${path.sep}`;
  return normTarget.startsWith(withSep);
}

function hasSecretBasename(filePath: string): boolean {
  for (const seg of filePath.split(/[\\/]+/)) {
    const low = seg.toLowerCase();
    if (SECRET_BASENAMES.has(low) || low.startsWith(".env")) return true;
  }
  return false;
}

function looksLikeImageMagic(buf: Buffer): boolean {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return true; // PNG
  }
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return true; // JPEG
  }
  if (buf.length >= 6 && buf.subarray(0, 4).toString("ascii") === "GIF8") {
    return true; // GIF
  }
  if (
    buf.length >= 12 &&
    buf.subarray(0, 4).toString("ascii") === "RIFF" &&
    buf.subarray(8, 12).toString("ascii") === "WEBP"
  ) {
    return true; // WEBP
  }
  return false;
}

interface FileIdentity {
  canonicalPath: string;
  dev: number;
  ino: number;
}

async function collectProtectedIdentities(
  protectedPaths: readonly string[],
): Promise<{ canonicalPaths: Set<string>; devInos: Set<string> }> {
  const canonicalPaths = new Set<string>();
  const devInos = new Set<string>();

  const addFileOrDir = async (target: string): Promise<void> => {
    canonicalPaths.add(normalizeForCompare(target));
    try {
      const real = await fs.realpath(target);
      canonicalPaths.add(normalizeForCompare(real));
      const st = await fs.stat(real);
      if (st.isFile()) {
        devInos.add(`${st.dev}:${st.ino}`);
      } else if (st.isDirectory()) {
        // Walk all subdirectories inside protected directories (such as `agent_state/`) with
        // cycle detection on `(dev, ino)` so hardlink aliases at any depth are refused too.
        const visitedDirs = new Set<string>([`${st.dev}:${st.ino}`]);
        const walk = async (dir: string): Promise<void> => {
          const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
          for (const entry of entries) {
            const child = path.join(dir, entry.name);
            try {
              const cst = await fs.lstat(child);
              if (cst.isSymbolicLink()) continue;
              if (cst.isFile()) {
                devInos.add(`${cst.dev}:${cst.ino}`);
              } else if (cst.isDirectory()) {
                const dirKey = `${cst.dev}:${cst.ino}`;
                if (visitedDirs.has(dirKey)) continue;
                visitedDirs.add(dirKey);
                await walk(child);
              }
            } catch {
              // Unreadable entry: skip.
            }
          }
        };
        await walk(real);
      }
    } catch {
      // Missing protected file (e.g. an Agent with no `.vault.toml` yet): lexical exclusion still applies.
    }
  };

  await Promise.all(protectedPaths.map((p) => addFileOrDir(p)));
  return { canonicalPaths, devInos };
}

async function resolveCanonicalMaskRoots(
  maskPaths: readonly string[],
  workspaceDir: string,
): Promise<string[]> {
  const roots: string[] = [];
  for (const raw of maskPaths) {
    if (!raw || raw.trim() === "") continue;
    const lexical = path.resolve(workspaceDir, raw);
    roots.push(lexical);
    try {
      const real = await fs.realpath(lexical);
      if (real !== lexical) roots.push(real);
    } catch {
      // Masked path does not exist yet: lexical match still protects it.
    }
  }
  return roots;
}

/**
 * Safely reads up to `maxBytes` of a regular UTF-8 text file strictly inside `rootDir` through
 * `fsPort`, enforcing `O_NOFOLLOW`, `(dev, ino)` identity verification, `maskPaths`, and secret
 * exclusions. Returns `null` on any containment, permission, binary, or encoding failure.
 */
async function readConfinedUtf8Slice(opts: {
  fsPort: ToolFs;
  rootDir: string;
  targetPath: string;
  maxBytes: number;
  maskRoots: readonly string[];
  protectedPaths: readonly string[];
  protectedSet: { canonicalPaths: Set<string>; devInos: Set<string> };
  rejectSymlinkRoot?: boolean;
}): Promise<{
  canonicalPath: string;
  text: string;
  totalBytes: number;
  truncated: boolean;
} | null> {
  const {
    fsPort,
    rootDir,
    targetPath,
    maxBytes,
    maskRoots,
    protectedPaths,
    protectedSet,
    rejectSymlinkRoot,
  } = opts;
  try {
    const lexicalRoot = path.resolve(rootDir);
    const lexicalTarget = path.resolve(lexicalRoot, targetPath);

    if (hasSecretBasename(targetPath) || hasSecretBasename(lexicalTarget)) return null;
    if (!isStrictlyInsideRoot(lexicalTarget, lexicalRoot)) return null;
    for (const mask of maskRoots) {
      if (isInsideOrEqualPath(lexicalTarget, mask)) return null;
    }

    // When `fsPort` runs in the confined sandbox worker, require descriptor-bound `readConfinedSlice`
    // so restoration never falls through to pathname-based `readRange`.
    if (fsPort.sandboxed) {
      if (typeof fsPort.readConfinedSlice !== "function") return null;
      const workerSlice = await fsPort.readConfinedSlice({
        rootDir: lexicalRoot,
        targetPath,
        maxBytes,
        maskRoots,
        protectedPaths,
        rejectSymlinkRoot: rejectSymlinkRoot === true,
      });
      if (!workerSlice) return null;
      const { canonicalPath: canonicalTarget, bytes: rawBytes, totalBytes } = workerSlice;
      if (hasSecretBasename(canonicalTarget)) return null;
      if (IMAGE_EXTENSIONS.has(path.extname(canonicalTarget).toLowerCase())) return null;
      for (const mask of maskRoots) {
        if (isInsideOrEqualPath(canonicalTarget, mask)) return null;
      }
      for (const prot of protectedSet.canonicalPaths) {
        if (isInsideOrEqualPath(canonicalTarget, prot)) return null;
      }
      return decodeUtf8Slice(canonicalTarget, rawBytes, totalBytes);
    }

    let rootLstBefore: Awaited<ReturnType<typeof fs.lstat>> | null = null;
    let parentLstBefore: Awaited<ReturnType<typeof fs.lstat>> | null = null;
    if (rejectSymlinkRoot) {
      rootLstBefore = await fs.lstat(lexicalRoot).catch(() => null);
      if (!rootLstBefore || rootLstBefore.isSymbolicLink() || !rootLstBefore.isDirectory()) {
        return null;
      }
      parentLstBefore = await fs.lstat(path.dirname(lexicalRoot)).catch(() => null);
      if (!parentLstBefore || parentLstBefore.isSymbolicLink() || !parentLstBefore.isDirectory()) {
        return null;
      }
    }

    const canonicalRoot = await fsPort.realpath(lexicalRoot);
    // Reject symlinks anywhere along the relative chain under canonicalRoot.
    const relFromRoot = path.relative(lexicalRoot, lexicalTarget);
    if (relFromRoot.startsWith("..") || path.isAbsolute(relFromRoot)) return null;
    const relParts = relFromRoot.split(path.sep).filter((part) => part !== "" && part !== ".");

    // Local path: record directory `(dev, ino)` chain before open, reject non-regular final entries
    // (FIFOs, sockets, devices) before open, open with O_NOFOLLOW | O_NONBLOCK, and re-verify the
    // entire directory chain + open descriptor `(dev, ino)` while the handle is open.
    const rootStatBefore = await fs.lstat(canonicalRoot).catch(() => null);
    if (!rootStatBefore || rootStatBefore.isSymbolicLink() || !rootStatBefore.isDirectory()) {
      return null;
    }
    if (
      rootLstBefore &&
      (rootStatBefore.dev !== rootLstBefore.dev || rootStatBefore.ino !== rootLstBefore.ino)
    ) {
      return null;
    }
    const dirChainBefore: { path: string; dev: number; ino: number }[] = [
      ...(parentLstBefore
        ? [
            {
              path: path.dirname(lexicalRoot),
              dev: parentLstBefore.dev,
              ino: parentLstBefore.ino,
            },
          ]
        : []),
      ...(rootLstBefore
        ? [{ path: lexicalRoot, dev: rootLstBefore.dev, ino: rootLstBefore.ino }]
        : []),
      { path: canonicalRoot, dev: rootStatBefore.dev, ino: rootStatBefore.ino },
    ];
    let cursor = canonicalRoot;
    for (let i = 0; i < relParts.length; i++) {
      cursor = path.join(cursor, relParts[i]!);
      const lst = await fs.lstat(cursor).catch(() => null);
      if (!lst || lst.isSymbolicLink()) return null;
      if (i < relParts.length - 1) {
        if (!lst.isDirectory()) return null;
        dirChainBefore.push({ path: cursor, dev: lst.dev, ino: lst.ino });
      } else if (!lst.isFile()) {
        return null;
      }
    }

    const canonicalTarget = await fsPort.realpath(lexicalTarget);
    if (hasSecretBasename(canonicalTarget)) return null;
    if (IMAGE_EXTENSIONS.has(path.extname(canonicalTarget).toLowerCase())) return null;
    if (!isStrictlyInsideRoot(canonicalTarget, canonicalRoot)) return null;
    for (const mask of maskRoots) {
      if (isInsideOrEqualPath(canonicalTarget, mask)) return null;
    }
    for (const prot of protectedSet.canonicalPaths) {
      if (isInsideOrEqualPath(canonicalTarget, prot)) return null;
    }

    const openFlags =
      fsConstants.O_RDONLY |
      (typeof fsConstants.O_NOFOLLOW === "number" ? fsConstants.O_NOFOLLOW : 0) |
      (typeof fsConstants.O_NONBLOCK === "number" ? fsConstants.O_NONBLOCK : 0);
    const fh = await fs.open(canonicalTarget, openFlags);
    let rawBytes: Buffer;
    let totalBytes: number;
    try {
      const fdStat = await fh.stat();
      if (!fdStat.isFile() || fdStat.nlink !== 1) return null;
      if (protectedSet.devInos.has(`${fdStat.dev}:${fdStat.ino}`)) return null;

      // Re-verify parent directory chain and final path identity against the open descriptor.
      for (const dirEntry of dirChainBefore) {
        const stAfter = await fs.lstat(dirEntry.path).catch(() => null);
        if (
          !stAfter ||
          stAfter.isSymbolicLink() ||
          !stAfter.isDirectory() ||
          stAfter.dev !== dirEntry.dev ||
          stAfter.ino !== dirEntry.ino
        ) {
          return null;
        }
      }
      const postRoot = await fs.realpath(lexicalRoot).catch(() => null);
      const postTarget = await fs.realpath(lexicalTarget).catch(() => null);
      if (postRoot !== canonicalRoot || postTarget !== canonicalTarget) return null;
      const pathStat = await fs.lstat(canonicalTarget);
      if (
        pathStat.isSymbolicLink() ||
        pathStat.nlink !== 1 ||
        pathStat.dev !== fdStat.dev ||
        pathStat.ino !== fdStat.ino
      ) {
        return null;
      }
      if (process.platform === "linux") {
        const procTarget = await fs.readlink(`/proc/self/fd/${fh.fd}`).catch(() => null);
        if (procTarget !== null && procTarget !== canonicalTarget) return null;
      }

      totalBytes = fdStat.size;
      const toRead = Math.min(totalBytes, maxBytes);
      const buf = Buffer.alloc(toRead);
      const { bytesRead } = await fh.read(buf, 0, toRead, 0);
      rawBytes = buf.subarray(0, bytesRead);
    } finally {
      await fh.close();
    }
    return decodeUtf8Slice(canonicalTarget, rawBytes, totalBytes);
  } catch {
    return null;
  }
}

function decodeUtf8Slice(
  canonicalTarget: string,
  rawBytes: Buffer,
  totalBytes: number,
): {
  canonicalPath: string;
  text: string;
  totalBytes: number;
  truncated: boolean;
} | null {
  if (rawBytes.includes(0) || looksLikeImageMagic(rawBytes)) return null;

  let decoded: string;
  try {
    // If we cut mid-file, trim trailing incomplete UTF-8 continuation bytes (at most 3 bytes) before fatal decode.
    let slice = rawBytes;
    if (totalBytes > rawBytes.length && slice.length > 0) {
      let trimBack = 0;
      while (
        trimBack < 3 &&
        trimBack < slice.length &&
        (slice[slice.length - 1 - trimBack]! & 0xc0) === 0x80
      ) {
        trimBack += 1;
      }
      if (trimBack < slice.length && slice[slice.length - 1 - trimBack]! >= 0xc0) {
        const lead = slice[slice.length - 1 - trimBack]!;
        const expectedLen =
          (lead & 0xe0) === 0xc0 ? 2 : (lead & 0xf0) === 0xe0 ? 3 : (lead & 0xf8) === 0xf0 ? 4 : 1;
        if (trimBack + 1 < expectedLen) {
          slice = slice.subarray(0, slice.length - (trimBack + 1));
        }
      }
    }
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(slice);
  } catch {
    return null;
  }

  return {
    canonicalPath: canonicalTarget,
    text: decoded.replace(/\r\n/g, "\n"),
    totalBytes,
    truncated: totalBytes > rawBytes.length,
  };
}

function capTextToTokens(
  text: string,
  maxTokens: number,
): { sliceText: string; lineCount: number; truncated: boolean } {
  const lines = text.split("\n");
  const kept: string[] = [];
  let usedTokens = 0;
  let truncated = false;
  for (const line of lines) {
    const cost = approximateTokens(`${line}\n`);
    if (kept.length > 0 && usedTokens + cost > maxTokens) {
      truncated = true;
      break;
    }
    if (kept.length === 0 && cost > maxTokens) {
      const charBudget = Math.max(32, maxTokens * 3);
      kept.push(line.slice(0, charBudget));
      truncated = line.length > charBudget || lines.length > 1;
      break;
    }
    kept.push(line);
    usedTokens += cost;
  }
  return {
    sliceText: kept.join("\n"),
    lineCount: kept.length,
    truncated,
  };
}

// ---------------------------------------------------------------------------
// Restored state structured representation (supports granular headroom trimming)
// ---------------------------------------------------------------------------

const REQUESTS_TITLE = "Recent user requests";
const FILES_TITLE = "Restored workspace files";
const SCRATCHPAD_TITLE = "Session scratchpad";
const BACKGROUND_TITLE = "Running background tasks";

/** The line the restored sections of an opening stand behind: everything ahead of it is prose. */
export const RESTORED_STATE_LEAD =
  "The sections below are the working state as the harness found it when this context opened:";

/** The headings the restored sections stand under in an opening. */
export const RESTORED_SECTION_TITLES: readonly string[] = [
  REQUESTS_TITLE,
  FILES_TITLE,
  SCRATCHPAD_TITLE,
  BACKGROUND_TITLE,
];

export interface RestoredFileCandidate {
  canonicalPath: string;
  displayPath: string;
  sliceText: string;
  lineCount: number;
  truncated: boolean;
}

export interface RestoredScratchpadState {
  planContent?: string;
  planTruncated?: boolean;
  fileListing: { relPath: string; sizeBytes: number }[];
}

export interface RestoredStateBundle {
  /** Selected chronological human messages from `evictedPrefix` (oldest first). */
  userMessages: string[];
  /** Candidate workspace files ordered from newest to oldest call (before retained-tail dedup). */
  fileCandidates: RestoredFileCandidate[];
  maxFiles: number;
  maxTotalFileTokens: number;
  /** Session scratchpad `PLAN.md` + file listing. */
  scratchpad?: RestoredScratchpadState;
  /** Point-in-time running background tasks section text. */
  backgroundTasksSection?: string;
}

const LEADING_MODEL_SWITCH_PATTERNS = dualFormPatterns(
  MARKER_TAGS.modelSwitchFrom,
  "\\n([\\s\\S]*?)\\n",
);

function extractHumanUserText(msg: AmspRecord, sessionId: string | undefined): string | null {
  if (msg.type !== "model_msg") return null;
  const p = msg.payload as { type?: string; role?: string; text?: string; sender?: string };
  if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") return null;

  // Exclude non-human senders ("harness", "parent_agent", "server").
  if (p.sender !== undefined && p.sender !== "user") return null;

  const text = p.text;
  if (unwrapSyntheticBlock(text) !== null) return null;
  if (parseBackgroundTaskDoneMessage(text) !== null) return null;
  if (parseHandoffMessage(text) !== null) return null;

  const steered = parseUserSteeringText(text);
  if (steered !== null) {
    const trimmed = steered.trim();
    return trimmed !== "" ? trimmed : null;
  }

  // Exclude same-Session `[model_switch_from]` or shard-head `[context_summary]` openings.
  if (parseInPlaceModelSwitch(text, sessionId) !== null) return null;
  if (parseModelSwitchMessage(text) !== null) return null;

  // Strip a leading cross-Session `/model` `[model_switch_from]` block while keeping its human prompt suffix.
  const leadSwitch = matchDualForm(LEADING_MODEL_SWITCH_PATTERNS, text);
  if (leadSwitch && leadSwitch.index === 0) {
    const suffix = text.slice(leadSwitch[0].length).trim();
    return suffix !== "" ? suffix : null;
  }

  const trimmed = text.trim();
  return trimmed !== "" ? trimmed : null;
}

function parseToolArgs(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether `retainedTail` already supplies `candidate`'s exact current restored slice with
 * no subsequent edit to that file.
 */
export function isFileSliceSuppliedByRetainedTail(
  candidate: RestoredFileCandidate,
  evictedPrefix: readonly CanonicalTurn[],
  retainedTail: readonly CanonicalTurn[],
  workspaceDir: string,
): boolean {
  if (retainedTail.length === 0) return false;
  const allTurns = [...evictedPrefix, ...retainedTail];
  const retainedStart = evictedPrefix.length;

  // Locate the latest completed edit_file or write_file touching `candidate.canonicalPath`.
  let latestEditGlobalTurn = -1;
  let latestEditCallIdx = -1;
  for (let t = 0; t < allTurns.length; t++) {
    const turn = allTurns[t]!;
    for (let o = 0; o < turn.toolOutputs.length; o++) {
      const outP = turn.toolOutputs[o]!.payload as ToolCallOutputPayload;
      if ((outP.status ?? "completed") !== "completed") continue;
      const call = turn.assistant.find(
        (m) =>
          m.type === "model_msg" &&
          (m.payload as Partial<ToolCallPayload>).type === "tool_call" &&
          (m.payload as Partial<ToolCallPayload>).tool_call_id === outP.tool_call_id,
      )?.payload as ToolCallPayload | undefined;
      if (!call || (call.name !== "edit_file" && call.name !== "write_file")) continue;
      const args = parseToolArgs(call.arguments);
      if (!args || typeof args.file_path !== "string") continue;
      const resolved = path.resolve(workspaceDir, args.file_path.trim());
      if (normalizeForCompare(resolved) === normalizeForCompare(candidate.canonicalPath)) {
        latestEditGlobalTurn = t;
        latestEditCallIdx = o;
      }
    }
  }

  const expectedLines = candidate.sliceText.split("\n");

  for (let r = 0; r < retainedTail.length; r++) {
    const globalTurn = retainedStart + r;
    if (globalTurn < latestEditGlobalTurn) continue;
    const turn = retainedTail[r]!;
    for (let o = 0; o < turn.toolOutputs.length; o++) {
      const outP = turn.toolOutputs[o]!.payload as ToolCallOutputPayload;
      if ((outP.status ?? "completed") !== "completed") continue;
      if (outP.output.startsWith("[observation masked:")) continue;

      const call = turn.assistant.find(
        (m) =>
          m.type === "model_msg" &&
          (m.payload as Partial<ToolCallPayload>).type === "tool_call" &&
          (m.payload as Partial<ToolCallPayload>).tool_call_id === outP.tool_call_id,
      )?.payload as ToolCallPayload | undefined;
      if (!call) continue;

      // Case 1: unmasked, untruncated `read_file` strictly after the latest edit covering lines 1..lineCount byte-for-byte.
      if (
        call.name === "read_file" &&
        (globalTurn > latestEditGlobalTurn || o > latestEditCallIdx)
      ) {
        const win = parseUntruncatedReadFileWindow(call, outP, workspaceDir);
        if (
          win &&
          normalizeForCompare(win.canonicalPath) === normalizeForCompare(candidate.canonicalPath) &&
          win.startLine === 1 &&
          win.endLine >= expectedLines.length
        ) {
          let allMatch = true;
          for (let ln = 1; ln <= expectedLines.length; ln++) {
            if (win.lines.get(ln) !== expectedLines[ln - 1]) {
              allMatch = false;
              break;
            }
          }
          if (allMatch) return true;
        }
      }

      // Case 2: completed `write_file` that IS the latest edit (no subsequent edit) whose `content` matches across the slice.
      if (
        call.name === "write_file" &&
        globalTurn === latestEditGlobalTurn &&
        o === latestEditCallIdx
      ) {
        const args = parseToolArgs(call.arguments);
        if (args && typeof args.content === "string") {
          const normalizedContent = args.content.replace(/\r\n/g, "\n");
          if (
            candidate.truncated
              ? normalizedContent.startsWith(candidate.sliceText)
              : normalizedContent === candidate.sliceText
          ) {
            return true;
          }
        }
      }
    }
  }

  return false;
}

/** What `restore_state` reads from a Session's Environment. */
export type RestorationEnvironment = Pick<
  EnvironmentInterface,
  "toolPermission" | "listBackgroundCommands" | "listBackgroundSubagents" | "fileSystem"
>;

export interface CollectRestoreStateOptions {
  config: ResolvedRestoreState;
  evictedPrefix: readonly CanonicalTurn[];
  allTurns: readonly CanonicalTurn[];
  workspaceDir: string;
  sessionScratchpadDir?: string;
  sessionId?: string;
  /** The live Environment, or the part of it a dry-run preview has (no `fileSystem`: see `sideEffectFreeRead`). */
  env?: RestorationEnvironment;
  restorationPolicy?: RestorationPolicy;
  /**
   * When true (dry-run preview), uses the side-effect-free host reader instead of calling
   * `env.fileSystem()` (which could lazily spawn a worker, create a scratchpad, or snapshot
   * sandbox settings). Unattended-read authorization is still enforced strictly.
   */
  sideEffectFreeRead?: boolean;
  nowIso?: string;
}

/**
 * Evaluates whether unattended disk re-reads for `restore_state` are authorized under the
 * effective approval mode and `read_file` tool permission. Fails closed unless an affirmative
 * `restorationPolicy.unattendedReadAllowed === true` grant is present AND (when a live
 * `EnvironmentInterface` is attached) the effective model-filtered `read_file` tool permission
 * allows unattended reads.
 */
export function isUnattendedReadAuthorized(opts: {
  env?: Pick<EnvironmentInterface, "toolPermission">;
  restorationPolicy?: RestorationPolicy;
}): boolean {
  const policy = opts.restorationPolicy;
  if (policy?.denyAll || policy?.readDisabled || policy?.interactiveApproval) {
    return false;
  }
  if (policy?.unattendedReadAllowed !== true) {
    return false;
  }
  if (opts.env !== undefined && typeof opts.env.toolPermission === "function") {
    const perm = opts.env.toolPermission("read_file");
    if (policy.readOnlyApproval) {
      return perm === "r";
    }
    return perm !== undefined;
  }
  return true;
}

/**
 * Executes Stage-3 `restore_state`, collecting confined workspace file candidates,
 * confined scratchpad plan/file state, and live background task snapshots.
 */
export async function collectRestoreState(
  opts: CollectRestoreStateOptions,
): Promise<RestoredStateBundle> {
  const { config, evictedPrefix, allTurns, workspaceDir } = opts;
  const userMessages: string[] = [];

  const policy = opts.restorationPolicy;
  const wantDiskReads = config.recentFiles || config.scratchpadPlan;
  // Unattended disk re-reads run ONLY when authorized without interactive prompts
  // (omitted under deny-all, always-ask, read-only without r-only read_file, or disabled read_file).
  // Acquire `env.fileSystem()` ONLY after every guard passes so denied/disabled runs never
  // create a scratchpad or persist sandbox settings, and catch capability-acquisition failures
  // so an unavailable filesystem confiner omits disk restoration without failing compaction.
  const fileAccessAuthorized =
    wantDiskReads &&
    isUnattendedReadAuthorized({
      ...(opts.env !== undefined ? { env: opts.env } : {}),
      ...(policy !== undefined ? { restorationPolicy: policy } : {}),
    });
  let fsPort: typeof localFsPort | null = null;
  if (fileAccessAuthorized) {
    if (opts.sideEffectFreeRead || opts.env === undefined) {
      fsPort = localFsPort;
    } else {
      try {
        fsPort = opts.env.fileSystem?.() ?? null;
      } catch {
        fsPort = null;
      }
    }
  }
  const fileAccessAllowed = fileAccessAuthorized && fsPort !== null;

  const fileCandidates: RestoredFileCandidate[] = [];
  let maxFiles = 0;
  let maxTotalFileTokens = 0;
  let scratchpad: RestoredScratchpadState | undefined;

  if (fileAccessAllowed && fsPort !== null && wantDiskReads) {
    const [protectedSet, maskRoots] = await Promise.all([
      collectProtectedIdentities(policy?.protectedPaths ?? []),
      resolveCanonicalMaskRoots(policy?.maskPaths ?? [], workspaceDir),
    ]);

    if (config.recentFiles) {
      maxFiles = DEFAULT_RESTORE_RECENT_FILES_MAX_FILES;
      const maxTokensPerFile = DEFAULT_RESTORE_RECENT_FILES_MAX_TOKENS_PER_FILE;
      maxTotalFileTokens = Math.min(
        maxTokensPerFile * maxFiles,
        DEFAULT_RESTORE_RECENT_FILES_MAX_TOTAL_TOKENS,
      );

      // Collect most-recent-first unique file paths from completed read_file / edit_file / write_file calls in evictedPrefix.
      const candidateRawPaths: string[] = [];
      const seenLexical = new Set<string>();
      for (let t = evictedPrefix.length - 1; t >= 0; t--) {
        const turn = evictedPrefix[t]!;
        for (let o = turn.toolOutputs.length - 1; o >= 0; o--) {
          const outP = turn.toolOutputs[o]!.payload as ToolCallOutputPayload;
          if ((outP.status ?? "completed") !== "completed") continue;
          const call = turn.assistant.find(
            (m) =>
              m.type === "model_msg" &&
              (m.payload as Partial<ToolCallPayload>).type === "tool_call" &&
              (m.payload as Partial<ToolCallPayload>).tool_call_id === outP.tool_call_id,
          )?.payload as ToolCallPayload | undefined;
          if (
            !call ||
            (call.name !== "read_file" && call.name !== "edit_file" && call.name !== "write_file")
          ) {
            continue;
          }
          const args = parseToolArgs(call.arguments);
          if (!args || typeof args.file_path !== "string" || args.file_path.trim() === "") continue;
          const rawPath = args.file_path.trim();
          if (/^https?:\/\//i.test(rawPath)) continue;
          const normKey = normalizeForCompare(path.resolve(workspaceDir, rawPath));
          if (seenLexical.has(normKey)) continue;
          seenLexical.add(normKey);
          candidateRawPaths.push(rawPath);
        }
      }

      const seenCanonical = new Set<string>();
      const maxReadBytes = Math.max(4096, maxTokensPerFile * 6);
      for (const rawPath of candidateRawPaths) {
        if (fileCandidates.length >= maxFiles * 2) break; // Extra headroom in case top entries are deduped by retainedTail
        const loaded = await readConfinedUtf8Slice({
          fsPort,
          rootDir: workspaceDir,
          targetPath: rawPath,
          maxBytes: maxReadBytes,
          maskRoots,
          protectedPaths: policy?.protectedPaths ?? [],
          protectedSet,
        });
        if (!loaded) continue;
        const canonKey = normalizeForCompare(loaded.canonicalPath);
        if (seenCanonical.has(canonKey)) continue;
        seenCanonical.add(canonKey);

        const capped = capTextToTokens(loaded.text, maxTokensPerFile);
        const rel = path.relative(workspaceDir, loaded.canonicalPath);
        const displayPath = modelVisiblePath(
          rel && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : loaded.canonicalPath,
        );
        fileCandidates.push({
          canonicalPath: loaded.canonicalPath,
          displayPath,
          sliceText: capped.sliceText,
          lineCount: capped.lineCount,
          truncated: loaded.truncated || capped.truncated,
        });
      }
    }

    if (config.scratchpadPlan && opts.sessionScratchpadDir) {
      const maxPlanTokens = DEFAULT_RESTORE_SCRATCHPAD_MAX_PLAN_TOKENS;
      const maxScratchpadFiles = DEFAULT_RESTORE_SCRATCHPAD_MAX_FILES;
      const spDir = path.resolve(opts.sessionScratchpadDir);
      let spRootSafe = false;
      if (fsPort.sandboxed) {
        const spLink = await fsPort.readlink(spDir).then(
          () => true,
          () => false,
        );
        const parentLink = await fsPort.readlink(path.dirname(spDir)).then(
          () => true,
          () => false,
        );
        if (!spLink && !parentLink) {
          spRootSafe = await fsPort
            .stat(spDir)
            .then((s) => s.isDirectory)
            .catch(() => false);
        }
      } else {
        const spLst = await fs.lstat(spDir).catch(() => null);
        const parentLst = await fs.lstat(path.dirname(spDir)).catch(() => null);
        spRootSafe = Boolean(
          spLst &&
          !spLst.isSymbolicLink() &&
          spLst.isDirectory() &&
          parentLst &&
          !parentLst.isSymbolicLink() &&
          parentLst.isDirectory(),
        );
      }
      if (spRootSafe) {
        let planContent: string | undefined;
        let planTruncated = false;
        const planSlice = await readConfinedUtf8Slice({
          fsPort,
          rootDir: spDir,
          targetPath: "PLAN.md",
          maxBytes: Math.max(4096, maxPlanTokens * 6),
          maskRoots,
          protectedPaths: policy?.protectedPaths ?? [],
          protectedSet,
          rejectSymlinkRoot: true,
        });
        if (planSlice && planSlice.text.trim() !== "") {
          const capped = capTextToTokens(planSlice.text, maxPlanTokens);
          planContent = capped.sliceText;
          planTruncated = planSlice.truncated || capped.truncated;
        }

        const listing: { relPath: string; sizeBytes: number }[] = [];
        const canonicalSpRoot = await fsPort.realpath(path.resolve(spDir)).catch(() => null);
        if (canonicalSpRoot !== null) {
          const scanSubdir = async (relDir: string): Promise<void> => {
            if (listing.length >= maxScratchpadFiles) return;
            const fullDir = relDir ? path.join(canonicalSpRoot, relDir) : canonicalSpRoot;
            const dirLstat = await fs.lstat(fullDir).catch(() => null);
            if (!dirLstat || dirLstat.isSymbolicLink() || !dirLstat.isDirectory()) return;
            const entries = await fsPort.readdir(fullDir).catch(() => []);
            entries.sort((a, b) => a.name.localeCompare(b.name));
            for (const entry of entries) {
              if (listing.length >= maxScratchpadFiles) break;
              if (!entry.isFile || entry.isDirectory) continue;
              const relFile = relDir ? `${relDir}/${entry.name}` : entry.name;
              if (relFile === "PLAN.md" && planContent !== undefined) continue;
              if (hasSecretBasename(relFile)) continue;
              const candidatePath = path.join(fullDir, entry.name);
              const lstat = await fs.lstat(candidatePath).catch(() => null);
              if (!lstat || lstat.isSymbolicLink() || !lstat.isFile() || lstat.nlink !== 1)
                continue;
              if (protectedSet.devInos.has(`${lstat.dev}:${lstat.ino}`)) continue;
              const realEntry = await fsPort.realpath(candidatePath).catch(() => null);
              if (!realEntry || !isStrictlyInsideRoot(realEntry, canonicalSpRoot)) continue;
              if (maskRoots.some((m) => isInsideOrEqualPath(realEntry, m))) continue;
              listing.push({ relPath: modelVisiblePath(relFile), sizeBytes: lstat.size });
            }
          };
          // Prioritize `handoff/` files first, then top-level scratchpad regular files.
          await scanSubdir("handoff");
          await scanSubdir("");
        }

        if (planContent !== undefined || listing.length > 0) {
          scratchpad = {
            ...(planContent !== undefined ? { planContent, planTruncated } : {}),
            fileListing: listing,
          };
        }
      }
    }
  }

  let backgroundTasksSection: string | undefined;
  if (config.backgroundTasks && opts.env) {
    const runningCmds = (opts.env.listBackgroundCommands?.() ?? []).filter((c) => c.running);
    const liveSubs = (opts.env.listBackgroundSubagents?.() ?? []).filter(
      (s) => s.running && s.subagentId !== null,
    );

    if (runningCmds.length > 0 || liveSubs.length > 0) {
      // Build lookup of direct child subagent task summaries from parent `run_subagent` tool calls.
      const subagentSummaries = new Map<string, string>();
      for (const turn of allTurns) {
        for (const outMsg of turn.toolOutputs) {
          const outP = outMsg.payload as ToolCallOutputPayload;
          const call = turn.assistant.find(
            (m) =>
              m.type === "model_msg" &&
              (m.payload as Partial<ToolCallPayload>).type === "tool_call" &&
              (m.payload as Partial<ToolCallPayload>).tool_call_id === outP.tool_call_id,
          )?.payload as ToolCallPayload | undefined;
          if (!call || call.name !== "run_subagent") continue;
          const args = parseToolArgs(call.arguments);
          const rawSummary =
            (typeof args?.description === "string" && args.description.trim()) ||
            (typeof args?.prompt === "string" && args.prompt.trim().split("\n")[0]) ||
            "";
          for (const sub of liveSubs) {
            if (
              sub.subagentId &&
              (outP.output.includes(sub.subagentId) || outP.output.includes(sub.sessionId))
            ) {
              subagentSummaries.set(
                sub.subagentId,
                rawSummary.length > 120 ? `${rawSummary.slice(0, 117)}...` : rawSummary,
              );
            }
          }
        }
      }

      const snapTime = opts.nowIso ?? new Date().toISOString();
      const lines: string[] = [
        `## ${BACKGROUND_TITLE} (snapshot at ${snapTime} — verify status before spawning duplicates)`,
      ];
      for (const cmd of runningCmds) {
        const summary = cmd.cmd.trim().replace(/\s+/g, " ");
        const shortCmd = summary.length > 120 ? `${summary.slice(0, 117)}...` : summary;
        lines.push(`- command process_id="${cmd.processId}": ${shortCmd}`);
      }
      for (const sub of liveSubs) {
        const handle = sub.subagentId!;
        const taskDesc = subagentSummaries.get(handle) ?? "background subagent task";
        lines.push(`- subagent subagent_id="${handle}": ${taskDesc}`);
      }
      backgroundTasksSection = lines.join("\n");
    }
  }

  return {
    userMessages,
    fileCandidates,
    maxFiles,
    maxTotalFileTokens,
    ...(scratchpad !== undefined ? { scratchpad } : {}),
    ...(backgroundTasksSection !== undefined ? { backgroundTasksSection } : {}),
  };
}

/**
 * Renders the surviving `RestoredStateBundle` into markdown sections (already sanitized via caller
 * envelope assembly), filtering `fileCandidates` against the final `retainedTail`.
 */
export function renderRestoredStateSections(
  bundle: RestoredStateBundle | null,
  evictedPrefix: readonly CanonicalTurn[],
  retainedTail: readonly CanonicalTurn[],
  workspaceDir: string,
): { sections: string[]; hasRestoredUserMessages: boolean } {
  if (!bundle) return { sections: [], hasRestoredUserMessages: false };
  const sections: string[] = [];
  let hasRestoredUserMessages = false;

  if (bundle.userMessages.length > 0) {
    hasRestoredUserMessages = true;
    const formatted = bundle.userMessages.map((m, idx) => `${idx + 1}. ${m}`).join("\n\n");
    sections.push(`## ${REQUESTS_TITLE}\n${formatted}`);
  }

  if (bundle.fileCandidates.length > 0 && bundle.maxFiles > 0 && bundle.maxTotalFileTokens > 0) {
    const selected: RestoredFileCandidate[] = [];
    let usedTokens = 0;
    for (const cand of bundle.fileCandidates) {
      if (selected.length >= bundle.maxFiles) break;
      if (isFileSliceSuppliedByRetainedTail(cand, evictedPrefix, retainedTail, workspaceDir)) {
        continue;
      }
      const blockTokens = approximateTokens(cand.sliceText) + 16;
      if (selected.length > 0 && usedTokens + blockTokens > bundle.maxTotalFileTokens) {
        continue;
      }
      if (selected.length === 0 && blockTokens > bundle.maxTotalFileTokens) {
        const reCapped = capTextToTokens(cand.sliceText, bundle.maxTotalFileTokens);
        selected.push({
          ...cand,
          sliceText: reCapped.sliceText,
          lineCount: reCapped.lineCount,
          truncated: true,
        });
        break;
      }
      selected.push(cand);
      usedTokens += blockTokens;
    }

    if (selected.length > 0) {
      const blocks = selected.map((f) => {
        const truncSuffix = f.truncated ? " (truncated)" : "";
        return `### ${f.displayPath}${truncSuffix}\n\`\`\`\n${f.sliceText}\n\`\`\``;
      });
      sections.push(`## ${FILES_TITLE}\n${blocks.join("\n\n")}`);
    }
  }

  if (bundle.scratchpad) {
    const spParts: string[] = [];
    if (bundle.scratchpad.planContent !== undefined && bundle.scratchpad.planContent !== "") {
      const suffix = bundle.scratchpad.planTruncated ? " (truncated)" : "";
      spParts.push(`### PLAN.md${suffix}\n${bundle.scratchpad.planContent}`);
    }
    if (bundle.scratchpad.fileListing.length > 0) {
      const listLines = bundle.scratchpad.fileListing.map(
        (f) => `- ${f.relPath} (${f.sizeBytes} bytes)`,
      );
      spParts.push(`### Scratchpad files\n${listLines.join("\n")}`);
    }
    if (spParts.length > 0) {
      sections.push(`## ${SCRATCHPAD_TITLE}\n${spParts.join("\n\n")}`);
    }
  }

  if (bundle.backgroundTasksSection) {
    sections.push(bundle.backgroundTasksSection);
  }

  return { sections, hasRestoredUserMessages };
}
