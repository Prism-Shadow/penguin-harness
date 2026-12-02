/**
 * In-conversation model switch (the active Session's toolbar model picker): the decisions the
 * chat page makes, kept pure so they are testable without a DOM.
 *
 * The switch is not the `/model` handoff. `/model` opens a NEW conversation on another model
 * and leaves this one as it is; this picker keeps the conversation and moves it onto the
 * picked model. Zero-turn (`empty`), freshly compacted (`compacted`), and under-threshold picks
 * send `mode: "preserve"` immediately with no confirmation dialog (`POST …/switch-model` answers
 * 200 with the updated Session and streams `session_update`). When the active context already
 * meets or exceeds the target model's compaction threshold, when a `"preserve"` attempt returns
 * `409 context_exceeds_target` (or `unsupported_preserve`), or when the user chooses the picker's
 * secondary "Compact and switch" action, the confirmation dialog opens to run `mode: "compact"`.
 */
import type {
  ModelInfo,
  ModelRefDto,
  ModelsResponse,
  SessionInfo,
  SessionStatus,
} from "@prismshadow/penguin-server/api";
import {
  ApiError,
  modelCalledKeyless,
  targetSwitchThreshold,
} from "@prismshadow/penguin-web/internal";
import { groupShape, hasConfiguredKey, sameModelRef } from "@prismshadow/penguin-web/internal-hub";
import type { ThinkingSwitchItem } from "@prismshadow/penguin-web/internal-hub";

const HOUSEKEEPING_KINDS = new Set(["compaction", "model_change", "mcp_connect"]);
const COMMITTED_TURN_KINDS = new Set([
  "assistant_text",
  "thinking",
  "tool_call",
  "subagent",
  "task_stats",
]);

/**
 * Whether the picker is disabled: the server neither starts nor queues an immediate switch from
 * the toolbar while a Task runs or a compaction is under way.
 */
export function sessionModelPickerDisabled(status: SessionStatus): boolean {
  return status === "running" || status === "compacting";
}

/**
 * What a compacting switch would do to the context, read off the loaded transcript — the dialog
 * and the toast promise that and no more:
 * - `"compact"` — there is conversation since the last compaction: `mode: "compact"` summarizes
 *   on the current model first;
 * - `"empty"` — nothing at all yet: the switch is immediate;
 * - `"compacted"` — the transcript ends in a completed compaction (or a switch before any turn
 *   had answered) with nothing said since: no compaction runs;
 * - `"handover"` — there are committed turns since the last compaction, and the current model is
 *   unavailable (not configured, or without a key on an endpoint that needs one): `mode: "compact"`
 *   hands the Trace file path over without summarizing.
 */
export type SwitchContextShape = "compact" | "empty" | "compacted" | "handover";

function hasUncompactedCompletedTurn(
  items: ReadonlyArray<ThinkingSwitchItem>,
  endExclusive: number,
): boolean {
  for (let i = endExclusive - 1; i >= 0; i--) {
    const item = items[i]!;
    if (item.kind === "compaction" && !item.running && item.status === "completed") return false;
    if (COMMITTED_TURN_KINDS.has(item.kind)) return true;
  }
  return false;
}

/**
 * Reads the shape off the transcript's end and off the configured models. A trailing completed
 * compaction always leaves the context `"compacted"`. A trailing `model_change` without a
 * completed compaction leaves `"compacted"` only when no turn had answered before it; after a
 * lossless switch with committed turns, the open context still holds those turns (`"compact"` or
 * `"handover"`).
 */
export function switchContextShape(
  items: ReadonlyArray<ThinkingSwitchItem>,
  current: ModelRefDto,
  models: Pick<ModelsResponse, "models" | "providers"> | null | undefined,
): SwitchContextShape {
  if (items.length === 0) return "empty";
  let last = items.length - 1;
  let sawCompletedCompaction = false;
  let sawModelChange = false;
  while (last >= 0 && HOUSEKEEPING_KINDS.has(items[last]!.kind)) {
    const c = items[last]!;
    if (c.kind === "compaction" && !c.running && c.status === "completed") {
      sawCompletedCompaction = true;
    } else if (c.kind === "model_change") {
      sawModelChange = true;
    }
    last--;
  }
  if (sawCompletedCompaction) return "compacted";
  if (sawModelChange && !hasUncompactedCompletedTurn(items, last + 1)) return "compacted";
  if (!models) return "compact";
  const entry = models.models.find((m) => sameModelRef(m, current));
  if (entry === undefined) return "handover";
  const keyless = modelCalledKeyless(
    {
      provider: entry.provider,
      modelId: entry.modelId,
      clientType: entry.clientType,
      baseUrl: entry.credential?.baseUrl,
    },
    groupShape(models.providers[entry.provider]),
  );
  return hasConfiguredKey(entry) || keyless ? "compact" : "handover";
}

export type ModelSwitchAskReason =
  "compact_choice" | "exceeds_target" | "context_exceeds_target" | "unsupported_preserve";

export interface ModelSwitchAsk {
  sessionId?: string;
  to: ModelRefDto;
  shape: SwitchContextShape;
  reason?: ModelSwitchAskReason;
}

export type SessionModelPickDecision =
  | { action: "preserve"; to: ModelRefDto; fallbackShape: SwitchContextShape }
  | { action: "confirm"; ask: ModelSwitchAsk };

/**
 * Decides whether a picker selection switches immediately with `mode: "preserve"` or opens the
 * confirmation dialog to run `mode: "compact"`.
 */
export function decideSessionModelPick(opts: {
  items: ReadonlyArray<ThinkingSwitchItem>;
  current: ModelRefDto;
  target: ModelRefDto;
  models: Pick<ModelsResponse, "models" | "providers"> | null | undefined;
  contextNow?: number;
  contextStale?: boolean;
  compactionLimit?: number;
  explicitCompact?: boolean;
}): SessionModelPickDecision {
  const shape = switchContextShape(opts.items, opts.current, opts.models);
  if (opts.explicitCompact) {
    return {
      action: "confirm",
      ask: { to: opts.target, shape, reason: "compact_choice" },
    };
  }
  if (shape === "empty" || shape === "compacted") {
    return { action: "preserve", to: opts.target, fallbackShape: shape };
  }
  const activeTokens = opts.contextStale ? 0 : (opts.contextNow ?? 0);
  const targetEntry: ModelInfo | undefined = opts.models?.models.find((m) =>
    sameModelRef(m, opts.target),
  );
  const threshold = targetSwitchThreshold(opts.compactionLimit, targetEntry?.contextWindow);
  if (activeTokens >= threshold) {
    return {
      action: "confirm",
      ask: { to: opts.target, shape, reason: "exceeds_target" },
    };
  }
  return { action: "preserve", to: opts.target, fallbackShape: shape };
}

/**
 * Whether a candidate model in the session picker should offer the secondary "Compact and switch"
 * action: true when the active context has uncompacted turns (`"compact"` or `"handover"`) AND a
 * primary click on that candidate would otherwise switch losslessly (`"preserve"`).
 */
export function canCompactSwitchToTarget(opts: {
  items: ReadonlyArray<ThinkingSwitchItem>;
  current: ModelRefDto;
  target: ModelRefDto;
  models: Pick<ModelsResponse, "models" | "providers"> | null | undefined;
  contextNow?: number;
  contextStale?: boolean;
  compactionLimit?: number;
}): boolean {
  if (sameModelRef(opts.target, opts.current)) return false;
  const shape = switchContextShape(opts.items, opts.current, opts.models);
  if (shape !== "compact" && shape !== "handover") return false;
  return decideSessionModelPick({ ...opts, explicitCompact: false }).action === "preserve";
}

/**
 * Whether an error from an immediate `mode: "preserve"` switch should open the confirmation
 * dialog for `mode: "compact"` instead of surfacing an error toast.
 */
export function preserveSwitchRefusalReason(
  err: unknown,
): "context_exceeds_target" | "unsupported_preserve" | null {
  if (!(err instanceof ApiError) || err.status !== 409) return null;
  if (err.code === "context_exceeds_target" || err.code === "unsupported_preserve") {
    return err.code;
  }
  return null;
}

/**
 * Whether the Session row on hand names another model than the conversation is on.
 */
export function sessionRowStale(
  contextModel: (ModelRefDto & { sessionId: string }) | null,
  row: Pick<SessionInfo, "sessionId" | "provider" | "modelId"> | null,
): boolean {
  return (
    contextModel !== null &&
    row !== null &&
    contextModel.sessionId === row.sessionId &&
    !sameModelRef(contextModel, row)
  );
}
