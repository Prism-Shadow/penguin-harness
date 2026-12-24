/**
 * A spawned child session's row in the parent's stream, drawn by the shared UI package's
 * `SubagentChip`: this resolves the child's agent name from the Project's agents and sessions,
 * finds whether an approval waits anywhere in the child's subtree (so a nested approval stays
 * discoverable with the panel closed, and is announced in the row's name) and whether it failed or
 * was stopped, and opens the subagents panel focused on the child through ctx.onOpenSubagent.
 */
import { SubagentChip } from "@prismshadow/penguin-ui";
import {
  S,
  hasPendingWithinOrigin,
  machineForSession,
  useAgentAvatarSrc,
  useProject,
  useSessions,
} from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";

import { resolveAgentLabel, shortSessionId } from "./agent-topology";
import { subagentEnd } from "./background-work/subagent-end";
import type { StreamRenderContext } from "./message-stream";

export function SessionSubagentChip({
  sessionId,
  model,
  running,
  ctx,
  agentId = null,
}: {
  sessionId: string;
  /** The child's records as loaded here; null when the history page named it only by its pointer. */
  model: StreamModel | null;
  running: boolean;
  ctx: StreamRenderContext;
  /** Agent id from the spawning call's arguments (bound tool-card site); the child's own session_meta capture takes priority. */
  agentId?: string | null;
}) {
  const { agents } = useProject();
  const { sessions } = useSessions();
  const avatarSrc = useAgentAvatarSrc();
  const resolvedAgentId = model?.meta?.agentId ?? agentId;
  const label =
    resolveAgentLabel({ sessionId, agentId: resolvedAgentId }, agents, sessions) ?? S.chat.subagent;
  const pending = hasPendingWithinOrigin(ctx.pendingApprovals.keys(), [...ctx.origin, sessionId]);

  const end = model && !running ? subagentEnd(model) : "done";
  const ended = end === "done" ? undefined : end;
  const state = pending ? S.chat.approvalWaiting : ended && S.chat.backgroundTray.state[ended];

  return (
    <SubagentChip
      label={label}
      name={`${S.chat.subagent} ${label}${state ? ` · ${state}` : ""}`}
      avatarId={resolvedAgentId ?? sessionId}
      avatarSrc={
        resolvedAgentId === null
          ? undefined
          : avatarSrc(resolvedAgentId, machineForSession(sessionId))
      }
      {...(sessionId ? { tag: shortSessionId(sessionId) } : {})}
      running={running}
      pending={pending}
      ended={ended}
      onOpen={() => ctx.onOpenSubagent?.(sessionId, ctx.origin)}
    />
  );
}
