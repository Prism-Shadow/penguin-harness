import { S, agentDisplayName } from "@prismshadow/penguin-web/internal";
import { employmentsOf } from "@prismshadow/penguin-web/internal-hub";

import { Folder } from "./main-folder";
import { ListWaiting } from "./list-parts";
import type { MainSidebarState } from "./main-sidebar-controller";

export function renderMainGroupByAgent(scope: MainSidebarState) {
  const {
    agents,
    avatarSrc,
    countsByAgent,
    loading,
    byAgent,
    groupMode,
    collapsedGroups,
    pinnedGroups,
    orderedAgents,
    agentGroupSequence,
    searching,
    filterRows,
    groupDragProps,
    groupBody,
    rowsFrom,
    folderActs,
  } = scope;
  return groupMode === "agent" ? (
    loading && agents.length === 0 ? (
      <ListWaiting rows={5} />
    ) : (
      // While searching, zero-match groups hide and the rest are forced open — a hit inside a collapsed group would
      // look like a missing result.
      orderedAgents.map((agent) => {
        const groupRows = filterRows(byAgent.get(agent.agentId) ?? []);
        if (searching && groupRows.length === 0) return null;
        const collapsed = !searching && collapsedGroups.has(agent.agentId);
        const { header, dropEdge } = groupDragProps(agent.agentId, agentGroupSequence);
        /** An organization's employee says so in its header's tooltip. */
        const employments = employmentsOf(agent);
        return (
          <Folder
            key={agent.agentId}
            from={rowsFrom}
            acts={folderActs}
            shown={{
              key: agent.agentId,
              open: !collapsed,
              label: agentDisplayName(agent),
              title: employments.length === 0 ? null : S.agent.employeeMark(employments),
              agent: { agentId: agent.agentId, src: avatarSrc(agent.agentId) },
              pinned: pinnedGroups.has(agent.agentId),
              draggable: header.draggable === true,
              dropEdge,
              body: collapsed
                ? null
                : groupBody(
                    agent.agentId,
                    groupRows,
                    false,
                    countsByAgent.get(agent.agentId)?.active,
                    [agent.agentId],
                  ),
            }}
          />
        );
      })
    )
  ) : null;
}
