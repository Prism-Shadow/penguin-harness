/**
 * Whether a Trace file's context is closed, and which model its `session_update` timeline leaves
 * in force — the file-level rules every reader that resumes, measures or windows a Session
 * applies.
 *
 * - **Context closure (`closingCompaction`)**: a file's context is closed when its last
 *   `compaction_end` is `completed` and no `request_begin` follows it. Closing model switches
 *   write a completed `compaction_end` before `session_update`; lossless `"preserve"` switches
 *   append `session_update` without a closing compaction pair, keeping the shard open.
 * - **Trailing unstarted switch (`pendingModel`)**: the last `session_update` naming a model
 *   when no `request_begin` follows it (used after a closing compaction, before a post-switch
 *   request, and for pre-PRFC-0043 trailing switch compatibility).
 * - **Latest active switch (`latestUpdatedModel`)**: the last `session_update` naming a model
 *   anywhere in the shard, whether or not later requests ran on it.
 *
 * Only the main Session's records count (a Trace holds no other; a stream relays its children's
 * with an `origin`). Browser-safe: the Web App reads the same records off the same envelopes.
 */
import { isEventMessage } from "./types.js";
import type { AmspRecord, CompactionEndPayload, SessionUpdatePayload } from "./types.js";

const eventType = (msg: AmspRecord): string | undefined =>
  isEventMessage(msg) && (msg.origin?.length ?? 0) === 0
    ? (msg.payload as { type?: string }).type
    : undefined;

/**
 * The `compaction_end` that closed this file's context: its last one, when it is `completed`
 * and no `request_begin` follows it; undefined otherwise.
 */
export function closingCompaction(
  messages: readonly AmspRecord[],
): AmspRecord<CompactionEndPayload> | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    const type = eventType(msg);
    if (type === "request_begin") return undefined;
    if (type === "compaction_end") {
      const end = msg as AmspRecord<CompactionEndPayload>;
      return end.payload.status === "completed" ? end : undefined;
    }
  }
  return undefined;
}

/** The model a `session_update` names, when `msg` is one that names a model. */
export function updatedModel(msg: AmspRecord): { provider: string; model_id: string } | undefined {
  if (eventType(msg) !== "session_update") return undefined;
  const { provider, model_id } = msg.payload as SessionUpdatePayload;
  if (typeof provider !== "string" || provider === "") return undefined;
  if (typeof model_id !== "string" || model_id === "") return undefined;
  return { provider, model_id };
}

/**
 * The model a trailing `session_update` names when no `request_begin` follows it; undefined
 * otherwise.
 */
export function pendingModel(
  messages: readonly AmspRecord[],
): { provider: string; model_id: string } | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i]!;
    if (eventType(msg) === "request_begin") return undefined;
    const model = updatedModel(msg);
    if (model !== undefined) return model;
  }
  return undefined;
}

/**
 * The latest model any main-Session `session_update` in `messages` names, whether or not later
 * requests ran on it; undefined when the shard holds no model-naming `session_update`.
 */
export function latestUpdatedModel(
  messages: readonly AmspRecord[],
): { provider: string; model_id: string } | undefined {
  for (let i = messages.length - 1; i >= 0; i--) {
    const model = updatedModel(messages[i]!);
    if (model !== undefined) return model;
  }
  return undefined;
}
