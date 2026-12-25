/**
 * Where an open conversation runs, at the start of the row under the message box (the kit's
 * `PromptInputDetails`). The home's pickers (draft-view.tsx) are fixed once a Session starts, so
 * here each leads to what it names: the Agent to its page, the Workspace's folder to its files.
 */
import { useContext } from "react";
import { AgentAvatar, Button, Skeleton } from "@prismshadow/penguin-kit";
import { FolderIcon } from "lucide-react";
import {
  CompanyContext,
  S,
  agentDisplayName,
  cachedMachineAgents,
  isTempWorkspace,
  machineForSession,
  machineLink,
  useAgentAvatarSrc,
  useMachines,
  useSessionsBase,
} from "@prismshadow/penguin-web/internal";
import type { AgentSummary, SessionInfo } from "@prismshadow/penguin-server/api";

import { openPanel } from "../../dock";
import { DetailTip } from "./detail-tip";
import { MachineFact } from "./machine-fact";

export function SessionDetails({
  session,
  agent,
  agentsComing,
  onOpenAgent,
}: {
  session: SessionInfo;
  agent: AgentSummary | undefined;
  /** The Agents are being read: the name may still come. */
  agentsComing: boolean;
  onOpenAgent: () => void;
}) {
  const { machineLabels } = useSessionsBase();
  const machines = useMachines();
  const avatarSrc = useAgentAvatarSrc();
  const machineId = machineForSession(session.sessionId);
  // A machine's own Agent is not in this server's list: it has the name it was last seen with.
  // An Agent nobody can name has no place here, and never its id: the details card has that.
  const known =
    agent ??
    (machineId === null ? [] : cachedMachineAgents(session.projectId, machineId)).find(
      (a) => a.agentId === session.agentId,
    );
  // In an organization it is the employee, whom the sidebar names before the Agents are read.
  const company = useContext(CompanyContext);
  const ours = session.orgId !== undefined && session.orgId === company?.currentOrg?.orgId;
  const employee = ours
    ? company?.orgChart?.employees.find((e) => e.agentId === session.agentId)
    : undefined;
  const agentName = employee?.name ?? (known ? agentDisplayName(known) : null);
  const path = session.workspace.trim();
  const folder = isTempWorkspace(path)
    ? S.chat.workspaceAuto
    : (path.split(/[\\/]/).filter(Boolean).at(-1) ?? path);
  const named = (
    <>
      <AgentAvatar id={session.agentId} src={avatarSrc(session.agentId, machineId)} size={16} />
      {agentName === null ? (
        // As wide as "General Agent", so the folder beside it stays where it is for most.
        <Skeleton className="h-3 w-19" />
      ) : (
        <span data-leave="2" className="max-w-40 truncate">
          {agentName}
        </span>
      )}
    </>
  );
  return (
    <>
      {agentName !== null ? (
        <DetailTip name={agentName} {...(agent ? { does: S.commandPalette.openAgentPage } : {})}>
          {agent ? (
            <Button
              type="button"
              variant="ghost"
              // The name starts with the words on screen, so saying them reaches it (WCAG 2.5.3).
              aria-label={`${agentName}, ${S.commandPalette.openAgentPage}`}
              onClick={onOpenAgent}
            >
              {named}
            </Button>
          ) : (
            <span>{named}</span>
          )}
        </DetailTip>
      ) : agentsComing ? (
        <span data-agent-coming="">{named}</span>
      ) : null}
      <DetailTip name={path === "" ? folder : path} mono={path !== ""}>
        <Button
          type="button"
          variant="ghost"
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
