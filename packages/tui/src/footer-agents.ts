/**
 * Shared authoritative subagent state and footer active-subagent projection (`projectFooterAgents`).
 *
 * Uses `Transcript.subagentRuntime` (`running: true`) and `Transcript.pendingApprovals` (keyed by
 * full child Session id) as the single source of truth for live/waiting/running status across both
 * the footer and `/tasks`. Never infers labels or prompts from ambiguous parent `run_subagent`
 * bindings, and maintains per-child incremental scan cursors so frames never re-scan history.
 */
import type { SubagentRuntimeInfo } from "@prismshadow/penguin-server/api";
import {
  shortId,
  type PendingApproval,
  type ToolCallEntry,
  type Transcript,
} from "@prismshadow/penguin-cli-runtime/transcript";
import { stripCallerAgentPreamble } from "./child-label.js";
import { formatToolSummary } from "./projection.js";
import { sanitizeSingleLine } from "./screen/sanitize.js";
import type { FooterAgent, ScreenLocale } from "./screen/types.js";
import {
  beginRootTrackingPass,
  extractChildSpeedMetrics,
  extractChildTokenMetrics,
  finishRootTrackingPass,
  isChildDecoding,
  isToolExecuting,
  isToolInFlight,
  markNoLiveSubagents,
  scanChildTranscript,
  trackChildTimingInPass,
  type ChildSpeedMetrics,
  type ChildTimingMetrics,
  type ChildTokenMetrics,
  type SubagentTaskStatus,
} from "./subagent-metrics.js";

export { isToolInFlight, type SubagentTaskStatus };

/** Authoritative read-only subagent state keyed strictly by full child Session id. */
export interface SubagentSnapshot {
  readonly sessionId: string;
  readonly subagentId: string | null;
  readonly parentSessionId?: string;
  readonly depth: number;
  readonly status: SubagentTaskStatus;
  readonly runtimeKnown: boolean;
  readonly waitingApprovals: readonly PendingApproval[];
  readonly transcript?: Transcript;
  readonly hasTranscript: boolean;
  readonly toolCount: number;
  readonly activeTools: readonly ToolCallEntry[];
  readonly activeToolCount: number;
  readonly activeTool?: ToolCallEntry;
  readonly firstUserText?: string;
  readonly timing: ChildTimingMetrics;
  readonly tokens?: ChildTokenMetrics;
  readonly speed?: ChildSpeedMetrics;
}

const EMPTY_AGENTS: readonly FooterAgent[] = [];
const EMPTY_APPROVALS: readonly PendingApproval[] = [];
const EMPTY_TOOLS: readonly ToolCallEntry[] = [];
const MAX_DETAIL_CHARS = 80;

interface FooterCache {
  readonly version: number;
  readonly locale: ScreenLocale;
  readonly result: readonly FooterAgent[];
}

const footerCaches = new WeakMap<Transcript, FooterCache>();

/** Sanitizes and clips untrusted text to a single bounded line. */
export function clipSingleLine(raw: string, maxChars = MAX_DETAIL_CHARS): string {
  const clean = sanitizeSingleLine(raw);
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

/** Formats a sanitized single-line tool descriptor (`<name> <summary>`). */
export function formatToolDescriptor(
  name: string,
  preview: string | null,
  maxChars = MAX_DETAIL_CHARS,
): string | undefined {
  const cleanName = sanitizeSingleLine(name);
  const rawSummary = formatToolSummary(name, preview);
  const cleanSummary = rawSummary ? sanitizeSingleLine(rawSummary) : "";
  const combined =
    cleanName.length > 0 && cleanSummary.length > 0
      ? `${cleanName} ${cleanSummary}`
      : cleanName || cleanSummary;
  return combined.length > 0 ? clipSingleLine(combined, maxChars) : undefined;
}

function findChildTranscript(root: Transcript, sessionId: string): Transcript | undefined {
  const direct = root.subagents.get(sessionId);
  if (direct) return direct;
  if (root.subagents.size === 0) return undefined;

  const visited = new Set<Transcript>([root]);
  const queue: Transcript[] = [...root.subagents.values()];
  for (let i = 0; i < queue.length; i += 1) {
    const node = queue[i]!;
    if (visited.has(node)) continue;
    visited.add(node);
    const match = node.subagents.get(sessionId);
    if (match) return match;
    for (const grand of node.subagents.values()) queue.push(grand);
  }
  return undefined;
}

interface IndexedChild {
  readonly transcript: Transcript;
  readonly parentSessionId?: string;
  readonly depth: number;
}

function indexSubagentTree(root: Transcript): Map<string, IndexedChild> {
  const byId = new Map<string, IndexedChild>();
  const visited = new Set<Transcript>();
  const walk = (parent: Transcript, parentSessionId: string | undefined, depth: number): void => {
    if (visited.has(parent)) return;
    visited.add(parent);
    for (const [childId, child] of parent.subagents) {
      if (!byId.has(childId)) {
        byId.set(childId, {
          transcript: child,
          ...(parentSessionId !== undefined ? { parentSessionId } : {}),
          depth,
        });
      }
      walk(child, childId, depth + 1);
    }
  };
  walk(root, root.session.sessionId, 0);
  return byId;
}

function hasAnyLiveSubagent(
  runtime: readonly SubagentRuntimeInfo[],
  pendingApprovals: ReadonlyMap<string, PendingApproval>,
): boolean {
  for (const rt of runtime) {
    if (rt.running) return true;
  }
  for (const approval of pendingApprovals.values()) {
    if (approval.origin && approval.origin.length > 0) return true;
  }
  return false;
}

function indexApprovalsBySession(
  pendingApprovals: ReadonlyMap<string, PendingApproval>,
): Map<string, PendingApproval[]> {
  const bySession = new Map<string, PendingApproval[]>();
  for (const approval of pendingApprovals.values()) {
    const origin = approval.origin;
    if (!origin || origin.length === 0) continue;
    const sessionId = origin[origin.length - 1]!;
    const bucket = bySession.get(sessionId);
    if (bucket) {
      bucket.push(approval);
    } else {
      bySession.set(sessionId, [approval]);
    }
  }
  return bySession;
}

function resolveStatus(
  rt: SubagentRuntimeInfo | undefined,
  waitingApprovals: readonly PendingApproval[],
): SubagentTaskStatus {
  if (waitingApprovals.length > 0) return "waiting";
  return rt?.running === true ? "running" : "idle";
}

/**
 * Single shared source of truth for subagent runtime status, pending approvals, and incremental
 * child activity across the footer (`liveOnly: true`) and `/tasks` (`liveOnly: false`).
 *
 * Status is derived strictly from `transcript.pendingApprovals` and `transcript.subagentRuntime`
 * keyed by full `sessionId`; historical or omitted children are always `"idle"`.
 */
export function collectSubagentSnapshots(
  transcript: Transcript,
  options: { readonly liveOnly?: boolean; readonly nowMs?: number } = {},
): SubagentSnapshot[] {
  const liveOnly = options.liveOnly === true;
  const nowMs = options.nowMs ?? Date.now();
  const runtime = transcript.subagentRuntime;
  const pendingApprovals = transcript.pendingApprovals;
  if (liveOnly && !hasAnyLiveSubagent(runtime, pendingApprovals)) {
    markNoLiveSubagents(transcript);
    return [];
  }

  const runtimeById = new Map<string, SubagentRuntimeInfo>();
  for (const rt of runtime) {
    runtimeById.set(rt.sessionId, rt);
  }
  const approvalsById = indexApprovalsBySession(pendingApprovals);
  const tree = liveOnly ? undefined : indexSubagentTree(transcript);

  const orderedIds: string[] = [];
  const seen = new Set<string>();
  const addId = (id: string): void => {
    if (seen.has(id)) return;
    seen.add(id);
    orderedIds.push(id);
  };

  if (liveOnly) {
    for (const rt of runtimeById.values()) {
      if (rt.running || approvalsById.has(rt.sessionId)) addId(rt.sessionId);
    }
    for (const id of approvalsById.keys()) addId(id);
  } else {
    for (const id of runtimeById.keys()) addId(id);
    for (const id of tree!.keys()) addId(id);
    for (const id of approvalsById.keys()) addId(id);
  }

  const pass = beginRootTrackingPass(transcript);
  const activeIds = new Set<string>();
  const out: SubagentSnapshot[] = [];
  for (const sessionId of orderedIds) {
    const rt = runtimeById.get(sessionId);
    const waitingApprovals = approvalsById.get(sessionId) ?? EMPTY_APPROVALS;
    const status = resolveStatus(rt, waitingApprovals);
    if (liveOnly && status === "idle") continue;
    if (status !== "idle") activeIds.add(sessionId);

    const childRec = liveOnly ? undefined : tree!.get(sessionId);
    const child = liveOnly ? findChildTranscript(transcript, sessionId) : childRec?.transcript;
    const scan = child ? scanChildTranscript(child) : undefined;
    const pendingToolIds =
      waitingApprovals.length > 0 ? new Set(waitingApprovals.map((a) => a.toolCallId)) : undefined;
    const activeTools =
      status !== "idle" && scan && scan.openTools.length > 0
        ? scan.openTools.filter((tool) => isToolExecuting(tool, pendingToolIds))
        : EMPTY_TOOLS;
    const activeTool = activeTools.length > 0 ? activeTools[activeTools.length - 1] : undefined;
    const decoding =
      status === "running" && scan !== undefined && isChildDecoding(scan.openNonTools, activeTools);
    const timing = trackChildTimingInPass(pass, {
      sessionId,
      status,
      child,
      scan,
      waitingApprovals,
      nowMs,
    });
    const tokens = extractChildTokenMetrics(child?.usage);
    const speed = extractChildSpeedMetrics(child?.usage, status, decoding);
    const cleanSubagentId = rt?.subagentId ? sanitizeSingleLine(rt.subagentId) : "";

    out.push({
      sessionId,
      subagentId: cleanSubagentId.length > 0 ? cleanSubagentId : null,
      ...(childRec?.parentSessionId !== undefined && childRec.depth > 0
        ? { parentSessionId: childRec.parentSessionId }
        : {}),
      depth: childRec?.depth ?? 0,
      status,
      runtimeKnown: rt !== undefined,
      waitingApprovals,
      ...(child !== undefined ? { transcript: child } : {}),
      hasTranscript: child !== undefined,
      toolCount: scan?.toolCount ?? 0,
      activeTools,
      activeToolCount: activeTools.length,
      ...(activeTool !== undefined ? { activeTool } : {}),
      ...(scan?.firstUserText !== undefined ? { firstUserText: scan.firstUserText } : {}),
      timing,
      ...(tokens !== undefined ? { tokens } : {}),
      ...(speed !== undefined ? { speed } : {}),
    });
  }
  finishRootTrackingPass(pass, activeIds);
  return out;
}

/** Passively observes live subagent mutations so elapsed/activity anchors stay warm. */
export function observeSubagentActivity(transcript: Transcript, nowMs = Date.now()): void {
  collectSubagentSnapshots(transcript, { liveOnly: true, nowMs });
}

function formatFooterLabel(
  sessionId: string,
  subagentId: string | null,
  locale: ScreenLocale,
): string {
  if (subagentId) return subagentId;
  const short = sanitizeSingleLine(shortId(sessionId)) || shortId(sessionId);
  return locale === "zh" ? `子 Agent ${short}` : `Subagent ${short}`;
}

function formatWaitingDetail(toolName: string, extraCount: number, locale: ScreenLocale): string {
  const cleanTool = sanitizeSingleLine(toolName);
  const extra = extraCount > 0 ? ` (+${extraCount})` : "";
  if (cleanTool.length > 0) {
    return clipSingleLine(
      locale === "zh" ? `等待审批：${cleanTool}${extra}` : `waiting approval: ${cleanTool}${extra}`,
    );
  }
  return locale === "zh" ? `等待审批${extra}` : `waiting approval${extra}`;
}

function formatLiveTailDetail(child: Transcript, locale: ScreenLocale): string | undefined {
  const last = child.entries[child.entries.length - 1];
  if (!last) return undefined;
  if (last.kind === "thinking" && last.streaming) {
    return locale === "zh" ? "思考中" : "thinking";
  }
  if (last.kind === "assistant_text" && last.streaming) {
    return locale === "zh" ? "回复中" : "responding";
  }
  if (last.kind === "compaction" && last.running) {
    return locale === "zh" ? "压缩中" : "compacting";
  }
  if (last.kind === "mcp_connect" && last.running) {
    return locale === "zh" ? "连接 MCP" : "connecting MCP";
  }
  if (last.kind === "reconnect" && !last.gaveUp) {
    return locale === "zh" ? "重连中" : "reconnecting";
  }
  return undefined;
}

/**
 * Projects currently active subagents (`running` or `waiting` from the shared authoritative state)
 * into footer agent summaries, even when the parent session itself is idle.
 */
export function projectFooterAgents(
  transcript: Transcript,
  locale: ScreenLocale,
  options?: { readonly nowMs?: number },
): readonly FooterAgent[] {
  const cached = footerCaches.get(transcript);
  if (
    options?.nowMs === undefined &&
    cached &&
    cached.version === transcript.version &&
    cached.locale === locale
  ) {
    return cached.result;
  }

  const nowMs = options?.nowMs ?? Date.now();
  const snapshots = collectSubagentSnapshots(transcript, { liveOnly: true, nowMs });
  const result: readonly FooterAgent[] =
    snapshots.length === 0
      ? EMPTY_AGENTS
      : snapshots.map((snap): FooterAgent => {
          const waiting = snap.status === "waiting";
          let activeToolDetail: string | undefined;
          if (!waiting && snap.activeTool) {
            const desc = formatToolDescriptor(snap.activeTool.name, snap.activeTool.preview);
            if (desc !== undefined) {
              activeToolDetail =
                snap.activeToolCount > 1
                  ? clipSingleLine(`${desc} (+${snap.activeToolCount - 1})`)
                  : desc;
            }
          }
          const task =
            snap.firstUserText !== undefined
              ? clipSingleLine(stripCallerAgentPreamble(snap.firstUserText) ?? "") || undefined
              : undefined;
          const detail = waiting
            ? formatWaitingDetail(
                snap.waitingApprovals[0]?.toolCall.payload.name ?? "",
                snap.waitingApprovals.length - 1,
                locale,
              )
            : (activeToolDetail ??
              (snap.transcript ? formatLiveTailDetail(snap.transcript, locale) : undefined) ??
              task);

          const ownTokens = snap.tokens?.totalTokens;
          const tokens = ownTokens !== undefined && ownTokens > 0 ? ownTokens : undefined;
          const startedAtMs =
            snap.timing.elapsedMs !== undefined && Number.isFinite(snap.timing.elapsedMs)
              ? nowMs - snap.timing.elapsedMs
              : undefined;

          return {
            id: snap.sessionId,
            label: formatFooterLabel(snap.sessionId, snap.subagentId, locale),
            ...(task !== undefined ? { task } : {}),
            ...(detail !== undefined ? { detail } : {}),
            ...(snap.toolCount > 0 ? { toolCount: snap.toolCount } : {}),
            ...(tokens !== undefined ? { tokens } : {}),
            ...(startedAtMs !== undefined ? { startedAtMs } : {}),
            ...(waiting ? { waiting: true } : {}),
          };
        });

  if (options?.nowMs === undefined) {
    footerCaches.set(transcript, { version: transcript.version, locale, result });
  }
  return result;
}
