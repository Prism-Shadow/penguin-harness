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

/** Mirrors core's UNLIMITED_BUDGET (kept local: the constant is not part of @prismshadow/amsp). */
export const UNLIMITED_BUDGET = -1;

/** The bullseye with an arrow in it: goal-mode UI (chip, plus-menu item, banner). */
export const GOAL_ICON = ICONS.targetArrow;

/** What the goal banner shows (fed from goal_* server events, or the Session's GOAL.json via GET /goal on load). */
export interface GoalBannerState {
  objective: string;
  /** `resting`, `time_limited` and `cancelled` are a persistent goal's only (PRFC-0016). */
  status:
    | "active"
    | "resting"
    | "complete"
    | "blocked"
    | "budget_limited"
    | "time_limited"
    | "cancelled"
    | "aborted";
  /** Token budget; UNLIMITED_BUDGET (-1) = none. */
  budget: number;
  used: number;
  rounds: number;
  /** A persistent goal: its start and deadline (ISO; null = none), and what a rest waits for. */
  persistent?: { startedAt: string; deadline: string | null; awaiting: string[] };
}

/** The `goal` field of a task request, as the composer sends it (the server's TaskCreateRequest.goal). */
export interface GoalRequest {
  budget: number;
  /** A persistent goal (PRFC-0016), with its time limit in seconds when it has one. */
  persistent?: true;
  timeLimit?: number;
}

/** Whether the goal is still live: running, or a persistent goal at rest. */
export function isGoalLive(goal: GoalBannerState): boolean {
  return goal.status === "active" || goal.status === "resting";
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
