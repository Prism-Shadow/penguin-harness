/**
 * The thinking levels a configured model distinguishes, and the level each of the six generic
 * levels actually applies as on it — both MMSP's answer for the client a request to the model is
 * routed to. The models routes attach them to every row (`ModelInfo.thinking`), so each picker in
 * the Web App and the CLI offers that model's levels without a copy of MMSP's mappings.
 *
 * MMSP is read in one place, core's llm/thinking-registry.ts (`modelThinkingInfo`: the registry
 * row's `thinking` for a matching endpoint, else `thinkingInfo`). `none` is listed exactly where
 * it turns thinking off.
 */
import {
  OPT_IN_THINKING_CLIENTS,
  THINKING_LEVEL_NAMES,
  modelThinkingInfo,
  thinkingOptedIn,
} from "@prismshadow/penguin-core";
import type { ThinkingLevelName } from "@prismshadow/penguin-core";

/** What MMSP says about one model's thinking levels on its routed client. */
export interface ModelThinkingLevels {
  /** Distinct effective levels, low to high. Empty = no thinking parameter is sent. On a row not opted in to its opt-in client, the levels the client could send (what the model editor offers). */
  derived: ThinkingLevelName[];
  /** For each generic level, the listed level a request at it applies as. Empty when `derived` is. */
  appliesAs: Partial<Record<ThinkingLevelName, ThinkingLevelName>>;
  /** The model's own default level, one of `derived`; absent where MMSP names none. */
  defaultLevel?: ThinkingLevelName;
  /**
   * The row's client sends a level only once the row is opted in (Chat Completions), and what opts
   * it in: MMSP's registry row for its endpoint ("registry", a catalog row MMSP verified), or the
   * row's own `thinking_levels` override ("override", a row MMSP does not list).
   */
  optIn?: "registry" | "override";
  /** On an opt-in client and not opted in: no level is sent, whatever is stored. */
  withheld?: true;
}

/** Levels in the generic ladder's order, each once, unknown names dropped. */
function ladder(levels: readonly unknown[]): ThinkingLevelName[] {
  return THINKING_LEVEL_NAMES.filter((level) => levels.some((l) => l === level));
}

/**
 * MMSP's thinking levels for a model on the client it is routed to. Undefined where nothing
 * routes the model, or where the installed MMSP predates per-model levels: the pickers then offer
 * the generic ladder, as they did before. `override` is the row's stored `thinking_levels`, read
 * only for whether a row MMSP does not list is opted in to an opt-in client.
 */
export function modelThinkingLevels(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
  override?: readonly unknown[],
): ModelThinkingLevels | undefined {
  const info = modelThinkingInfo(modelId, clientType, baseUrl);
  if (info === undefined) return undefined;
  const optIn = OPT_IN_THINKING_CLIENTS.has(info.client);
  return {
    derived: info.levels,
    appliesAs: info.appliesAs,
    ...(info.default !== undefined ? { defaultLevel: info.default } : {}),
    ...(optIn ? { optIn: info.registryRow ? ("registry" as const) : ("override" as const) } : {}),
    ...(optIn && !thinkingOptedIn(modelId, info.client, override, baseUrl)
      ? { withheld: true as const }
      : {}),
  };
}

/**
 * The levels a row's pickers offer: its stored override kept to the derived levels, or the
 * derived list itself where there is no override, or fewer than two of its levels remain (a
 * connection changed under it) — one level is no choice, and the override narrows, never hides.
 */
export function offeredThinkingLevels(
  derived: readonly ThinkingLevelName[],
  override: readonly unknown[] | undefined,
): ThinkingLevelName[] {
  if (override === undefined) return [...derived];
  const kept = derived.filter((level) => override.includes(level));
  return kept.length >= 2 ? kept : [...derived];
}

/**
 * What a write stores for a requested override: the named levels in ladder order, or nothing
 * where fewer than two remain. Not narrowed to the derived levels here — the read keeps it to
 * them (offeredThinkingLevels), so a connection that changes back restores the override.
 */
export function storedThinkingOverride(
  requested: readonly unknown[] | undefined,
): ThinkingLevelName[] | undefined {
  if (requested === undefined) return undefined;
  const asked = ladder(requested);
  return asked.length >= 2 ? asked : undefined;
}

/** A stored override as read from the file: its known level names in ladder order, or absent. */
export function readThinkingOverride(value: unknown): ThinkingLevelName[] | undefined {
  return Array.isArray(value) ? storedThinkingOverride(value) : undefined;
}
