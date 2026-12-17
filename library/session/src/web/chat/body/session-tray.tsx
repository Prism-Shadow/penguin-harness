/**
 * The composer tray's context row in an open conversation: the home's row (draft-view.tsx), the
 * same places, read-only — a Session's Agent, Workspace and machine are fixed when it starts.
 * The Agent and its avatar, the Workspace's folder (the whole path on hover), the Files panel's
 * toggle (it works here as on the home), and at the row's end the machine with its connection.
 * Plain text in the pickers' type and height, so the row reads the same before and after the
 * first message; only the chevrons, which mean "you can change this", are gone.
 */
import { AgentAvatar, PromptInputTrayBar, StatusDot } from "@prismshadow/penguin-kit";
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

/** A read-only place in the tray: a picker's height (the bar gives its type), no chevron. */
const PLACE =
  "flex h-7 min-w-0 shrink-0 items-center gap-1.5 px-2 [&_svg]:size-3.5 [&_svg]:shrink-0";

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
    <PromptInputTrayBar data-slot="session-context" className="@container/tray">
      {/* On a narrow tray (a phone) the avatar and the marks stand for the names, which stay
          for a screen reader. */}
      <span className={PLACE}>
        <AgentAvatar id={session.agentId} src={avatarSrc(session.agentId, machineId)} size={16} />
        <span className="min-w-0 truncate @max-[24rem]/tray:sr-only">{agentName}</span>
      </span>
      <span aria-hidden className="shrink-0 px-0.5 text-xs text-muted-foreground/60">
        /
      </span>
      <span
        className={`${PLACE} max-w-56 shrink`}
        {...(path !== "" && path !== folder ? { "data-tooltip": path, "data-tooltip-extra": "" } : {})}
      >
        <FolderIcon aria-hidden />
        <span className="sr-only">{S.chat.workspace}: </span>
        <span className="min-w-0 truncate">{folder}</span>
      </span>
      <FilesPanelToggle available={path !== ""} />
      <span aria-hidden className="flex-1" />
      <span className={`${PLACE} max-w-48`}>
        <MonitorIcon aria-hidden />
        <span className="sr-only">{S.chat.start.machine}: </span>
        <span className="min-w-0 truncate @max-[26rem]/tray:sr-only">{machineName}</span>
        <StatusDot status={machineDot} className="size-1.5" />
      </span>
    </PromptInputTrayBar>
  );
}
