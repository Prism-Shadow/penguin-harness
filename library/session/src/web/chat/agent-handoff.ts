/**
 * Which agents `/agent` offers, and where a send goes once another agent or model is staged. The
 * blocks that say where a conversation came from are the AMSP package's.
 */
import { buildHandoffMessage, buildModelSwitchMessage } from "@prismshadow/amsp/markers";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { isConversationAgent } from "@prismshadow/penguin-web/internal";

export {
  parseBackgroundTaskDoneMessage,
  parseHandoffMessage,
  parseModelSwitchMessage,
  parseScheduledMessage,
} from "@prismshadow/amsp/markers";
export type {
  BackgroundTaskDone,
  HandoffOrigin,
  ModelSwitchOrigin,
  ScheduledOrigin,
} from "@prismshadow/amsp/markers";

/** First message of an `/agent` handoff conversation (core's `[handoff_from]` origin block). */
export const handoffMessage = buildHandoffMessage;
/** First message of a `/model` switch new conversation (core's `[model_switch_from]` origin block). */
export const modelSwitchMessage = buildModelSwitchMessage;

/**
 * The agents whose id or name holds `query`, but for the system Agent, which takes no conversation.
 */
export function filterAgents(agents: AgentSummary[], query: string): AgentSummary[] {
  const q = query.trim().toLowerCase();
  const candidates = agents.filter(isConversationAgent);
  if (!q) return candidates;
  return candidates.filter(
    (a) => a.agentId.toLowerCase().includes(q) || (a.name ?? "").toLowerCase().includes(q),
  );
}

/**
 * `handoff` opens a new conversation for that agent, `model` forks this one onto that model,
 * `blocked` is a fork that must wait.
 */
export type StagedSendRoute = "post" | "handoff" | "model" | "blocked";

/**
 * A fork reads this Session's Trace, so it can't go out while a run writes to it. A run can also
 * start from elsewhere: a queue, a schedule, another tab. The send is refused then, as a plain post
 * would go to the very Session the person was leaving. A hand-off doesn't read this Session.
 */
export function stagedSendRoute({
  handoffTarget,
  pendingModel,
  canSwitchModel,
  sessionBusy,
}: {
  /** An `/agent` handoff target is staged. */
  handoffTarget: boolean;
  /** A `/model` fork target is staged. */
  pendingModel: boolean;
  /** The host can actually perform a fork (an active session supplies onSwitchModel; the draft page does not). */
  canSwitchModel: boolean;
  /** This Session is running or compacting — its Trace is still being appended to. */
  sessionBusy: boolean;
}): StagedSendRoute {
  // The two chips are mutually exclusive by construction (picking either clears the other);
  // should they ever coexist, the handoff wins — it is the one that touches nothing here.
  if (handoffTarget) return "handoff";
  if (!pendingModel || !canSwitchModel) return "post";
  return sessionBusy ? "blocked" : "model";
}
