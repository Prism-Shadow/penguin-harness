/**
 * The thinking level of the chat's pickers. In a draft a pick is written to the Agent's settings
 * and becomes its default. In a conversation it belongs to the Session; until one is made the
 * picker follows the Agent. A picker lists the levels of the model it is for (`pickerLevels`).
 * `S.chat.thinkingLevelNames` names a level that is set, `thinkingLevelMenuName` one in a menu,
 * with the value it sends.
 */

/** All stored/wire levels, for display lookup (mirrors core's ThinkingLevelName). */
export const THINKING_LEVELS = ["none", "low", "medium", "high", "xhigh", "max"] as const;

/**
 * Without "none", which many models refuse; a stored one still shows. "max" is safe: MMSP takes the
 * closest effort a model has.
 */
export const SELECTABLE_THINKING_LEVELS = ["low", "medium", "high", "xhigh", "max"] as const;

/** `thinking` is absent from a server older than levels by model. */
export interface ThinkingRow {
  thinking?: {
    levels: readonly string[];
    appliesAs: Readonly<Partial<Record<string, string>>>;
    /** The model's default, else "medium" or the first level. Only preselected; Save writes it. */
    defaultLevel?: string;
  };
}

/** The row's own, low to high, or the generic ladder. */
export function pickerLevels(row: ThinkingRow | null | undefined): readonly string[] {
  return row?.thinking ? row.thinking.levels : SELECTABLE_THINKING_LEVELS;
}

/** Whether a picker is shown at all: one level, or none, is nothing to choose between. */
export function offersThinkingChoice(levels: readonly string[]): boolean {
  return levels.length >= 2;
}

/** A model that can only turn thinking off or on (`[none, one level]`): the picker reads Off / On. */
export function isOnOffLadder(levels: readonly string[]): boolean {
  return levels.length === 2 && levels[0] === "none";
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

/** The level a request at it applies as on this model. The request still carries the stored one. */
export function appliedLevel(row: ThinkingRow | null | undefined, level: string): string {
  return (level && row?.thinking?.appliesAs[level]) || level;
}

/** Off / On for an on/off pair; null for anything that is no level. */
export function pickerLevelLabel(
  names: Readonly<Record<string, string>>,
  onOff: { off: string; on: string },
  levels: readonly string[],
  level: string | null | undefined,
): string | null {
  if (level && isOnOffLadder(levels) && levels.includes(level)) {
    return level === "none" ? onOff.off : onOff.on;
  }
  return thinkingLevelLabel(names, level);
}

/**
 * The level a new Session would start with: the Agent's, the Project's default, the model's, else
 * none. The same chain as core's `configuredThinkingLevel`; keep them in step.
 */
export function effectiveThinkingLevel(
  agentLevel: string,
  projectDefault: string | undefined,
  row?: ThinkingRow | null,
): string {
  return agentLevel || projectDefault || row?.thinking?.defaultLevel || "";
}

/**
 * The name of a level that is set, "none" included; null for anything else, so that no raw value
 * shows.
 */
export function thinkingLevelLabel(
  names: Readonly<Record<string, string>>,
  level: string | null | undefined,
): string | null {
  return level && (THINKING_LEVELS as readonly string[]).includes(level)
    ? (names[level] ?? level)
    : null;
}

/** The Session's own level once one was picked (it outlives a reload), else the Agent's. */
export function sessionThinkingLevel(pinned: string, agentLevel: string): string {
  return pinned || agentLevel;
}

/** What the switch guard reads of a transcript's items. */
export interface ThinkingSwitchItem {
  kind: string;
  running?: boolean;
  status?: string;
}

/**
 * The housekeeping rows a transcript ends in, and whether they open a new context with nothing said
 * in it yet: a compaction completed, or a model switch. `before` counts the items ahead of them.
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
 * Whether a change of level would cost the prompt cache: some providers put the level at the very
 * front of the prompt, so the whole history is billed again. Not on an empty transcript, nor right
 * after a compaction or a model switch.
 */
export function prefixCacheAtRisk(items: ReadonlyArray<ThinkingSwitchItem>): boolean {
  const { compacted, before } = trailingCompaction(items);
  // Nothing but (at most) housekeeping rows: no billable history to protect.
  return before > 0 && !compacted;
}

/**
 * Whether a pick is asked about first. The level already shown never is; an unknown one is, as a
 * needless question costs a click and a lost cache costs money.
 */
export function needsThinkingSwitchConfirm(
  items: ReadonlyArray<ThinkingSwitchItem>,
  currentLevel: string,
  nextLevel: string,
): boolean {
  if (currentLevel !== "" && nextLevel === currentLevel) return false;
  return prefixCacheAtRisk(items);
}

/** Taken when "compact, then switch" is chosen, to tell that compaction from earlier ones. */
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
 * "Compact, then switch", held while the compaction runs: `POST /compact` only starts it, and a
 * level applied meanwhile would ride on a queued message and lose the very cache it is to shrink.
 */
export type StagedThinkingSwitch =
  /** The dialog is open on this pick. */
  | { phase: "ask"; level: string }
  /** A compaction was started; the pick lands when it settles (see compactionSettledSince). */
  | { phase: "compacting"; level: string; baseline: CompactionTally }
  /** The compaction never started (the server refused it): release the pick on the next pass. */
  | { phase: "settle"; level: string };

/**
 * How the compaction since the tally ended. Counted, not matched by id: ids start anew when the
 * stream reconnects.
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

/** What to do with a held pick. It is applied however the compaction ended; the notice says how. */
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
