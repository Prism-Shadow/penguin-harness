/**
 * Per-child subagent metrics extraction, incremental scan caching, and clock-skew-safe live
 * activity/elapsed tracking shared by `footer-agents.ts` and `tasks.ts`.
 *
 * Strictly scoped to each child's own `Transcript` (never borrows parent or sibling totals,
 * never conflates nested grandchild tokens into a child's own counts, never fabricates speed,
 * cost, `ctx 0%`, or replay activity ages).
 */
import {
  MAX_SPEED_SAMPLES,
  type PendingApproval,
  type ToolCallEntry,
  type Transcript,
  type TranscriptEntry,
  type UsageSnapshot,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { sanitizeMultiline, sanitizeSingleLine } from "./screen/sanitize.js";

/** Truthful subagent run status (never infers success from idle). */
export type SubagentTaskStatus = "waiting" | "running" | "idle";

/** Accurate per-child cost row when explicitly provided by an authoritative source. */
export interface ChildCostData {
  readonly costUsd: number | null;
  readonly hasUncosted?: boolean;
}

/** Truthful per-child elapsed and live last-activity timing (unknowns omitted). */
export interface ChildTimingMetrics {
  readonly elapsedMs?: number;
  readonly elapsedLive: boolean;
  /** Client-clock age since the latest live child event; present only when observed live. */
  readonly lastActivityAgeMs?: number;
}

/** Per-child token and context metrics strictly scoped to this child's own requests. */
export interface ChildTokenMetrics {
  readonly totalTokens?: number;
  readonly inputTokens?: number;
  readonly outputTokens?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
  /** Child's latest non-compaction request prompt cache hit rate (`0..100`). */
  readonly cacheHitPercent?: number;
  readonly contextTokens?: number;
  readonly contextWindow?: number;
  readonly contextPercent?: number;
  readonly contextStale?: true;
  /** Tokens spent by this child's own nested descendants (tracked apart from own counts). */
  readonly nestedSubagentTokens?: number;
}

/** Per-child measured model speed snapshot, explicitly distinguishing live vs last request. */
export interface ChildSpeedMetrics {
  readonly tps?: number;
  readonly tpsEstimated?: boolean;
  /** True when `tps`/`ttftMs` reflect the last settled request rather than live decoding. */
  readonly isLast: boolean;
  readonly ttftMs?: number;
  readonly sampleCount: number;
  readonly tpsMean?: number;
  readonly tpsP10?: number;
  readonly tpsP95?: number;
}

/** Result of incremental O(1)-amortized scanning of one child `Transcript`. */
export interface ChildScanResult {
  readonly toolCount: number;
  readonly openTools: readonly ToolCallEntry[];
  readonly openNonTools: readonly TranscriptEntry[];
  readonly firstUserText?: string;
  readonly earliestTsMs?: number;
  readonly latestTsMs?: number;
  readonly hasSpan: boolean;
  readonly fingerprint: string;
}

interface ChildScanCache {
  entriesRef: readonly TranscriptEntry[];
  scannedIndex: number;
  lastEntryRef: TranscriptEntry | undefined;
  prevEntryRef: TranscriptEntry | undefined;
  toolCount: number;
  openTools: ToolCallEntry[];
  openNonTools: TranscriptEntry[];
  firstUserText: string | undefined;
  earliestTsMs: number | undefined;
  latestTsMs: number | undefined;
  hasDurationSpan: boolean;
}

interface ChildLiveState {
  childRef: Transcript | undefined;
  active: boolean;
  runAnchorLocalMs: number | undefined;
  lastFingerprint: string;
  lastActivityLocalMs: number | undefined;
}

interface RootSubagentTracker {
  initialized: boolean;
  readonly children: Map<string, ChildLiveState>;
}

const childScanCaches = new WeakMap<Transcript, ChildScanCache>();
const rootTrackers = new WeakMap<Transcript, RootSubagentTracker>();

const isPos = (v: number | undefined): v is number =>
  v !== undefined && Number.isFinite(v) && v > 0;
const isNonNeg = (v: number | undefined): v is number =>
  v !== undefined && Number.isFinite(v) && v >= 0;

/** True while a tool call has not finished and was not denied/forbidden. */
export function isToolInFlight(entry: ToolCallEntry): boolean {
  return !entry.outputComplete && entry.decision !== "deny" && entry.decision !== "forbidden";
}

/** True while a tool call is actively executing (in-flight and not blocked on approval). */
export function isToolExecuting(
  entry: ToolCallEntry,
  pendingToolIds?: ReadonlySet<string>,
): boolean {
  return (
    isToolInFlight(entry) &&
    !entry.approvalPending &&
    !(pendingToolIds !== undefined && pendingToolIds.has(entry.toolCallId))
  );
}

function isOpenNonToolEntry(entry: TranscriptEntry): boolean {
  switch (entry.kind) {
    case "thinking":
    case "assistant_text":
      return entry.streaming;
    case "compaction":
    case "mcp_connect":
      return entry.running;
    case "reconnect":
      return !entry.gaveUp;
    default:
      return false;
  }
}

function noteTimestamp(cache: ChildScanCache, ms: number | undefined): void {
  if (ms === undefined || !Number.isFinite(ms)) return;
  if (cache.earliestTsMs === undefined || ms < cache.earliestTsMs) {
    cache.earliestTsMs = ms;
  }
  if (cache.latestTsMs === undefined || ms > cache.latestTsMs) {
    cache.latestTsMs = ms;
  }
}

function noteEntryTimestamps(cache: ChildScanCache, entry: TranscriptEntry): void {
  switch (entry.kind) {
    case "user_text":
    case "user_steering":
    case "user_image":
    case "background_notice":
    case "model_switch":
    case "assistant_text":
    case "reconnect":
    case "llm_error":
    case "abort":
    case "hook":
      noteTimestamp(cache, entry.atMs);
      return;
    case "thinking":
    case "tool_call":
    case "compaction":
    case "mcp_connect":
      noteTimestamp(cache, entry.startedAtMs);
      noteTimestamp(cache, entry.completedAtMs);
      if (
        (entry.startedAtMs !== undefined &&
          Number.isFinite(entry.startedAtMs) &&
          entry.completedAtMs !== undefined &&
          Number.isFinite(entry.completedAtMs)) ||
        (entry.durationMs !== undefined && Number.isFinite(entry.durationMs))
      ) {
        cache.hasDurationSpan = true;
      }
      return;
    default:
      return;
  }
}

function summarizeTailEntry(entry: TranscriptEntry | undefined): string {
  if (!entry) return "";
  switch (entry.kind) {
    case "assistant_text":
      return `a:${entry.id}:${entry.text.length}:${entry.streaming ? 1 : 0}:${entry.atMs ?? ""}`;
    case "thinking":
      return `th:${entry.id}:${entry.text.length}:${entry.streaming ? 1 : 0}:${entry.completedAtMs ?? ""}`;
    case "tool_call":
      return `tc:${entry.id}:${entry.argumentsText.length}:${entry.outputTotalChars ?? entry.output.length}:${entry.outputStreaming ? 1 : 0}:${entry.outputComplete ? 1 : 0}:${entry.decision ?? ""}:${entry.completedAtMs ?? ""}`;
    case "compaction":
      return `cp:${entry.id}:${entry.running ? 1 : 0}:${entry.summaryText?.length ?? 0}:${entry.thinkingText?.length ?? 0}:${entry.completedAtMs ?? ""}`;
    case "mcp_connect":
      return `mc:${entry.id}:${entry.running ? 1 : 0}:${entry.completedAtMs ?? ""}`;
    case "reconnect":
      return `rc:${entry.id}:${entry.attempt}:${entry.retrying ? 1 : 0}:${entry.gaveUp ? 1 : 0}`;
    default:
      return `${entry.kind}:${entry.id}`;
  }
}

function buildChildFingerprint(
  child: Transcript,
  cache: ChildScanCache,
  usage: UsageSnapshot,
): string {
  const openToolsSig =
    cache.openTools.length > 0
      ? cache.openTools
          .map(
            (t) =>
              `${t.id}:${t.argumentsText.length}:${t.outputTotalChars ?? t.output.length}:${t.callStreaming ? 1 : 0}:${t.outputStreaming ? 1 : 0}:${t.approvalPending ? 1 : 0}`,
          )
          .join(",")
      : "";
  const openNonToolsSig =
    cache.openNonTools.length > 0
      ? cache.openNonTools.map((e) => summarizeTailEntry(e)).join(",")
      : "";
  const tailSig = summarizeTailEntry(cache.lastEntryRef);
  const ownUsageSig = `${usage.sessionTotal}:${usage.contextNow}:${usage.sessionBuckets.output}:${usage.contextStale ? 1 : 0}`;
  return `${child.entries.length}|${cache.toolCount}|${cache.latestTsMs ?? ""}|${openToolsSig}|${openNonToolsSig}|${tailSig}|${ownUsageSig}`;
}

/**
 * Incrementally scans one child `Transcript` without re-scanning settled history.
 * Re-inspects previously open tools and streaming entries before pruning them so in-place
 * completions update timestamps and fingerprints accurately.
 */
export function scanChildTranscript(child: Transcript): ChildScanResult {
  let cache = childScanCaches.get(child);
  if (!cache) {
    cache = {
      entriesRef: child.entries,
      scannedIndex: 0,
      lastEntryRef: undefined,
      prevEntryRef: undefined,
      toolCount: 0,
      openTools: [],
      openNonTools: [],
      firstUserText: undefined,
      earliestTsMs: undefined,
      latestTsMs: undefined,
      hasDurationSpan: false,
    };
    childScanCaches.set(child, cache);
  }

  const entries = child.entries;
  let start = 0;
  let reset = false;
  if (cache.entriesRef !== entries || entries.length < cache.scannedIndex) {
    reset = true;
  } else if (cache.scannedIndex === 0) {
    start = 0;
  } else if (entries[cache.scannedIndex - 1] === cache.lastEntryRef) {
    start = cache.scannedIndex;
  } else if (
    cache.scannedIndex >= 2 &&
    entries[cache.scannedIndex - 2] === cache.prevEntryRef &&
    cache.lastEntryRef?.kind !== "tool_call" &&
    cache.lastEntryRef?.kind !== "user_text"
  ) {
    start = cache.scannedIndex - 1;
  } else {
    reset = true;
  }

  if (reset) {
    cache.toolCount = 0;
    cache.openTools = [];
    cache.openNonTools = [];
    cache.firstUserText = undefined;
    cache.earliestTsMs = undefined;
    cache.latestTsMs = undefined;
    cache.hasDurationSpan = false;
  } else {
    // Capture in-place timestamp mutations on previously open tools and streaming entries.
    for (const tool of cache.openTools) {
      noteEntryTimestamps(cache, tool);
    }
    for (const entry of cache.openNonTools) {
      noteEntryTimestamps(cache, entry);
    }
    if (cache.lastEntryRef !== undefined) {
      noteEntryTimestamps(cache, cache.lastEntryRef);
    }
  }

  for (let i = start; i < entries.length; i += 1) {
    const entry = entries[i]!;
    noteEntryTimestamps(cache, entry);
    if (entry.kind === "tool_call") {
      cache.toolCount += 1;
      if (isToolInFlight(entry) && !cache.openTools.includes(entry)) {
        cache.openTools.push(entry);
      }
    } else if (
      cache.firstUserText === undefined &&
      entry.kind === "user_text" &&
      entry.sender !== "harness"
    ) {
      const clean = sanitizeMultiline(entry.text).trim();
      if (sanitizeSingleLine(clean).length > 0) cache.firstUserText = clean;
    } else if (isOpenNonToolEntry(entry) && !cache.openNonTools.includes(entry)) {
      cache.openNonTools.push(entry);
    }
  }

  cache.entriesRef = entries;
  cache.scannedIndex = entries.length;
  cache.lastEntryRef = entries.length > 0 ? entries[entries.length - 1] : undefined;
  cache.prevEntryRef = entries.length > 1 ? entries[entries.length - 2] : undefined;

  if (cache.openTools.length > 0) {
    cache.openTools = cache.openTools.filter(isToolInFlight);
  }
  if (cache.openNonTools.length > 0) {
    cache.openNonTools = cache.openNonTools.filter(isOpenNonToolEntry);
  }

  const hasSpan =
    cache.hasDurationSpan ||
    (cache.earliestTsMs !== undefined &&
      cache.latestTsMs !== undefined &&
      cache.latestTsMs > cache.earliestTsMs);

  return {
    toolCount: cache.toolCount,
    openTools: cache.openTools,
    openNonTools: cache.openNonTools,
    ...(cache.firstUserText !== undefined ? { firstUserText: cache.firstUserText } : {}),
    ...(cache.earliestTsMs !== undefined ? { earliestTsMs: cache.earliestTsMs } : {}),
    ...(cache.latestTsMs !== undefined ? { latestTsMs: cache.latestTsMs } : {}),
    hasSpan,
    fingerprint: buildChildFingerprint(child, cache, child.usage),
  };
}

/**
 * True when a running child is actively streaming model output (thinking, assistant text, or
 * tool-call arguments) rather than executing tools, waiting approval, or compacting.
 */
export function isChildDecoding(
  openNonTools: readonly TranscriptEntry[],
  activeTools: readonly ToolCallEntry[],
): boolean {
  for (const entry of openNonTools) {
    if ((entry.kind === "compaction" || entry.kind === "mcp_connect") && entry.running) {
      return false;
    }
  }
  for (const entry of openNonTools) {
    if ((entry.kind === "thinking" || entry.kind === "assistant_text") && entry.streaming) {
      return true;
    }
  }
  for (const tool of activeTools) {
    if (tool.callStreaming) return true;
  }
  return false;
}

/**
 * Extracts a child's own cumulative token and context metrics without borrowing parent/sibling
 * totals or conflating nested grandchild spend into the child's own counts.
 */
export function extractChildTokenMetrics(
  usage: UsageSnapshot | undefined,
): ChildTokenMetrics | undefined {
  if (!usage) return undefined;

  const b = usage.sessionBuckets;
  const hasBuckets = b.total > 0 || b.cacheRead > 0 || b.cacheWrite > 0 || b.output > 0;
  const hasOwnUsage =
    usage.hasMainUsage === true ||
    usage.sessionTotal > 0 ||
    hasBuckets ||
    usage.contextNow > 0 ||
    usage.contextStale ||
    usage.cacheHitPercent !== undefined;

  if (!hasOwnUsage) return undefined;

  const ownTaskTokens = Math.max(0, usage.taskTokens - usage.subagentTotal);
  const totalTokens =
    usage.sessionTotal > 0
      ? usage.sessionTotal
      : b.total > 0
        ? b.total
        : usage.hasMainUsage === true
          ? Math.max(ownTaskTokens, usage.contextNow)
          : usage.contextNow > 0
            ? usage.contextNow
            : undefined;

  const contextTokens = usage.contextNow > 0 ? usage.contextNow : undefined;
  const contextWindow = isPos(usage.contextWindow) ? usage.contextWindow : undefined;
  const contextPercent =
    contextTokens !== undefined && contextWindow !== undefined
      ? usage.contextPercent !== undefined && Number.isFinite(usage.contextPercent)
        ? Math.max(0, Math.round(usage.contextPercent))
        : Math.max(0, Math.round((contextTokens / contextWindow) * 100))
      : undefined;

  const cacheHitPercent =
    usage.cacheHitPercent !== undefined && Number.isFinite(usage.cacheHitPercent)
      ? Math.min(100, Math.max(0, usage.cacheHitPercent))
      : undefined;

  const nestedSubagentTokens = isPos(usage.subagentTotal) ? usage.subagentTotal : undefined;

  return {
    ...(totalTokens !== undefined ? { totalTokens } : {}),
    ...(hasBuckets
      ? {
          inputTokens: b.cacheRead + b.cacheWrite,
          outputTokens: b.output,
          cacheRead: b.cacheRead,
          cacheWrite: b.cacheWrite,
        }
      : {}),
    ...(cacheHitPercent !== undefined ? { cacheHitPercent } : {}),
    ...(contextTokens !== undefined ? { contextTokens } : {}),
    ...(contextWindow !== undefined ? { contextWindow } : {}),
    ...(contextPercent !== undefined ? { contextPercent } : {}),
    ...(usage.contextStale ? { contextStale: true as const } : {}),
    ...(nestedSubagentTokens !== undefined ? { nestedSubagentTokens } : {}),
  };
}

/**
 * Extracts a child's own measured model speed from `child.usage.speed`, distinguishing live
 * decoding estimates from settled/last-request measurements and hiding quantiles below `n20`.
 */
export function extractChildSpeedMetrics(
  usage: UsageSnapshot | undefined,
  status: SubagentTaskStatus,
  decoding: boolean,
): ChildSpeedMetrics | undefined {
  const speed = usage?.speed;
  if (!speed) return undefined;

  const tps = isPos(speed.tps) ? speed.tps : undefined;
  const ttftMs = isNonNeg(speed.ttftMs) ? speed.ttftMs : undefined;
  const samples = (speed.speedTrend ?? []).filter(isPos);
  const sampleCount = samples.length;

  if (tps === undefined && ttftMs === undefined && sampleCount === 0) {
    return undefined;
  }

  // `SpeedTracker` only emits `tpsEstimated: true` during live decoding (or whole-request replay);
  // settled measured decode speed (`tpsEstimated: false`), tool execution, waiting, or idle are
  // always last-request metrics.
  const isLive =
    status === "running" && decoding && (tps === undefined || speed.tpsEstimated === true);
  const isLast = !isLive;

  const tpsMean = sampleCount >= 2 && isPos(speed.tpsMean) ? speed.tpsMean : undefined;
  const showQuantiles = sampleCount >= MAX_SPEED_SAMPLES;
  const tpsP10 = showQuantiles && isPos(speed.tpsP10) ? speed.tpsP10 : undefined;
  const tpsP95 = showQuantiles && isPos(speed.tpsP95) ? speed.tpsP95 : undefined;

  return {
    ...(tps !== undefined ? { tps } : {}),
    ...(tps !== undefined && speed.tpsEstimated !== undefined
      ? { tpsEstimated: speed.tpsEstimated }
      : {}),
    isLast,
    ...(ttftMs !== undefined ? { ttftMs } : {}),
    sampleCount,
    ...(tpsMean !== undefined ? { tpsMean } : {}),
    ...(tpsP10 !== undefined && tpsP95 !== undefined ? { tpsP10, tpsP95 } : {}),
  };
}

function getOrCreateTracker(root: Transcript): {
  readonly tracker: RootSubagentTracker;
  readonly isInitialSnapshot: boolean;
} {
  let tracker = rootTrackers.get(root);
  if (!tracker) {
    tracker = { initialized: false, children: new Map() };
    rootTrackers.set(root, tracker);
  }
  const isInitialSnapshot = !tracker.initialized;
  // Clear stale child entries after a full `transcript.reset()`.
  if (
    tracker.children.size > 0 &&
    root.entries.length === 0 &&
    root.subagents.size === 0 &&
    root.subagentRuntime.length === 0 &&
    root.pendingApprovals.size === 0
  ) {
    tracker.children.clear();
  }
  return { tracker, isInitialSnapshot };
}

/** Marks all previously tracked active children inactive when no live subagents remain. */
export function markNoLiveSubagents(root: Transcript): void {
  const { tracker } = getOrCreateTracker(root);
  for (const state of tracker.children.values()) {
    if (state.active) {
      state.active = false;
      state.runAnchorLocalMs = undefined;
      state.lastActivityLocalMs = undefined;
    }
  }
  tracker.initialized = true;
}

export interface TrackChildTimingInput {
  readonly root: Transcript;
  readonly sessionId: string;
  readonly status: SubagentTaskStatus;
  readonly child: Transcript | undefined;
  readonly scan: ChildScanResult | undefined;
  readonly waitingApprovals: readonly PendingApproval[];
  readonly nowMs: number;
}

/**
 * Updates per-root live child tracking across a batch of observed subagent snapshots and returns
 * clock-skew-safe elapsed & reliable live activity age for each child.
 */
export function beginRootTrackingPass(root: Transcript): {
  readonly isInitialSnapshot: boolean;
  readonly tracker: RootSubagentTracker;
} {
  return getOrCreateTracker(root);
}

/** Updates one child's live timing state and projects its `ChildTimingMetrics`. */
export function trackChildTimingInPass(
  pass: { readonly isInitialSnapshot: boolean; readonly tracker: RootSubagentTracker },
  input: Omit<TrackChildTimingInput, "root">,
): ChildTimingMetrics {
  const { sessionId, status, child, scan, waitingApprovals, nowMs } = input;
  const isActive = status !== "idle";
  const approvalsSig =
    waitingApprovals.length > 0 ? waitingApprovals.map((a) => a.key).join(",") : "";
  const contentFingerprint = `${scan?.fingerprint ?? "none"}|w:${approvalsSig}`;

  const earliest = scan?.earliestTsMs;
  const latest = scan?.latestTsMs;
  const hasServerClock = earliest !== undefined && latest !== undefined;
  const tracedSpan = hasServerClock ? Math.max(0, latest - earliest) : undefined;

  let state = pass.tracker.children.get(sessionId);
  if (!state || state.childRef !== child) {
    const appearedLive =
      !pass.isInitialSnapshot && (child !== undefined || approvalsSig.length > 0);
    state = {
      childRef: child,
      active: isActive,
      runAnchorLocalMs: isActive && tracedSpan !== undefined ? nowMs - tracedSpan : undefined,
      lastFingerprint: contentFingerprint,
      lastActivityLocalMs: isActive && appearedLive ? nowMs : undefined,
    };
    pass.tracker.children.set(sessionId, state);
  } else {
    const changed = contentFingerprint !== state.lastFingerprint;
    if (changed) {
      state.lastFingerprint = contentFingerprint;
      if (isActive) {
        state.lastActivityLocalMs = nowMs;
      }
    }

    if (isActive) {
      if (!state.active) {
        state.active = true;
        state.runAnchorLocalMs = tracedSpan !== undefined ? nowMs - tracedSpan : undefined;
      } else if (tracedSpan !== undefined) {
        const candidateAnchor = nowMs - tracedSpan;
        if (state.runAnchorLocalMs === undefined || candidateAnchor < state.runAnchorLocalMs) {
          state.runAnchorLocalMs = candidateAnchor;
        }
      }
    } else {
      state.active = false;
      state.runAnchorLocalMs = undefined;
      state.lastActivityLocalMs = undefined;
    }
  }

  if (isActive) {
    let elapsedMs: number | undefined;
    if (state.runAnchorLocalMs !== undefined) {
      const localElapsed = Math.max(0, nowMs - state.runAnchorLocalMs);
      elapsedMs = tracedSpan !== undefined ? Math.max(tracedSpan, localElapsed) : localElapsed;
    } else if (tracedSpan !== undefined) {
      elapsedMs = tracedSpan;
    }
    const lastActivityAgeMs =
      state.lastActivityLocalMs !== undefined
        ? Math.max(0, nowMs - state.lastActivityLocalMs)
        : undefined;
    return {
      ...(elapsedMs !== undefined ? { elapsedMs } : {}),
      elapsedLive: true,
      ...(lastActivityAgeMs !== undefined ? { lastActivityAgeMs } : {}),
    };
  }

  // Idle: never tick; use settled `sessionElapsedMs` or server-proven timestamp span only.
  const settledUsageMs = child?.usage.sessionElapsedMs;
  const elapsedMs = isPos(settledUsageMs)
    ? settledUsageMs
    : scan?.hasSpan && tracedSpan !== undefined
      ? tracedSpan
      : undefined;

  return {
    ...(elapsedMs !== undefined ? { elapsedMs } : {}),
    elapsedLive: false,
  };
}

/** Finalizes a root tracking pass, deactivating children no longer in the active set. */
export function finishRootTrackingPass(
  pass: { readonly tracker: RootSubagentTracker },
  activeIds: ReadonlySet<string>,
): void {
  for (const [id, state] of pass.tracker.children) {
    if (state.active && !activeIds.has(id)) {
      state.active = false;
      state.runAnchorLocalMs = undefined;
      state.lastActivityLocalMs = undefined;
    }
  }
  pass.tracker.initialized = true;
}
