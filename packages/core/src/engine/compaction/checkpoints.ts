/**
 * Atomic versioned sidecar checkpoints stored alongside Session Trace shards:
 *
 *   - `<dateDir>/<sessionId>_<shardIndex>.closure.json`: staged before `compaction_end(completed)`
 *     (or before a deferred `session_update`), preserving the assembled opening, pending human
 *     inputs, transient synthetic residuals, cumulative `sessionTokens`, and circuit-breaker state
 *     across crashes before `_002.jsonl` publishes its complete header.
 *   - `<tracesDir>/.compaction-state/<sessionId>.json`: lightweight Session compaction state
 *     checkpoint (`consecutive_summarize_failures`, `last_summarize_error_code`,
 *     `consecutive_fatal_rotations`, `no_reclaim_armed`, `config_digest`).
 */
import fs from "node:fs/promises";
import path from "node:path";
import type { AmspRecord } from "@prismshadow/amsp/records";
import { atomicWriteFile } from "../../internal/atomic-write.js";
import { formatShardIndex, parseShardFilename } from "./slice-pointer.js";
import type {
  ClosureCheckpointEntry,
  CompactionRuntimeState,
  PersistedClosureCheckpointFile,
  PersistedCompactionStateFile,
} from "./types.js";

export const CLOSURE_CHECKPOINT_SUFFIX = ".closure.json";
export const COMPACTION_STATE_DIR_NAME = ".compaction-state";

/**
 * Resolves the hidden `.compaction-state` sidecar directory from `tracesDir`:
 * when `tracesDir` is an Agent's `<agentDir>/traces`, places `.compaction-state` at
 * `<agentDir>/.compaction-state` so `<agentDir>/traces` contains only `YYYY-MM-DD` date folders.
 */
export function sidecarDirForTracesRoot(tracesRoot: string): string {
  const hostDir = path.basename(tracesRoot) === "traces" ? path.dirname(tracesRoot) : tracesRoot;
  return path.join(hostDir, COMPACTION_STATE_DIR_NAME);
}

/** Resolves `.compaction-state` from a shard `.jsonl` path. */
export function sidecarDirForShard(shardPath: string): string {
  const parent = path.dirname(shardPath);
  const parentBase = path.basename(parent);
  const root = /^\d{4}-\d{2}-\d{2}$/.test(parentBase) ? path.dirname(parent) : parent;
  return sidecarDirForTracesRoot(root);
}

/** Derives `<sidecarDir>/<sessionId>_<shardIndex>.closure.json` from a shard `.jsonl` path. */
export function closureCheckpointPathForShard(shardPath: string): string | null {
  const base = path.basename(shardPath);
  const parsed = parseShardFilename(base);
  if (!parsed) return null;
  return path.join(
    sidecarDirForShard(shardPath),
    `${parsed.sessionId}_${formatShardIndex(parsed.index)}${CLOSURE_CHECKPOINT_SUFFIX}`,
  );
}

/** Parses `<sessionId>_<index>.closure.json`, returning `{ sessionId, index }` or `null`. */
export function parseClosureCheckpointFilename(
  filename: string,
): { sessionId: string; index: number } | null {
  const m = /^(.+)_(\d{3,})\.closure\.json$/.exec(filename);
  if (!m) return null;
  const index = Number(m[2]);
  if (!Number.isSafeInteger(index) || index < 1) return null;
  return { sessionId: m[1]!, index };
}

/** Derives `<sidecarDir>/<sessionId>.json` from `tracesDir` and `sessionId`. */
export function compactionStateCheckpointPath(tracesDir: string, sessionId: string): string {
  return path.join(sidecarDirForTracesRoot(tracesDir), `${sessionId}.json`);
}

export function defaultCompactionRuntimeState(configDigest?: string): CompactionRuntimeState {
  return {
    consecutiveSummarizeFailures: 0,
    consecutiveFatalRotations: 0,
    noReclaimArmed: false,
    ...(configDigest !== undefined ? { configDigest } : {}),
  };
}

/** Reads `<sessionId>_<shardIndex>.closure.json` if present and valid; returns `null` otherwise. */
export async function readClosureCheckpointFile(
  shardPath: string,
): Promise<PersistedClosureCheckpointFile | null> {
  const cpPath = closureCheckpointPathForShard(shardPath);
  if (!cpPath) return null;
  try {
    const raw = await fs.readFile(cpPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<PersistedClosureCheckpointFile>;
    if (
      parsed.version !== 1 ||
      typeof parsed.sessionId !== "string" ||
      typeof parsed.closingShardIndex !== "number" ||
      !Array.isArray(parsed.entries)
    ) {
      return null;
    }
    return parsed as PersistedClosureCheckpointFile;
  } catch {
    return null;
  }
}

/**
 * Appends a new versioned `ClosureCheckpointEntry` to `<sessionId>_<shardIndex>.closure.json` via
 * atomic temp-file write + rename without overwriting earlier committed entries.
 */
export async function stageClosureCheckpointEntry(
  shardPath: string,
  entry: Omit<ClosureCheckpointEntry, "entryVersion" | "createdAt">,
): Promise<ClosureCheckpointEntry | null> {
  const cpPath = closureCheckpointPathForShard(shardPath);
  const parsedShard = parseShardFilename(path.basename(shardPath));
  if (!cpPath || !parsedShard) return null;

  const existing = await readClosureCheckpointFile(shardPath);
  const prevEntries = existing?.entries ?? [];
  const nextVersion =
    prevEntries.length > 0 ? Math.max(...prevEntries.map((e) => e.entryVersion)) + 1 : 1;
  const fullEntry: ClosureCheckpointEntry = {
    ...entry,
    entryVersion: nextVersion,
    createdAt: new Date().toISOString(),
  };
  const nextFile: PersistedClosureCheckpointFile = {
    version: 1,
    sessionId: parsedShard.sessionId,
    closingShardIndex: parsedShard.index,
    entries: [...prevEntries, fullEntry],
  };
  await fs.mkdir(path.dirname(cpPath), { recursive: true });
  await atomicWriteFile(cpPath, JSON.stringify(nextFile));
  return fullEntry;
}

/**
 * Selects the latest **committed** `ClosureCheckpointEntry` on a closed shard by verifying each
 * entry against the actual `compaction_end(status: "completed")` and `session_update` records
 * durable in `closedShardMessages`. Uncommitted candidate entries staged before a crash are ignored.
 */
export function resolveCommittedClosureEntry(
  checkpoint: PersistedClosureCheckpointFile | null,
  closedShardMessages: readonly AmspRecord[],
): ClosureCheckpointEntry | null {
  if (!checkpoint || checkpoint.entries.length === 0) return null;

  // Locate the closing completed compaction pair on the shard.
  let completedBeginTs: string | undefined;
  let completedCompactionAt = -1;
  for (let i = closedShardMessages.length - 1; i >= 0; i--) {
    const m = closedShardMessages[i]!;
    if (m.origin && m.origin.length > 0) continue;
    if (m.type !== "event_msg") continue;
    const p = m.payload as { type?: string; status?: string };
    if (p.type === "compaction_end" && p.status === "completed") {
      completedCompactionAt = i;
      for (let j = i - 1; j >= 0; j--) {
        const bm = closedShardMessages[j]!;
        if (bm.origin && bm.origin.length > 0) continue;
        if (
          bm.type === "event_msg" &&
          (bm.payload as { type?: string }).type === "compaction_begin"
        ) {
          completedBeginTs = bm.timestamp;
          break;
        }
      }
      break;
    }
  }

  // Locate the latest `session_update` naming a model after `completedCompactionAt`.
  let latestUpdateModel: { provider: string; modelId: string } | undefined;
  for (let i = closedShardMessages.length - 1; i > completedCompactionAt; i--) {
    const m = closedShardMessages[i]!;
    if (m.origin && m.origin.length > 0) continue;
    if (m.type === "event_msg" && (m.payload as { type?: string }).type === "session_update") {
      const up = m.payload as { provider?: string; model_id?: string };
      if (typeof up.provider === "string" && typeof up.model_id === "string") {
        latestUpdateModel = { provider: up.provider, modelId: up.model_id };
        break;
      }
    }
  }

  // Walk entries newest-first, returning the latest one whose commit record actually landed.
  for (let i = checkpoint.entries.length - 1; i >= 0; i--) {
    const entry = checkpoint.entries[i]!;
    if (entry.commitKind === "session_update") {
      if (
        latestUpdateModel &&
        entry.targetModel &&
        entry.targetModel.provider === latestUpdateModel.provider &&
        entry.targetModel.modelId === latestUpdateModel.modelId
      ) {
        return entry;
      }
      continue;
    }
    if (entry.commitKind === "compaction" && completedCompactionAt !== -1) {
      if (
        entry.compactionBeginTimestamp === undefined ||
        completedBeginTs === undefined ||
        entry.compactionBeginTimestamp === completedBeginTs
      ) {
        return entry;
      }
    }
  }

  return null;
}

/** Reads `<tracesDir>/.compaction-state/<sessionId>.json`, returning `null` if absent or invalid. */
export async function readCompactionStateCheckpoint(
  tracesDir: string,
  sessionId: string,
): Promise<CompactionRuntimeState | null> {
  const filePath = compactionStateCheckpointPath(tracesDir, sessionId);
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<PersistedCompactionStateFile>;
    if (parsed.version !== 1 || parsed.sessionId !== sessionId) return null;
    return {
      consecutiveSummarizeFailures:
        typeof parsed.consecutive_summarize_failures === "number"
          ? parsed.consecutive_summarize_failures
          : 0,
      ...(parsed.last_summarize_error_code !== undefined
        ? { lastSummarizeErrorCode: parsed.last_summarize_error_code }
        : {}),
      consecutiveFatalRotations:
        typeof parsed.consecutive_fatal_rotations === "number"
          ? parsed.consecutive_fatal_rotations
          : 0,
      noReclaimArmed: parsed.no_reclaim_armed === true,
      ...(typeof parsed.no_reclaim_floor === "number"
        ? { noReclaimFloor: parsed.no_reclaim_floor }
        : {}),
      ...(typeof parsed.config_digest === "string" ? { configDigest: parsed.config_digest } : {}),
    };
  } catch {
    return null;
  }
}

/** Atomically persists `<tracesDir>/.compaction-state/<sessionId>.json`. */
export async function writeCompactionStateCheckpoint(
  tracesDir: string,
  sessionId: string,
  state: CompactionRuntimeState,
): Promise<void> {
  const filePath = compactionStateCheckpointPath(tracesDir, sessionId);
  const payload: PersistedCompactionStateFile = {
    version: 1,
    sessionId,
    consecutive_summarize_failures: state.consecutiveSummarizeFailures,
    ...(state.lastSummarizeErrorCode !== undefined
      ? { last_summarize_error_code: state.lastSummarizeErrorCode }
      : {}),
    consecutive_fatal_rotations: state.consecutiveFatalRotations,
    no_reclaim_armed: state.noReclaimArmed,
    ...(typeof state.noReclaimFloor === "number" && state.noReclaimFloor > 0
      ? { no_reclaim_floor: state.noReclaimFloor }
      : {}),
    ...(state.configDigest !== undefined ? { config_digest: state.configDigest } : {}),
    updated_at: new Date().toISOString(),
  };
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await atomicWriteFile(filePath, JSON.stringify(payload));
}

/**
 * Reconstructs circuit-breaker counters from Trace records when no sidecar state file is present
 * (e.g. after standalone single-file Trace import or truncated fork prefix).
 */
export function reconstructCompactionStateFromRecords(
  allShardRecords: readonly AmspRecord[],
): CompactionRuntimeState {
  let consecutiveSummarizeFailures = 0;
  let lastSummarizeErrorCode: CompactionRuntimeState["lastSummarizeErrorCode"];
  let consecutiveFatalRotations = 0;

  for (const msg of allShardRecords) {
    if (msg.origin && msg.origin.length > 0) continue;
    if (msg.type !== "event_msg") continue;
    const p = msg.payload as {
      type?: string;
      reason?: string;
      status?: string;
      error_code?: CompactionRuntimeState["lastSummarizeErrorCode"];
      error_message?: string;
      provider?: string;
      model_id?: string;
    };
    if (p.type === "session_update" && p.provider && p.model_id) {
      consecutiveSummarizeFailures = 0;
      consecutiveFatalRotations = 0;
      continue;
    }
    if (p.type === "compaction_begin" && p.reason === "manual") {
      consecutiveSummarizeFailures = 0;
      consecutiveFatalRotations = 0;
      continue;
    }
    if (p.type === "compaction_end") {
      const isAuto = p.reason === "context" || p.reason === "turns";
      if (p.status === "completed") {
        consecutiveFatalRotations = 0;
        if (p.error_code !== undefined) {
          if (isAuto && !(p.error_message ?? "").includes("circuit breaker")) {
            consecutiveSummarizeFailures += 1;
            lastSummarizeErrorCode = p.error_code;
          }
        } else {
          consecutiveSummarizeFailures = 0;
        }
      } else if (p.status === "fatal" && isAuto) {
        consecutiveFatalRotations += 1;
      }
    }
  }

  return {
    consecutiveSummarizeFailures,
    ...(lastSummarizeErrorCode !== undefined ? { lastSummarizeErrorCode } : {}),
    consecutiveFatalRotations,
    noReclaimArmed: false,
  };
}
