/**
 * A spawned child session's row in the parent's stream, drawn by the kit's `SubagentChip`. It is
 * named by its task, with the Agent that does it after it; the session's id is on its tooltip. This
 * resolves the child's agent name from the Project's agents and sessions,
 * finds whether an approval waits anywhere in the child's subtree (so a nested approval stays
 * discoverable with the panel closed, and is announced in the row's name), and opens the
 * subagents panel focused on the child through ctx.onOpenSubagent.
 */
import {
  AgentAvatar,
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipDescription,
  SubagentChipName,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { textLabel } from "@prismshadow/penguin-core/interfaces";
import {
  S,
  hasPendingWithinOrigin,
  machineForSession,
  useAgentAvatarSrc,
  useProject,
  useSessionRows,
} from "@prismshadow/penguin-web/internal";
import type { StreamModel } from "@prismshadow/penguin-web/internal";

import { resolveAgentLabel } from "./agent-topology";
import type { StreamRenderContext } from "./message-stream";
import { useSubagentRuns } from "./running-subagents";

export function SessionSubagentChip({
  sessionId,
  model,
  running,
  ctx,
  agentId = null,
  task,
}: {
  sessionId: string;
  /** The child's records as loaded here; null when the history page named it only by its pointer. */
  model: StreamModel | null;
  /** The call that started it is still open; one in the background goes on after it. */
  running: boolean;
  ctx: StreamRenderContext;
  /** Agent id from the spawning call's arguments (bound tool-card site); the child's own session_meta capture takes priority. */
  agentId?: string | null;
  /** What it was started for, in a line. */
  task?: string | undefined;
}) {
  const { agents } = useProject();
  const sessions = useSessionRows((rows) => rows.filter((s) => s.sessionId === sessionId));
  const avatarSrc = useAgentAvatarSrc();
  const resolvedAgentId = model?.meta?.agentId ?? agentId;
  const label =
    resolveAgentLabel({ sessionId, agentId: resolvedAgentId }, agents, sessions) ?? S.chat.subagent;
  const pending = hasPendingWithinOrigin(ctx.pendingApprovals.keys(), [...ctx.origin, sessionId]);

  const runs = useSubagentRuns(sessionId) || running;

  const state = pending ? S.chat.approvalWaiting : runs ? S.chat.subagentRunning : null;
  const words = task ? textLabel(task) : "";
  const name = [`${S.chat.subagent} ${label}`, words, state].filter(Boolean).join(" · ");
  const src =
    resolvedAgentId === null ? undefined : avatarSrc(resolvedAgentId, machineForSession(sessionId));
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SubagentChip
            status={pending ? "waiting" : runs ? "running" : "done"}
            aria-label={name}
            onClick={() => ctx.onOpenSubagent?.(sessionId, ctx.origin)}
          />
        }
      >
        <SubagentChipAvatar>
          <AgentAvatar id={resolvedAgentId ?? sessionId} src={src} size="sm" />
        </SubagentChipAvatar>
        <SubagentChipName>{words || label}</SubagentChipName>
        {words !== "" && <SubagentChipDescription>{label}</SubagentChipDescription>}
      </TooltipTrigger>
      <TooltipContent>{sessionId ? `${name} · ${sessionId}` : name}</TooltipContent>
    </Tooltip>
  );
}
