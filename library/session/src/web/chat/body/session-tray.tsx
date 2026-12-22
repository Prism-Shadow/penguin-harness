/**
 * Where an open conversation runs, in the capsules over the composer. The home's pickers
 * (draft-view.tsx) are fixed once a Session starts, so here each leads to what it names: the Agent
 * to its page, the Workspace's folder to its files. The machine is named only when it is another
 * one. All of it, this machine included, is also in the header's details card.
 */
import { AgentAvatar, Button, Tooltip, TooltipContent, TooltipTrigger } from "@prismshadow/penguin-kit";
import {
  S,
  agentDisplayName,
  isTempWorkspace,
  machineForSession,
  machineLink,
  useAgentAvatarSrc,
  useMachines,
  useSessions,
} from "@prismshadow/penguin-web/internal";
import type { AgentSummary, SessionInfo } from "@prismshadow/penguin-server/api";

import { FilesPanelToggle } from "../dock-toggles";
import { MachineFact } from "./machine-fact";

export function SessionTray({
  session,
  agent,
  onOpenAgent,
}: {
  session: SessionInfo;
  agent: AgentSummary | undefined;
  onOpenAgent: () => void;
}) {
  const { machineLabels } = useSessions();
  const machines = useMachines();
  const avatarSrc = useAgentAvatarSrc();
  const machineId = machineForSession(session.sessionId);
  const agentName = agent ? agentDisplayName(agent) : session.agentId;
  const path = session.workspace.trim();
  const folder = isTempWorkspace(path)
    ? S.chat.workspaceAuto
    : (path.split(/[\\/]/).filter(Boolean).at(-1) ?? path);
  // On a narrow row (a phone) the avatar stands for the name, which stays for a screen reader.
  const named = (
    <>
      <AgentAvatar id={session.agentId} src={avatarSrc(session.agentId, machineId)} size={16} />
      <span className="min-w-0 truncate @max-[24rem]/tray:sr-only">{agentName}</span>
    </>
  );
  return (
    <>
      {agent ? (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-slot="session-context"
                // The name starts with the words on the capsule, so saying them reaches it.
                aria-label={`${agentName}, ${S.commandPalette.openAgentPage}`}
                onClick={onOpenAgent}
                className="max-w-48 min-w-0"
              />
            }
          >
            {named}
          </TooltipTrigger>
          <TooltipContent>{S.commandPalette.openAgentPage}</TooltipContent>
        </Tooltip>
      ) : (
        <span data-slot="session-context" className="max-w-48 min-w-0">
          {named}
        </span>
      )}
      <FilesPanelToggle folder={folder} path={path} />
      {machineId !== null && (
        <span className="max-w-56 min-w-0">
          <span className="sr-only">{S.chat.start.machine}: </span>
          <MachineFact
            name={machineLabels.get(machineId) ?? machineId}
            link={machineLink(machines.state, machines.settled, machineId)}
          />
        </span>
      )}
    </>
  );
}
