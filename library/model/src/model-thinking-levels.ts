/**
 * The thinking levels a configured model distinguishes, and the level each of the six generic
 * levels actually applies as on it — both MMSP's answer for the client a request to the model is
 * routed to. The models routes attach them to every row (`ModelInfo.thinking`), so each picker in
 * the Web App and the CLI offers that model's levels without a copy of MMSP's mappings.
 *
 * Every MMSP read of this kind sits in this file: the registry row's `thinking_levels` where the
 * row's client and endpoint match one (a gateway may answer differently under the same client),
 * else `thinkingLevelsFor`, which answers for any model id, a custom one included; and
 * `appliedThinkingLevelFor` for the level each generic level runs as.
 */
import * as mmsp from "@prismshadow/mmsp";
import { CLIENT_CREDENTIALS, routedClientType } from "@prismshadow/mmsp/credentials";
import { THINKING_LEVEL_NAMES } from "@prismshadow/penguin-core";
import type { ThinkingLevelName } from "@prismshadow/penguin-core";
import { sameEndpoint } from "@prismshadow/penguin-core/model-connection";

/** What MMSP says about one model's thinking levels on its routed client. */
export interface ModelThinkingLevels {
  /** Distinct effective levels, low to high; `none` only where thinking can be turned off. Empty = no thinking parameter is sent. */
  derived: ThinkingLevelName[];
  /** For each generic level, the listed level a request at it applies as. Empty when `derived` is. */
  appliesAs: Partial<Record<ThinkingLevelName, ThinkingLevelName>>;
}

/** The MMSP surface read here: a registry row's levels, and the two per-model functions. */
interface MmspThinkingApi {
  listSupportedModels(): Array<{
    model: string;
    client: string;
    base_url: string;
    thinking_levels?: string[];
  }>;
  thinkingLevelsFor(model: string, clientType: string): string[];
  appliedThinkingLevelFor(model: string, clientType: string, level: string): string | undefined;
}

const api = mmsp as unknown as Partial<MmspThinkingApi>;
const registry = api.listSupportedModels?.() ?? [];

const isLevel = (value: unknown): value is ThinkingLevelName =>
  typeof value === "string" && (THINKING_LEVEL_NAMES as readonly string[]).includes(value);

/** Levels in the generic ladder's order, each once, unknown names dropped. */
function ladder(levels: readonly unknown[]): ThinkingLevelName[] {
  return THINKING_LEVEL_NAMES.filter((level) => levels.some((l) => l === level));
}

/**
 * MMSP's thinking levels for a model on the client it is routed to. Undefined where nothing
 * routes the model, or where the installed MMSP predates per-model levels: the pickers then offer
 * the generic ladder, as they did before.
 */
export function modelThinkingLevels(
  modelId: string,
  clientType?: string,
  baseUrl?: string,
): ModelThinkingLevels | undefined {
  const client = routedClientType(modelId, clientType) ?? undefined;
  const { thinkingLevelsFor, appliedThinkingLevelFor } = api;
  if (client === undefined || !thinkingLevelsFor || !appliedThinkingLevelFor) return undefined;
  const credentials = CLIENT_CREDENTIALS[client];
  const endpoint =
    baseUrl || (credentials && process.env[credentials.baseUrlEnv]) || credentials?.defaultBaseUrl;
  const row = registry.find(
    (r) =>
      r.model === modelId &&
      r.client === client &&
      endpoint !== undefined &&
      sameEndpoint(r.base_url, endpoint),
  );
  // Both functions throw where routing fails; the client is already routed, so a throw here is
  // MMSP declining this model, and the pickers fall back to the generic ladder.
  try {
    // A registry row omits `thinking_levels` when it has none (a never-reasoning gateway row
    // whose client would send a level): a matched row answers alone, absent field = no levels.
    const derived = ladder(row ? (row.thinking_levels ?? []) : thinkingLevelsFor(modelId, client));
    const appliesAs: ModelThinkingLevels["appliesAs"] = {};
    for (const level of derived.length > 0 ? THINKING_LEVEL_NAMES : []) {
      const applied = appliedThinkingLevelFor(modelId, client, level);
      // A row whose levels differ from its client's (a gateway's) may name a level the function
      // does not: the level itself where the row lists it, and nothing rather than a guess.
      if (isLevel(applied) && derived.includes(applied)) appliesAs[level] = applied;
      else if (derived.includes(level)) appliesAs[level] = level;
    }
    return { derived, appliesAs };
  } catch {
    return undefined;
  }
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
