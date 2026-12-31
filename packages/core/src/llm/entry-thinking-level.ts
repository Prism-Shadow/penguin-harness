/**
 * Thinking levels resolved against one configured model row — the values the explicit writes
 * store (a new Agent's `model.thinking_level`, a new Session's pin, a model switch's re-pin), so
 * what is stored is always the level a request goes out at on that model. Resolution only: the
 * callers decide when to write, and nothing here writes.
 */
import type { ThinkingLevelName } from "../interfaces/shared.js";
import { getModel } from "../state/project-config.js";
import type { ModelEntry, ModelRef, ProjectConfig } from "../state/project-config.js";
import { providerConnectionShape, resolveEntryCredential } from "../state/model-connection.js";
import { modelDefaultThinkingLevel, thinkingLevelOnModel } from "./thinking-registry.js";

/**
 * The level a write stores where nothing else names one and no model with levels is at hand (a
 * Project without a default model, a model MMSP lists no levels for): written out like any other
 * level, so it is seen and can be changed. The one-time migration of data stored before levels
 * were written explicitly writes it too (2026-12-14-thinking-levels, what the built-in fallback
 * used to send). Never a fallback at request time: a request with nothing stored sends the
 * model's own default level, or none.
 */
export const SEED_THINKING_LEVEL: ThinkingLevelName = "medium";

/** The client and endpoint a request to this row goes out on. */
function connectionOf(
  config: ProjectConfig,
  entry: ModelEntry,
): { clientType?: string; baseUrl?: string } {
  const { clientType, baseUrl } = resolveEntryCredential(
    entry,
    providerConnectionShape(config.providers?.[entry.provider]),
  );
  return {
    ...(clientType !== undefined ? { clientType } : {}),
    ...(baseUrl !== undefined ? { baseUrl } : {}),
  };
}

/** The level a request at `level` applies as on this configured row (itself where MMSP cannot say). */
export function entryThinkingLevel(
  config: ProjectConfig,
  entry: ModelEntry,
  level: ThinkingLevelName,
): ThinkingLevelName {
  const { clientType, baseUrl } = connectionOf(config, entry);
  return thinkingLevelOnModel(level, entry.model_id, clientType, baseUrl);
}

/** The row's own default level (MMSP), or undefined where the model lists none. */
export function entryDefaultThinkingLevel(
  config: ProjectConfig,
  entry: ModelEntry,
): ThinkingLevelName | undefined {
  const { clientType, baseUrl } = connectionOf(config, entry);
  return modelDefaultThinkingLevel(entry.model_id, clientType, baseUrl);
}

/**
 * What a new Agent's `model.thinking_level` is written as: the Project's new-chat default level,
 * else its default model's own default level, else SEED_THINKING_LEVEL — each as it applies on the
 * default model, so the Agent settings show exactly what a new chat sends.
 */
export function seedThinkingLevel(config: ProjectConfig): ThinkingLevelName {
  const ref: ModelRef | undefined = config.default_model;
  const entry = ref !== undefined ? getModel(config, ref) : undefined;
  const chosen = config.default_chat?.thinking_level;
  if (entry === undefined) return chosen ?? SEED_THINKING_LEVEL;
  return entryThinkingLevel(
    config,
    entry,
    chosen ?? entryDefaultThinkingLevel(config, entry) ?? SEED_THINKING_LEVEL,
  );
}
