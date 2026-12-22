/**
 * Goal-mode logic for the chat UI (pure, unit-tested).
 *
 * Round inputs carry no goal-specific text protocol: the plugin's messages arrive as
 * ordinary user texts stamped `sender: "harness"` and render like any other user message
 * (message-item.tsx adds the origin caption). Budget input parsing mirrors the CLI's
 * `/goal:<budget>` grammar: a positive number with an optional k/m suffix; an empty input
 * means no budget (UNLIMITED_BUDGET).
 */

import { ICONS } from "@prismshadow/penguin-ui";
import type { GoalStateView } from "@prismshadow/penguin-library-session/contract";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { parseUserMessageBody } from "./user-message-body";

/** Mirrors core's UNLIMITED_BUDGET (kept local: the constant is not part of @prismshadow/amsp). */
export const UNLIMITED_BUDGET = -1;

/** The bullseye with an arrow in it: goal-mode UI (chip, plus-menu item, banner). */
export const GOAL_ICON = ICONS.targetArrow;

/** What the goal banner shows: a goal's state as `GET /goal` gives it, kept live by the goal_* server events. */
export type GoalBannerState = GoalStateView;

/** The `goal` field of a task request, as the composer sends it (the server's TaskCreateRequest.goal). */
export interface GoalRequest {
  budget: number;
  /** A persistent goal (PRFC-0032), with its time limit in seconds when it has one. */
  persistent?: true;
  timeLimit?: number;
}

/** Whether the goal is still live: running, or a persistent goal at rest. */
export function isGoalLive(goal: GoalBannerState): boolean {
  return goal.status === "active" || goal.status === "resting";
}

/**
 * The goal line once `GET /goal` has answered, on opening the stream and on each reconnect. A page
 * shows a goal that is still live, and a persistent one however it ended, since nobody may have
 * been there to see it. It may also have missed a persistent goal's last states (the server
 * restarted under it), so that answer replaces what the page holds, unless a goal event has come
 * in since the page asked (`overtaken`).
 */
export function goalOnLoad(
  shown: GoalBannerState | null,
  loaded: GoalBannerState,
  overtaken: boolean,
): GoalBannerState | null {
  if (loaded.persistent === undefined) return shown ?? (isGoalLive(loaded) ? loaded : null);
  return shown !== null && overtaken ? shown : loaded;
}

/** Whether an item is a message the person wrote, not one a schedule, an organization or the harness sent. */
function isPersonsMessage(item: ChatItem): boolean {
  if (item.kind === "user_image") return true;
  if (item.kind !== "user_text" || item.sender === "harness") return false;
  const body = parseUserMessageBody(item.text);
  return body !== null && !body.scheduled && !body.orgTrigger && !body.backgroundDone;
}

/**
 * Whether the goal line still has something to say about this conversation. A persistent goal that
 * ended says how until the person writes again. `items` is the loaded end of the transcript: when
 * all of it came after the goal's end, the goal is far behind already.
 */
export function showsGoal(goal: GoalBannerState, items: readonly ChatItem[]): boolean {
  const ended = Date.parse(goal.persistent?.endedAt ?? "");
  if (Number.isNaN(ended)) return true;
  const timed = items.flatMap((item) =>
    "atMs" in item && item.atMs !== undefined ? [{ item, atMs: item.atMs }] : [],
  );
  if (timed.length > 0 && timed[0]!.atMs > ended) return false;
  return !timed.some(({ item, atMs }) => atMs > ended && isPersonsMessage(item));
}

/**
 * Parses the goal chip's time limit input into seconds: `""` = no limit (null); hours and
 * minutes as `2h`, `45m`, `1h30m` (or a plain number of minutes); anything else, or zero, is
 * invalid (undefined — the send button stays disabled).
 */
export function parseTimeLimitInput(text: string): number | null | undefined {
  const trimmed = text.trim().toLowerCase();
  if (trimmed === "") return null;
  const m = /^(?:(\d+(?:\.\d+)?)h)?\s*(?:(\d+)m?)?$/.exec(trimmed);
  if (!m || (m[1] === undefined && m[2] === undefined)) return undefined;
  const seconds = Math.round(Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60);
  return seconds > 0 ? seconds : undefined;
}

/** A duration the way the goal line shows it: `45s`, `12m`, `1h 05m`. */
export function formatGoalDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m`;
  return `${s}s`;
}

/**
 * Parses the goal chip's budget input: `""` = no budget (UNLIMITED_BUDGET); `500k` / `2m` /
 * plain positive integers; anything else is invalid (null — the send button stays disabled).
 */
export function parseBudgetInput(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return UNLIMITED_BUDGET;
  const m = /^(\d+(?:\.\d+)?)([km])?$/i.exec(trimmed);
  if (!m) return null;
  const scale = m[2]?.toLowerCase() === "m" ? 1_000_000 : m[2]?.toLowerCase() === "k" ? 1_000 : 1;
  const value = Math.round(Number(m[1]) * scale);
  return value > 0 ? value : null;
}
