/**
 * Where an open conversation runs, as the composer's floating capsules: the home's capsules
 * (draft-view.tsx), the same places, as facts — a Session's Agent, Workspace and machine are fixed
 * when it starts. The Agent and its avatar, the Workspace's folder (the whole path on hover), the
 * Files panel's toggle (it works here as on the home), and the machine with its connection. The
 * capsules keep the pickers' shape and height, so the row reads the same before and after the
 * first message; only the chevrons, which mean "you can change this", are gone.
 */
import { AgentAvatar, PromptInputPill, StatusDot } from "@prismshadow/penguin-kit";
import { FolderIcon, MonitorIcon } from "lucide-react";
import {
  S,
  agentDisplayName,
  machineForSession,
  machineLink,
  useAgentAvatarSrc,
  useMachines,
  useSessions,
} from "@prismshadow/penguin-web/internal";
import type { AgentSummary, SessionInfo } from "@prismshadow/penguin-server/api";

import { FilesPanelToggle } from "../dock-toggles";

export function SessionTray({
  session,
  agent,
}: {
  session: SessionInfo;
  agent: AgentSummary | undefined;
}) {
  const { machineLabels } = useSessions();
  const machines = useMachines();
  const avatarSrc = useAgentAvatarSrc();
  const machineId = machineForSession(session.sessionId);
  const link = machineId === null ? null : machineLink(machines.state, machines.settled, machineId);
  const machineName =
    machineId === null ? S.chat.start.thisMachine : (machineLabels.get(machineId) ?? machineId);
  const machineDot =
    machineId === null || link === "connected"
      ? "success"
      : link === "reconnecting" || link === "unknown"
        ? "pending"
        : "idle";
  const agentName = agent ? agentDisplayName(agent) : session.agentId;
  const path = session.workspace.trim();
  const folder = path === "" ? S.chat.workspaceAuto : (path.split(/[\\/]/).filter(Boolean).at(-1) ?? path);
  return (
    <>
      {/* On a narrow row (a phone) the avatar and the marks stand for the names, which stay
          for a screen reader. */}
      <PromptInputPill data-slot="session-context" className="max-w-48">
        <AgentAvatar id={session.agentId} src={avatarSrc(session.agentId, machineId)} size={16} />
        <span className="min-w-0 truncate @max-[24rem]/tray:sr-only">{agentName}</span>
      </PromptInputPill>
      <PromptInputPill
        className="max-w-56 shrink"
        {...(path !== "" && path !== folder ? { "data-tooltip": path, "data-tooltip-extra": "" } : {})}
      >
        <FolderIcon aria-hidden />
        <span className="sr-only">{S.chat.workspace}: </span>
        <span className="min-w-0 truncate">{folder}</span>
      </PromptInputPill>
      <FilesPanelToggle available={path !== ""} />
      <PromptInputPill className="max-w-48">
        <MonitorIcon aria-hidden />
        <span className="sr-only">{S.chat.start.machine}: </span>
        <span className="min-w-0 truncate @max-[26rem]/tray:sr-only">{machineName}</span>
        <StatusDot status={machineDot} className="size-1.5" />
      </PromptInputPill>
    </>
  );
}
