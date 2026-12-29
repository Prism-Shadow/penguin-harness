/**
 * A subagent's row in its parent's stream: its task, the Agent that does it, and whether an
 * approval waits anywhere under it. A press opens the Agents panel at it.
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
