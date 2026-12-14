/**
 * Pure logic for the conversation-time thinking-level pickers (chat draft + active session).
 *
 * Two variants share these levels and labels, and both list only concrete levels — there is
 * no "follow config" row anywhere:
 * - Draft view: backed by the **Agent settings** (`system_config.model.thinking_level`) —
 *   shows the selected Agent's current level and writes a picked level straight through to
 *   the Agent config, so the session created on first send runs with it and it becomes the
 *   Agent's new default (switch-becomes-default).
 * - Active session: the level is a **per-turn override**. The picker's displayed value
 *   initializes to the Agent config's level and auto-follows it while the user hasn't
 *   picked (internally the "" state remains as "untouched": tasks then omit the level, so
 *   the server/core fallback applies and config edits keep taking effect); an explicit pick
 *   sticks for the session and rides on every subsequent task as `thinkingLevel`, never
 *   writing through to the Agent config.
 * Per review: the menus list the levels with short names only (no descriptions, no
 * "default" row) under a title bar naming the control. Each picker lists the levels of the model
 * it applies to (`pickerLevels`): what MMSP derives for that model's client, narrowed by the
 * row's own override — "none" among them only where the model lists it (named Minimal where it is
 * the least effort rather than thinking off, `noneIsMinimal`). A picker
 * with no model to ask offers the generic ladder, which leaves "none" out (many models cannot
 * disable thinking); a stored "none" still displays via the label table below.
 *
 * The name comes in two variants, split by surface: `S.chat.thinkingLevelNames` is the plain
 * tier name and belongs on anything DISPLAYING a settled level (trigger, tooltip, switch
 * dialog, toasts, the Project read-only row), while `S.chat.thinkingLevelMenuName` composes
 * the dropdown-row variant that also names the wire value being picked. Only zh actually
 * differs between the two — an English name already is its wire value.
 */

/** All stored/wire levels, for display lookup (mirrors core's ThinkingLevelName). */
export const THINKING_LEVELS = ["none", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * The levels the picker offers, in menu order: "none" is deliberately excluded (many models
 * don't support disabling thinking) — it can still be displayed (a stored legacy value) but
 * never picked. "max" carries no such caveat: MMSP maps every level onto the closest effort
 * the model supports and degrades silently where there is no such tier, so it is offered
 * like any other tier.
 */
export const SELECTABLE_THINKING_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;

/**
 * The thinking facts of a model row the pickers read: a structural subset of the models API's
 * `ModelInfo`, so a test needs no whole row. `thinking` is absent from a server that predates
 * per-model levels.
 */
export interface ThinkingRow {
  thinking?: {
    levels: readonly string[];
    appliesAs: Readonly<Partial<Record<string, string>>>;
    /** The model's own default level, one of `levels`. */
    defaultLevel?: string;
    /** `none` is the model's least effort, not thinking off: named Minimal, never Off. */
    noneIsMinimal?: boolean;
  };
}

/**
 * The levels a picker lists for a model row, low to high: the row's own, or the generic ladder
 * where there is no row to ask (the Agent settings page, which no model is bound to) or the row
 * carries none (a server that predates per-model levels).
 */
export function pickerLevels(row: ThinkingRow | null | undefined): readonly string[] {
  return row?.thinking ? row.thinking.levels : SELECTABLE_THINKING_LEVELS;
}

/** Whether a picker is shown at all: one level, or none, is nothing to choose between. */
export function offersThinkingChoice(levels: readonly string[]): boolean {
  return levels.length >= 2;
}

/**
 * A model that can only turn thinking off or on: the picker reads Off / On. Not where `none` is
 * the model's least effort (`noneIsMinimal`): that pair reads Minimal and the tier name.
 */
export function isOnOffLadder(
  levels: readonly string[],
  row?: ThinkingRow | null | undefined,
): boolean {
  return levels.length === 2 && levels[0] === "none" && row?.thinking?.noneIsMinimal !== true;
}

/** The tier-name table for a model row: `none` renamed Minimal where it does not turn thinking off. */
export function rowLevelNames(
  names: Readonly<Record<string, string>>,
  minimal: string,
  row: ThinkingRow | null | undefined,
): Readonly<Record<string, string>> {
  return row?.thinking?.noneIsMinimal === true ? { ...names, none: minimal } : names;
}

/**
 * The model's own default level among `levels`, else the stand-in a form with nothing stored
 * preselects (a row MMSP names no default for — a custom row opted in by its override): "medium"
 * where listed, else the first level. A preselection only; the form's Save writes it.
 */
export function modelDefaultLevel(
  row: ThinkingRow | null | undefined,
  levels: readonly string[],
): string {
  const named = row?.thinking?.defaultLevel;
  if (named !== undefined && levels.includes(named)) return named;
  return levels.includes("medium") ? "medium" : (levels[0] ?? "");
}

/**
 * The level a stored level displays as on a model row: the level a request at it actually
 * applies as there. The request itself still carries the stored level; only the display moves.
 * Itself where the row says nothing (no row, an older server, "" = nothing stored).
 */
export function appliedLevel(row: ThinkingRow | null | undefined, level: string): string {
  return (level && row?.thinking?.appliesAs[level]) || level;
}

/**
 * The display name of a level on a picker listing `levels`: Off / On for an on/off pair, else
 * the plain tier name, `none` as `onOff.minimal` where the row says it is the least effort (null
 * for anything that is not a level, as thinkingLevelLabel).
 */
export function pickerLevelLabel(
  names: Readonly<Record<string, string>>,
  onOff: { off: string; on: string; minimal: string },
  levels: readonly string[],
  level: string | null | undefined,
  row?: ThinkingRow | null | undefined,
): string | null {
  if (level && isOnOffLadder(levels, row) && levels.includes(level)) {
    return level === "none" ? onOff.off : onOff.on;
  }
  return thinkingLevelLabel(rowLevelNames(names, onOff.minimal, row), level);
}

/**
 * Effective thinking level for the draft picker's DISPLAY — the SAME chain core resolves
 * when a Session is created (core/src/agent.ts `configuredThinkingLevel`, the single rule):
 * the Agent's explicit `model.thinking_level` > the Project's `default_chat.thinking_level`
 * > the model's own default level (`row`'s, MMSP's) > "" (nothing: no level is sent). There is
 * no built-in level — every Agent is written with one — so the last rungs answer only for a
 * config edited by hand. Keep the two sites in sync. `agentLevel` is the raw agent-config
 * value ("" = none); `projectDefault` is `default_chat.thinking_level` (undefined when the
 * Project sets none). The picker shows this effective value; picking still writes through to
 * the AGENT config only — the project default is a fallback, never overwritten by the picker.
 */
export function effectiveThinkingLevel(
  agentLevel: string,
  projectDefault: string | undefined,
  row?: ThinkingRow | null,
): string {
  return agentLevel || projectDefault || row?.thinking?.defaultLevel || "";
}

/**
 * Plain display label for a level from the localized name table (S.chat.thinkingLevelNames) —
 * the variant for surfaces that show a level already chosen, so it carries no wire-value
 * annotation; a dropdown row wraps this through `S.chat.thinkingLevelMenuName` instead.
 * Covers every stored level including "none" (so a legacy value displays sanely instead
 * of being rewritten or hidden). Returns null for anything else — including "" (an Agent
 * without an explicit override) and session_meta's "default" — so callers can render a
 * placeholder on the trigger and hide the session read-only tag instead of showing a raw
 * internal value.
 */
export function thinkingLevelLabel(
  names: Readonly<Record<string, string>>,
  level: string | null | undefined,
): string | null {
  return level && (THINKING_LEVELS as readonly string[]).includes(level)
    ? (names[level] ?? level)
    : null;
}

/**
 * The level the ACTIVE-SESSION picker displays, and the one its sends carry.
 *
 * `pinned` is the Session's own stored level (`SessionInfo.thinkingLevel`, written by the
 * picker through PATCH — durable, so it survives a reload and a second tab); "" = never
 * pinned, and the picker then auto-follows `agentLevel`, the Agent config's level, exactly
 * as a brand-new session does. A pin wins from then on: later Agent-config edits no longer
 * move a session whose level the user chose explicitly.
 */
export function sessionThinkingLevel(pinned: string, agentLevel: string): string {
  return pinned || agentLevel;
}

/**
 * Structural subset of a stream ChatItem that the mid-chat switch guard inspects: the
 * item kind plus the compaction items' outcome fields (`running`/`status` — string unions
 * on the real items, so `ChatItem[]` is assignable as-is).
 */
export interface ThinkingSwitchItem {
  kind: string;
  running?: boolean;
  status?: string;
}

/**
 * Reads the end of a transcript: the trailing run of housekeeping rows — compaction banners,
 * the model-change marker of a model switch, and the MCP connect row of a context whose
 * servers had to be connected again. `compacted` says the context in effect is a new one with
 * nothing said on it yet: a compaction in that run completed (a failed retry after it changed
 * nothing), or a model switch opened it — a switch away from a context that had not answered
 * runs no compaction and leaves the marker alone. A compaction that failed or is still running
 * leaves the old context in effect. `before` counts the items ahead of the run.
 */
export function trailingCompaction(items: ReadonlyArray<ThinkingSwitchItem>): {
  compacted: boolean;
  before: number;
} {
  let last = items.length - 1;
  let compacted = false;
  while (last >= 0 && ["compaction", "model_change", "mcp_connect"].includes(items[last]!.kind)) {
    const c = items[last]!;
    if (c.kind === "model_change") compacted = true;
    if (c.kind === "compaction" && !c.running && c.status === "completed") compacted = true;
    last--;
  }
  return { compacted, before: last + 1 };
}

/**
 * Whether the loaded transcript indicates provider-side history whose prefix cache a
 * thinking-level change would invalidate (issue #310): some providers implement the
 * thinking level as a prompt prefix injected at the very FRONT of the chat template, so
 * changing it mid-conversation re-bills the entire history as uncached input on the next
 * request.
 *
 * - An empty transcript (brand-new session, nothing sent yet) is free to switch.
 * - Items only need to be the LIVE TAIL window (stream model): a non-empty session always
 *   has a non-empty tail, and the trailing-compaction check below only looks at the tail.
 * - A transcript that ENDS in a settled successful compaction is also free to switch: the
 *   provider context was just rewritten to a short summary, so the user who followed the
 *   "compact first, then switch" advice is not warned a second time. So is one that ends in a
 *   model switch: the context that switch opened has not been sent yet (see
 *   `trailingCompaction` for what counts).
 */
export function prefixCacheAtRisk(items: ReadonlyArray<ThinkingSwitchItem>): boolean {
  const { compacted, before } = trailingCompaction(items);
  // Nothing but (at most) housekeeping rows: no billable history to protect.
  return before > 0 && !compacted;
}

/**
 * Gate for the ACTIVE-SESSION picker's pick (the draft picker never confirms — there is no
 * session, so no provider cache yet): true = stage the pick behind the confirm dialog
 * instead of applying it.
 *
 * `currentLevel` is the level the picker currently DISPLAYS (the user's session pick, else
 * the Agent config's level; "" = unknown — config unset or still loading). Re-picking the
 * displayed level changes nothing provider-visible (it merely pins the level for the
 * session), so it never confirms; an unknown current level confirms whenever history is at
 * risk — a needless dialog costs one click, a silently invalidated prefix cache costs real
 * money.
 */
export function needsThinkingSwitchConfirm(
  items: ReadonlyArray<ThinkingSwitchItem>,
  currentLevel: string,
  nextLevel: string,
): boolean {
  if (currentLevel !== "" && nextLevel === currentLevel) return false;
  return prefixCacheAtRisk(items);
}

/**
 * Settled compaction attempts visible in the transcript, and how many of them completed.
 * Snapshotted when the user picks "compact, then switch" so the wait below can tell OUR
 * compaction's outcome from the ones that were already on record.
 */
export interface CompactionTally {
  settled: number;
  completed: number;
}

/** Counts settled (not still running) compaction items and the completed subset. */
export function compactionTally(items: ReadonlyArray<ThinkingSwitchItem>): CompactionTally {
  let settled = 0;
  let completed = 0;
  for (const item of items) {
    if (item.kind !== "compaction" || item.running === true) continue;
    settled++;
    if (item.status === "completed") completed++;
  }
  return { settled, completed };
}

/**
 * The dialog's "compact, then switch" choice, held while the compaction runs.
 *
 * `POST /compact` answers **202** — it only starts the compaction, whose outcome arrives
 * later over the stream — so the pick cannot be applied on the request promise. It is held
 * here until compactionSettledSince below reports the compaction over.
 *
 * The pick is applied either way once that happens (a failed compaction is reported, not
 * silently swallowed): holding it is about ORDER, not about a veto — a level applied while
 * the compaction is still running would ride on anything sent in between (a queued
 * follow-up auto-starts the moment the session goes idle) and invalidate the very cache
 * the compaction is there to shrink.
 */
export type StagedThinkingSwitch =
  /** The dialog is open on this pick. */
  | { phase: "ask"; level: string }
  /** A compaction was started; the pick lands when it settles (see compactionSettledSince). */
  | { phase: "compacting"; level: string; baseline: CompactionTally }
  /** The compaction never started (the server refused it): release the pick on the next pass. */
  | { phase: "settle"; level: string };

/**
 * Whether a compaction has finished since the tally was taken, and how it ended:
 * - `"completed"` — one completed: the provider context is now the short summary. Reported
 *   even if items were appended after it (a queued follow-up may have started), because the
 *   compaction the user asked for did happen.
 * - `"failed"` — one settled without completing (failed / aborted): the old context is still
 *   in effect, and the caller says so while still applying the pick.
 * - `"pending"` — nothing has settled yet, keep waiting.
 *
 * Counting rather than matching item ids keeps this correct across a stream reconnect
 * (history is rebuilt and ids restart); the worst case is a stalled `"pending"`.
 */
export function compactionSettledSince(
  items: ReadonlyArray<ThinkingSwitchItem>,
  baseline: CompactionTally,
): "pending" | "completed" | "failed" {
  const now = compactionTally(items);
  if (now.completed > baseline.completed) return "completed";
  if (now.settled > baseline.settled) return "failed";
  return "pending";
}

/**
 * What the page owes a staged switch right now — the whole decision, so the rule stays
 * testable instead of living in an effect:
 * - `"wait"` — the dialog is still open, or the compaction is still running.
 * - `"apply"` with a notice — release the pick. **The pick is applied whichever way the
 *   compaction ended**: a failed one only means the context was not rewritten (so the
 *   switch does cost cache hits), never that the user's choice is dropped.
 *   - `"compacted"`: the compaction completed, the cheap path worked out;
 *   - `"compaction-failed"`: it ended without completing — say so alongside the switch;
 *   - `"none"`: it never started (the server refused it and already said why).
 */
export type HeldThinkingSwitch =
  | { act: "wait" }
  | { act: "apply"; level: string; notice: "compacted" | "compaction-failed" | "none" };

export function heldThinkingSwitch(
  staged: StagedThinkingSwitch,
  items: ReadonlyArray<ThinkingSwitchItem>,
): HeldThinkingSwitch {
  if (staged.phase === "ask") return { act: "wait" };
  if (staged.phase === "settle") return { act: "apply", level: staged.level, notice: "none" };
  const outcome = compactionSettledSince(items, staged.baseline);
  if (outcome === "pending") return { act: "wait" };
  return {
    act: "apply",
    level: staged.level,
    notice: outcome === "completed" ? "compacted" : "compaction-failed",
  };
}
