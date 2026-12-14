/**
 * Fork-point extraction, session forking, and honest session-branch picker builders for TUI
 * `/fork`, `/clone`, and `/tree` actions over the real PenguinHarness server API.
 */
import { toFallbackMarkdown } from "@prismshadow/a2ui";
import {
  isSessionMeta,
  isSteeredBackgroundNotice,
  isTaskBegin,
  parseBackgroundTaskDoneMessage,
  parseInPlaceModelSwitch,
  parseUserSteeringText,
  resumeTrace,
  stripConversationMarkers,
  type AmspRecord,
} from "@prismshadow/penguin-core";
import type {
  HistoryMessage,
  SessionForkRequest,
  SessionForkResponse,
  TracePosition,
} from "@prismshadow/penguin-server/api";
import {
  compareSessionActivity,
  shortSessionId,
  type MessagesResponse,
  type ServerClient,
  type SessionInfo,
} from "@prismshadow/penguin-server/cli";
import { sanitizeSingleLine } from "./screen/sanitize.js";
import type { PickerItem, PickerOptions, ScreenLocale } from "./screen/types.js";

const enc = encodeURIComponent;
const PREVIEW_MAX_CHARS = 72;
const DETAIL_MAX_CHARS = 120;

/** A completed root turn whose final assistant reply is a valid server fork boundary. */
export interface ForkPoint {
  readonly id: string;
  readonly turnNumber: number;
  readonly position: TracePosition;
  readonly userText: string;
  readonly assistantText: string;
  readonly timestamp?: string;
}

function isAssistantText(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: unknown };
  return (
    msg.type === "model_msg" &&
    p.type === "text" &&
    p.role === "assistant" &&
    typeof p.text === "string" &&
    p.text.trim() !== ""
  );
}

function isSessionUpdate(msg: AmspRecord): boolean {
  return msg.type === "event_msg" && (msg.payload as { type?: string }).type === "session_update";
}

function isTaskStartingUser(msg: AmspRecord): boolean {
  const p = msg.payload as { type?: string; role?: string; text?: unknown };
  if (msg.type !== "model_msg") return false;
  if (p.type === "image_url") return true;
  if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") return false;
  if (parseUserSteeringText(p.text) !== null) return false;
  if (isSteeredBackgroundNotice(p.text)) return false;
  return !p.text.startsWith("[context_summary]") && !p.text.startsWith("<context_summary>");
}

function isValidPosition(pos: TracePosition | undefined): pos is TracePosition {
  return (
    pos !== undefined &&
    Number.isSafeInteger(pos.fileIndex) &&
    pos.fileIndex >= 1 &&
    Number.isSafeInteger(pos.ordinal) &&
    pos.ordinal >= 0
  );
}

function truncateLine(text: string, maxChars: number): string {
  const clean = sanitizeSingleLine(text);
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
}

function extractVisibleUserPrompt(msg: AmspRecord, sessionId: string | undefined): string | null {
  const p = msg.payload as { type?: string; role?: string; text?: unknown; sender?: string };
  if (msg.type !== "model_msg") return null;
  if (p.type === "image_url") return "[image]";
  if (p.type !== "text" || p.role !== "user" || typeof p.text !== "string") return null;
  if (p.sender === "harness") return null;
  if (p.text.startsWith("[context_summary]") || p.text.startsWith("<context_summary>")) {
    return null;
  }
  if (parseInPlaceModelSwitch(p.text, sessionId) !== null) return null;
  if (parseUserSteeringText(p.text) !== null) return null;
  const bg = parseBackgroundTaskDoneMessage(p.text);
  if (bg !== null) {
    const rest = sanitizeSingleLine(bg.rest);
    return rest || null;
  }
  const stripped = sanitizeSingleLine(stripConversationMarkers(p.text));
  return stripped || sanitizeSingleLine(p.text) || null;
}

/**
 * Extracts completed root fork boundaries from `GET /api/sessions/:id/messages`.
 *
 * Mirrors the server's `forkSessionTrace` validation: each point targets the final root assistant
 * text record of a completed, resumable Task outside compaction spans, paired with the turn's
 * visible user prompt for display in `/fork`.
 */
export function extractForkPoints(messages: readonly HistoryMessage[]): ForkPoint[] {
  const shards = new Map<number, HistoryMessage[]>();
  let sessionId: string | undefined;

  for (const msg of messages) {
    if (msg.origin && msg.origin.length > 0) continue;
    const pos = msg.tracePosition;
    if (isSessionMeta(msg)) sessionId = msg.payload.session_id;
    if (!isValidPosition(pos)) continue;
    const shard = shards.get(pos.fileIndex);
    if (shard) shard.push(msg);
    else shards.set(pos.fileIndex, [msg]);
  }

  const orderedFileIndices = [...shards.keys()].sort((a, b) => a - b);
  const points: ForkPoint[] = [];
  let inCompaction = false;
  let currentTurnPrompt = "";

  for (const fileIndex of orderedFileIndices) {
    const shard = shards
      .get(fileIndex)!
      .slice()
      .sort((a, b) => {
        return a.tracePosition!.ordinal - b.tracePosition!.ordinal;
      });

    for (let i = 0; i < shard.length; i += 1) {
      const msg = shard[i]!;
      const p = msg.payload as { type?: string; text?: string };

      if (msg.type === "event_msg" && p.type === "compaction_begin") {
        inCompaction = true;
        continue;
      }
      if (msg.type === "event_msg" && p.type === "compaction_end") {
        inCompaction = false;
        continue;
      }
      if (inCompaction) continue;

      if (isTaskBegin(msg)) {
        currentTurnPrompt = "";
        continue;
      }

      if (isTaskStartingUser(msg)) {
        const prompt = extractVisibleUserPrompt(msg, sessionId);
        if (prompt !== null && (prompt !== "[image]" || currentTurnPrompt.length === 0)) {
          currentTurnPrompt = prompt;
        }
        continue;
      }

      if (!isAssistantText(msg)) continue;

      let cutIndex = i + 1;
      let completedRequest = false;
      let valid = true;

      for (let j = i + 1; j < shard.length; j += 1) {
        const next = shard[j]!;
        const np = next.payload as { type?: string; status?: string };
        if (
          isTaskStartingUser(next) ||
          isTaskBegin(next) ||
          (next.type === "event_msg" && np.type === "compaction_begin") ||
          isSessionUpdate(next)
        ) {
          break;
        }
        if (isAssistantText(next)) {
          valid = false;
          break;
        }
        cutIndex = j + 1;
        if (next.type === "event_msg" && np.type === "request_end") {
          if (np.status === "completed") {
            completedRequest = true;
          } else {
            valid = false;
            break;
          }
        }
      }

      if (!valid || !completedRequest) continue;

      const resumed = resumeTrace(shard.slice(0, cutIndex));
      if (
        resumed.contextClosed ||
        resumed.carryOver.length > 0 ||
        !resumed.history.some((record) => record === msg)
      ) {
        continue;
      }

      const position = msg.tracePosition!;
      const assistantText = sanitizeSingleLine(toFallbackMarkdown(p.text ?? ""));
      const turnNumber = points.length + 1;
      points.push({
        id: `${position.fileIndex}:${position.ordinal}`,
        turnNumber,
        position: { fileIndex: position.fileIndex, ordinal: position.ordinal },
        userText: currentTurnPrompt,
        assistantText,
        ...(typeof msg.timestamp === "string" && msg.timestamp.length > 0
          ? { timestamp: msg.timestamp }
          : {}),
      });
      currentTurnPrompt = "";
    }
  }

  return points;
}

/** Fetches the Session's raw history records (including `tracePosition`) from the server. */
export async function fetchSessionHistory(
  client: ServerClient,
  sessionId: string,
): Promise<HistoryMessage[]> {
  const res = await client.request<MessagesResponse>(
    "GET",
    `/api/sessions/${enc(sessionId)}/messages`,
  );
  return res.messages;
}

/** Forks `sessionId` at a validated server `TracePosition` via `POST /api/sessions/:id/fork`. */
export async function forkSessionAt(
  client: ServerClient,
  sessionId: string,
  position: TracePosition,
): Promise<SessionInfo> {
  const body: SessionForkRequest = { position };
  const res = await client.request<SessionForkResponse>(
    "POST",
    `/api/sessions/${enc(sessionId)}/fork`,
    body,
  );
  return res.session;
}

function formatCompactTime(iso: string | undefined): string {
  if (!iso) return "";
  const match = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  return match ? `${match[1]} ${match[2]}` : "";
}

function matchForkInitialId(points: readonly ForkPoint[], arg: string): string | undefined {
  if (points.length === 0) return undefined;
  const query = arg.trim();
  if (query.length === 0) return points.at(-1)!.id;
  const turnMatch = query.match(/^#?(\d+)$/);
  if (turnMatch) {
    const num = Number(turnMatch[1]);
    const exact = points.find((point) => point.turnNumber === num);
    if (exact) return exact.id;
  }
  const lower = query.toLowerCase();
  const matched = points.find(
    (point) =>
      point.userText.toLowerCase().includes(lower) ||
      point.assistantText.toLowerCase().includes(lower),
  );
  return matched?.id ?? points.at(-1)!.id;
}

/** Builds interactive picker options for `/fork` from validated server fork points. */
export function buildForkPickerOptions(
  points: readonly ForkPoint[],
  arg: string,
  locale: ScreenLocale,
): PickerOptions<ForkPoint> {
  const isZh = locale === "zh";
  const multiShard = new Set(points.map((point) => point.position.fileIndex)).size > 1;
  const items: PickerItem<ForkPoint>[] = points.map((point) => {
    const promptPreview = point.userText
      ? truncateLine(point.userText, PREVIEW_MAX_CHARS)
      : truncateLine(point.assistantText, PREVIEW_MAX_CHARS);
    const label = `#${point.turnNumber}  ${promptPreview}`;
    const time = formatCompactTime(point.timestamp);
    const shardTag = multiShard
      ? isZh
        ? `分片 ${point.position.fileIndex}`
        : `shard ${point.position.fileIndex}`
      : "";
    const descriptionParts = [shardTag, time].filter((part) => part.length > 0);
    const replyPrefix = isZh ? "回复：" : "Reply: ";
    const detail = `${replyPrefix}${truncateLine(point.assistantText, DETAIL_MAX_CHARS)}`;

    return {
      id: point.id,
      label,
      value: point,
      ...(descriptionParts.length > 0 ? { description: descriptionParts.join("  ") } : {}),
      detail,
      keywords: [
        String(point.turnNumber),
        `#${point.turnNumber}`,
        point.userText,
        point.assistantText,
      ],
    };
  });

  const initialSelectedId = matchForkInitialId(points, arg);
  return {
    title: isZh ? "从对话节点分叉" : "Fork Session",
    subtitle: isZh
      ? "选择要保留的轮次，将截至该轮回复复制为新 Session"
      : "Pick a turn to keep through its reply in a new Session",
    emptyMessage: isZh ? "当前会话没有可分叉的已完成回复。" : "No completed replies to fork.",
    items,
    ...(initialSelectedId !== undefined ? { initialSelectedId } : {}),
    searchable: true,
  };
}

function formatSessionBadge(session: SessionInfo, locale: ScreenLocale): string | undefined {
  const isZh = locale === "zh";
  const parts: string[] = [];
  if (session.status === "running") {
    parts.push(isZh ? "运行中" : "running");
  } else if (session.status === "compacting") {
    parts.push(isZh ? "压缩中" : "compacting");
  }
  if (session.archived) {
    parts.push(isZh ? "已归档" : "archived");
  }
  if (session.source && session.source !== "user") {
    parts.push(session.source);
  }
  return parts.length > 0 ? parts.join(" ") : undefined;
}

/**
 * Orders Agent Sessions honestly for `/tree`: same-workspace Sessions first (by server activity
 * order), then other workspaces (by activity order), ensuring the active Session is present.
 * Never fabricates parent-child fork edges that the server does not store.
 */
export function orderSessionBranches(
  sessions: readonly SessionInfo[],
  currentSession: SessionInfo | null,
  currentWorkspace?: string,
): SessionInfo[] {
  const byId = new Map<string, SessionInfo>();
  for (const item of sessions) byId.set(item.sessionId, item);
  if (currentSession !== null && !byId.has(currentSession.sessionId)) {
    byId.set(currentSession.sessionId, currentSession);
  }

  const targetWorkspace = currentSession?.workspace ?? currentWorkspace;
  const all = [...byId.values()];
  return all.sort((a, b) => {
    if (targetWorkspace) {
      const aSame = a.workspace === targetWorkspace ? 0 : 1;
      const bSame = b.workspace === targetWorkspace ? 0 : 1;
      if (aSame !== bSame) return aSame - bSame;
    }
    return compareSessionActivity(a, b);
  });
}

function matchTreeInitialId(
  sessions: readonly SessionInfo[],
  currentSessionId: string | null,
  arg: string,
): string | undefined {
  const query = arg.trim().toLowerCase();
  if (query.length > 0) {
    const matched = sessions.find((s) => {
      const shortId = shortSessionId(s.sessionId).toLowerCase();
      return (
        s.sessionId.toLowerCase() === query ||
        shortId === query ||
        s.sessionId.toLowerCase().includes(query) ||
        (s.title ?? "").toLowerCase().includes(query) ||
        s.workspace.toLowerCase().includes(query)
      );
    });
    if (matched) return matched.sessionId;
  }
  if (currentSessionId !== null && sessions.some((s) => s.sessionId === currentSessionId)) {
    return currentSessionId;
  }
  return sessions[0]?.sessionId;
}

/**
 * Builds interactive picker options for `/tree` over real PenguinHarness Agent Sessions.
 * Explicitly states that PenguinHarness stores forks as separate Sessions without parent links.
 */
export function buildTreePickerOptions(
  sessions: readonly SessionInfo[],
  opts: {
    readonly currentSession: SessionInfo | null;
    readonly agentId: string;
    readonly currentWorkspace?: string;
    readonly arg: string;
    readonly locale: ScreenLocale;
  },
): PickerOptions<SessionInfo> {
  const isZh = opts.locale === "zh";
  const ordered = orderSessionBranches(sessions, opts.currentSession, opts.currentWorkspace);
  const currentId = opts.currentSession?.sessionId ?? null;

  const items: PickerItem<SessionInfo>[] = ordered.map((s) => {
    const shortId = shortSessionId(s.sessionId);
    const title = sanitizeSingleLine(s.title ?? "") || (isZh ? "未命名会话" : "Untitled session");
    const badge = formatSessionBadge(s, opts.locale);
    const time = formatCompactTime(s.lastActiveAt || s.createdAt);
    const descriptionParts = [shortId, s.modelId, time].filter((part) => part.length > 0);
    const sourcePart = s.source ? `source=${s.source}` : "";
    const detailParts = [s.sessionId, sourcePart, s.workspace].filter((part) => part.length > 0);

    return {
      id: s.sessionId,
      label: title,
      value: s,
      description: descriptionParts.join("  "),
      detail: detailParts.join("  "),
      ...(badge !== undefined ? { badge } : {}),
      current: currentId !== null && s.sessionId === currentId,
      keywords: [
        s.sessionId,
        shortId,
        s.title ?? "",
        s.modelId,
        s.provider,
        s.workspace,
        s.source ?? "",
      ],
    };
  });

  const initialSelectedId = matchTreeInitialId(ordered, currentId, opts.arg);
  return {
    title: isZh ? "会话分支" : "Session Branches",
    subtitle: isZh
      ? `${opts.agentId} 的会话（分叉保存为独立 Session，服务端不记录父子关联）`
      : `Sessions for ${opts.agentId} (forks are separate Sessions; no parent links stored)`,
    emptyMessage: isZh
      ? `Agent ${opts.agentId} 还没有可切换的会话。`
      : `No Sessions found for Agent ${opts.agentId}.`,
    items,
    ...(initialSelectedId !== undefined ? { initialSelectedId } : {}),
    searchable: true,
  };
}
