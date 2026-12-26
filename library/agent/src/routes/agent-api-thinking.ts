/**
 * The thinking level an Agent API settings write stores: always a level, never "unset" — the one
 * the settings show is the one API runs send. Resolved against the model the API runs on (its
 * own, else the Project default), as the level applies there.
 */
import {
  SEED_THINKING_LEVEL,
  entryDefaultThinkingLevel,
  entryThinkingLevel,
  getModel,
} from "@prismshadow/penguin-core";
import type { ModelRef, ProjectConfig, ThinkingLevelName } from "@prismshadow/penguin-core";

export interface ApiThinkingInputs {
  /** The level the write leaves stored (the patch's, else the stored one); null = none yet. */
  level: ThinkingLevelName | null;
  /** The API's own model after the write; null = the Project default. */
  model: { provider: string; modelId: string } | null;
  /** The Agent's `model.thinking_level`, what a run without an API level would start from. */
  agentLevel: ThinkingLevelName | undefined;
}

/**
 * The level to store: the given one, else the Agent's, else the Project's new-chat default, else
 * the model's own default, else SEED_THINKING_LEVEL — as it applies on the API's model.
 */
export function apiThinkingLevel(
  config: ProjectConfig,
  inputs: ApiThinkingInputs,
): ThinkingLevelName {
  const ref: ModelRef | undefined =
    inputs.model !== null
      ? { provider: inputs.model.provider, model_id: inputs.model.modelId }
      : config.default_model;
  const entry = ref !== undefined ? getModel(config, ref) : undefined;
  const level =
    inputs.level ??
    inputs.agentLevel ??
    config.default_chat?.thinking_level ??
    (entry !== undefined ? entryDefaultThinkingLevel(config, entry) : undefined) ??
    SEED_THINKING_LEVEL;
  return entry !== undefined ? entryThinkingLevel(config, entry, level) : level;
}
