/**
 * Where an open conversation runs, at the start of the row under the message box (the kit's
 * `PromptInputDetails`). The home's pickers (draft-view.tsx) are fixed once a Session starts, so
 * here each leads to what it names: the Agent to its page, the Workspace's folder to its files.
 */
import { AgentAvatar, Button } from "@prismshadow/penguin-kit";
import { FolderIcon } from "lucide-react";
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

import { openPanel } from "../../dock";
import { DetailTip } from "./detail-tip";
import { MachineFact } from "./machine-fact";

export function SessionDetails({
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
  const named = (
    <>
      <AgentAvatar id={session.agentId} src={avatarSrc(session.agentId, machineId)} size={16} />
      <span data-leave="2" className="max-w-40 truncate">
        {agentName}
      </span>
    </>
  );
  return (
    <>
      <DetailTip name={agentName} {...(agent ? { does: S.commandPalette.openAgentPage } : {})}>
        {agent ? (
          <Button
            type="button"
            variant="ghost"
            data-slot="session-context"
            // The name starts with the words on screen, so saying them reaches it (WCAG 2.5.3).
            aria-label={`${agentName}, ${S.commandPalette.openAgentPage}`}
            onClick={onOpenAgent}
          >
            {named}
          </Button>
        ) : (
          <span data-slot="session-context">{named}</span>
        )}
      </DetailTip>
      <DetailTip
        name={path === "" ? folder : path}
        mono={path !== ""}
        does={S.chat.openFolderFiles}
      >
        <Button
          type="button"
          variant="ghost"
          data-slot="session-folder"
          data-shorten="5"
          aria-label={`${folder}, ${S.chat.openFolderFiles}`}
          onClick={() => openPanel("workspace")}
          className="max-w-56"
        >
          <FolderIcon aria-hidden />
          <span data-leave="6" className="min-w-0 truncate">
            {folder}
          </span>
        </Button>
      </DetailTip>
      <MachineFact
        name={
          machineId === null
            ? S.chat.start.thisMachine
            : (machineLabels.get(machineId) ?? machineId)
        }
        link={machineId === null ? null : machineLink(machines.state, machines.settled, machineId)}
      />
    </>
  );
}
