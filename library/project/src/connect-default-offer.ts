/**
 * Decide what a group key does before writing it. A first key can fill empty defaults.
 * A default in another group always requires confirmation. Only consider chat rows the
 * Project already had, even if a platform delivery restores a previously deleted row.
 */
import { providerInfo } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import type { DefaultModelOffer } from "@prismshadow/penguin-library-model";
import type { ModelRefDto } from "@prismshadow/penguin-library-http/model-ref";

/** What the rule reads of one write: the group, its key before and after, and the rows before. */
export interface ConnectDefaultFacts {
  provider: string;
  /** The group held a key of its own before the write. */
  hadKey: boolean;
  /** It holds one after. */
  hasKey: boolean;
  /** Whether the write itself set a group key (including replacing a stored one). */
  wroteKey?: boolean;
  /** The default before this write. */
  current: ModelRefDto | undefined;
  /** Whether the table held this group's row with that model id before the write. */
  holds: (modelId: string) => boolean;
  /** The group's first chat-eligible model id in the table before the write, when the catalog names no connectDefault. */
  firstChatModelId?: string | undefined;
}

export interface ConnectionDefaults {
  /** Open settings on first setup, or ask before switching a different group's default. */
  offer?: DefaultModelOffer;
  /** Apply this group's bundle immediately, leaving any same-group chat selection alone. */
  seedTools?: Readonly<Record<string, string>>;
}

export function connectionDefaults(facts: ConnectDefaultFacts): ConnectionDefaults {
  const { provider, current, hadKey, hasKey } = facts;
  if (!hasKey || !(facts.wroteKey ?? !hadKey)) return {};
  const group = providerInfo(provider);
  const modelId = group?.connectDefault ?? facts.firstChatModelId;
  if (modelId === undefined || !facts.holds(modelId)) return {};

  const model = { provider, modelId };
  if (current && current.provider !== provider) return { offer: { model, current } };
  if (group?.connectTools) {
    // Replacing a key must not undo a manual unbind.
    if (hadKey) return {};
    return { seedTools: group.connectTools, ...(!current ? { offer: { model } } : {}) };
  }
  return current ? {} : { offer: { model } };
}
