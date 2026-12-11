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
import { TargetIcon } from "lucide-react";

/** Mirrors core's UNLIMITED_BUDGET (kept local: the constant is not part of @prismshadow/amsp). */
export const UNLIMITED_BUDGET = -1;

/**
 * The bullseye with an arrow in it, as a UI-package path: the goal banner still draws it until
 * its own rewrite. Kit-drawn goal UI (chip, plus-menu item) takes `GoalIcon`.
 */
export const GOAL_ICON = ICONS.targetArrow;

/** Goal mode's mark on the kit: Lucide's bullseye (Lucide has no bullseye-with-arrow). */
export const GoalIcon = TargetIcon;

/** What the goal banner shows (fed from goal_* server events, or the Session's GOAL.json via GET /goal on load). */
export interface GoalBannerState {
  objective: string;
  status: "active" | "complete" | "blocked" | "budget_limited" | "aborted";
  /** Token budget; UNLIMITED_BUDGET (-1) = none. */
  budget: number;
  used: number;
  rounds: number;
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
