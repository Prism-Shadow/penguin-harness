/**
 * A spawned child session's row in the parent's stream, drawn by the kit's
 * `SubagentChip`: this resolves the child's agent name from the Project's agents and sessions,
 * finds whether an approval waits anywhere in the child's subtree (so a nested approval stays
 * discoverable with the panel closed, and is announced in the row's name), and opens the
 * subagents panel focused on the child through ctx.onOpenSubagent.
 */
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
  SubagentChip,
  SubagentChipAvatar,
  SubagentChipName,
  SubagentChipTag,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@prismshadow/penguin-kit";
import { avatarInitial } from "@prismshadow/penguin-ui";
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
import type { StreamRenderContext } from "./message-stream";

/**
 * An agent's face: its picture when it has one, else its initial on the muted ground.
 * p4: kit gap — the kit has no generated agent avatar (the UI package drew one from the id), so
 * an agent without a picture shows its initial meanwhile.
 */
export function AgentFace({
  label,
  src,
  size = "sm",
  className,
}: {
  label: string;
  src?: string | undefined;
  size?: "sm" | "default" | "lg";
  className?: string;
}) {
  return (
    <Avatar size={size} {...(className !== undefined ? { className } : {})}>
      {src !== undefined && <AvatarImage src={src} alt="" />}
      <AvatarFallback>{avatarInitial(label)}</AvatarFallback>
    </Avatar>
  );
}

export function SessionSubagentChip({
  sessionId,
  model,
  running,
  ctx,
  agentId = null,
}: {
  sessionId: string;
  model: StreamModel;
  running: boolean;
  ctx: StreamRenderContext;
  /** Agent id from the spawning call's arguments (bound tool-card site); the child's own session_meta capture takes priority. */
  agentId?: string | null;
}) {
  const { agents } = useProject();
  const { sessions } = useSessions();
  const avatarSrc = useAgentAvatarSrc();
  const resolvedAgentId = model.meta?.agentId ?? agentId;
  const label =
    resolveAgentLabel({ sessionId, agentId: resolvedAgentId }, agents, sessions) ?? S.chat.subagent;
  const pending = hasPendingWithinOrigin(ctx.pendingApprovals.keys(), [...ctx.origin, sessionId]);

  const name = `${S.chat.subagent} ${label}${pending ? ` · ${S.chat.approvalWaiting}` : ""}`;
  const src =
    resolvedAgentId === null ? undefined : avatarSrc(resolvedAgentId, machineForSession(sessionId));
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <SubagentChip
            status={pending ? "waiting" : running ? "running" : "done"}
            aria-label={name}
            onClick={() => ctx.onOpenSubagent?.(sessionId, ctx.origin)}
          />
        }
      >
        <SubagentChipAvatar>
          <AgentFace label={label} src={src} className="size-4" />
        </SubagentChipAvatar>
        <SubagentChipName>{label}</SubagentChipName>
        {sessionId && <SubagentChipTag>{shortSessionId(sessionId)}</SubagentChipTag>}
      </TooltipTrigger>
      <TooltipContent>{name}</TooltipContent>
    </Tooltip>
  );
}
