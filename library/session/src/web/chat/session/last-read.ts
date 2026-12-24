/**
 * What the last page read about a Project's models, an Agent's settings and a conversation's
 * usage, for the next one to start from. Every conversation is a page of its own and reads them
 * behind its first frame; what is drawn from them (the model's name and thinking level, the
 * context ring, the notice about the model's window, the cost in the header) stands in that frame
 * when it starts from here, and the read that follows corrects it.
 */
import type { ModelsResponse, UsageGroupRow } from "@prismshadow/penguin-server/api";

export interface AgentSettingsRead {
  /** The configured thinking level; "" when none is set. */
  thinkingLevel: string;
  /** The configured compaction threshold, in tokens. */
  compactionLimit: number | undefined;
}

/** Values by account and scope: one account never starts from what another one read. */
function lastRead<T>() {
  const held = new Map<string, T>();
  const keyOf = (userId: string | undefined, scope: string) => JSON.stringify([userId, scope]);
  return {
    get: (userId: string | undefined, scope: string | null): T | null =>
      scope === null ? null : (held.get(keyOf(userId, scope)) ?? null),
    set: (userId: string | undefined, scope: string, value: T): void => {
      held.set(keyOf(userId, scope), value);
    },
    forget: (userId: string | undefined, scope: string): void => {
      held.delete(keyOf(userId, scope));
    },
  };
}

/** By Project id. */
export const lastModels = lastRead<ModelsResponse>();
/** By `scopeKey(projectId, agentId, machineId)`. */
export const lastAgentSettings = lastRead<AgentSettingsRead>();
/** By Session id. */
export const lastUsage = lastRead<UsageGroupRow>();
