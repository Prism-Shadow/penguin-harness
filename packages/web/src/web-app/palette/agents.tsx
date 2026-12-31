/** The palette's Agents: the current Project's, then the other Projects'. */
import { useMemo } from "react";
import type { AgentSummary } from "@prismshadow/penguin-server/api";
import { AgentAvatar } from "@prismshadow/penguin-kit";
import * as api from "../../api/endpoints";
import { isConversationAgent } from "../../lib/builtin-agents";
import { matchItems } from "../../lib/palette/palette-match";
import {
  inPlace,
  inPlaceProject,
  type PaletteItem,
  type PaletteQuery,
} from "../../lib/palette/palette-types";
import { S } from "../../lib/strings";
import { agentDisplayName, useProject } from "../../state/project";
import { useSessions } from "../../state/sessions";
import { useOtherProjects } from "./other-projects";
import type { ShellActions } from "./shell-actions";

function agentItem(
  agent: AgentSummary,
  machineId: string | null,
  projectId: string | null,
  actions: ShellActions,
  /** Another Project's Agent: its Project's id and name. */
  other?: { projectId: string; name: string },
): PaletteItem {
  const rev = (agent as AgentSummary & { avatarRev?: string }).avatarRev;
  const src =
    rev !== undefined && projectId !== null
      ? api.agentAvatarUrl(projectId, agent.agentId, rev, machineId)
      : undefined;
  const detail = [other?.name, agent.description].filter((x): x is string => !!x).join(" / ");
  return {
    id: `agent:${other?.projectId ?? ""}:${machineId ?? ""}:${agent.agentId}`,
    title: agentDisplayName(agent),
    ...(detail !== "" ? { detail } : {}),
    keywords: [agent.agentId],
    icon: <AgentAvatar id={agent.agentId} src={src} size={18} />,
    run: () => actions.chatWithAgent(agent.agentId, machineId, other?.projectId),
    secondary: {
      label: S.commandPalette.openAgentPage,
      run: () => actions.openAgent(agent.agentId, machineId, other?.projectId),
    },
  };
}

export function useAgents(query: PaletteQuery, actions: ShellActions) {
  const { currentProject, agents, agentsLoading } = useProject();
  const { sessions } = useSessions();
  const projectId = currentProject?.projectId ?? null;
  const place = query.place;
  const text = query.text;
  const ready = query.ready;
  const { others, pending: othersPending } = useOtherProjects(place, ready);
  return useMemo(() => {
    if (!inPlace(place, null)) return { items: [] };
    const mine = inPlaceProject(place, projectId) ? agents.filter(isConversationAgent) : [];
    // Before the panel's first frame is up: no avatars drawn, only whether there are Agents.
    if (!ready) return { items: [], available: mine.length > 0 || others.length > 0 };
    // Recents: the Agents of the latest conversations first, then the rest in the list's order.
    const order = new Map<string, number>();
    for (const s of sessions) if (!order.has(s.agentId)) order.set(s.agentId, order.size);
    const ordered =
      text === ""
        ? [...mine].sort(
            (a, b) => (order.get(a.agentId) ?? Infinity) - (order.get(b.agentId) ?? Infinity),
          )
        : mine;
    // The other Projects' Agents follow the current Project's.
    const theirs = others.flatMap((p) =>
      p.agents.map((a) =>
        agentItem(a, null, p.projectId, actions, { projectId: p.projectId, name: p.name }),
      ),
    );
    return {
      items: matchItems(
        [...ordered.map((a) => agentItem(a, null, projectId, actions)), ...theirs],
        text,
      ),
      pending: othersPending || (agentsLoading && inPlaceProject(place, projectId)),
    };
  }, [
    agents,
    agentsLoading,
    sessions,
    projectId,
    place,
    text,
    actions,
    others,
    othersPending,
    ready,
  ]);
}
