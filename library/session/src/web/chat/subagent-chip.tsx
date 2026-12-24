/**
 * A spawned child session's row in the parent's stream, drawn by the shared UI package's
 * `SubagentChip`: this resolves the child's agent name from the Project's agents and sessions,
 * reads its state (subagent-state.ts), says it in the row's name, and opens the subagents panel
 * focused on the child through ctx.onOpenSubagent.
 */
import { SubagentChip } from "@prismshadow/penguin-ui";
import {
  S,
  machineForSession,
  useAgentAvatarSrc,
  useProject,
  useSessions,
} from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";

import { resolveAgentLabel, shortSessionId } from "./agent-topology";
import type { StreamRenderContext } from "./message-stream";
import { subagentState } from "./subagent-state";

export function SessionSubagentChip({
  sessionId,
  model,
  ctx,
  agentId = null,
}: {
  sessionId: string;
  /** The child's records as loaded here; null when the history page named it only by its pointer. */
  model: StreamModel | null;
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
  const state = subagentState({ sessionId, model, origin: [...ctx.origin, sessionId] }, ctx);

  return (
    <SubagentChip
      label={label}
      name={`${S.chat.subagent} ${label}${state === "done" ? "" : ` · ${S.chat.subagentState[state]}`}`}
      avatarId={resolvedAgentId ?? sessionId}
      avatarSrc={
        resolvedAgentId === null
          ? undefined
          : avatarSrc(resolvedAgentId, machineForSession(sessionId))
      }
      {...(sessionId ? { tag: shortSessionId(sessionId) } : {})}
      state={state}
      onOpen={() => ctx.onOpenSubagent?.(sessionId, ctx.origin)}
    />
  );
}
