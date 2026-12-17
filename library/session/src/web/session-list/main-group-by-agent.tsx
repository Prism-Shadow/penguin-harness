import { PlusIcon, SettingsIcon } from "kubai-icons-react/line";
import { AgentAvatar } from "@prismshadow/penguin-kit";
import { LineIcon, ListIconButton, S, agentDisplayName } from "@prismshadow/penguin-web/internal";
import { employmentsOf } from "@prismshadow/penguin-web/internal-hub";

import { GroupBlock } from "./main-group-block";
import { GroupMenu, groupPinItem } from "./main-group-overflow-menu";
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
    toggleGroup,
    togglePin,
    searching,
    groupsOnPage,
    filterRows,
    groupDragProps,
    go,
    newChat,
    renderGroupBody,
  } = scope;
  return groupMode === "agent" ? (
    loading && agents.length === 0 ? (
      <ListWaiting rows={5} />
    ) : (
      // While searching: every group renders (paging bypassed), zero-match groups
      // hide, and the rest are forced open — a hit inside a collapsed group would
      // look like a missing result.
      groupsOnPage(orderedAgents).map((agent) => {
        const groupRows = filterRows(byAgent.get(agent.agentId) ?? []);
        if (searching && groupRows.length === 0) return null;
        const collapsed = !searching && collapsedGroups.has(agent.agentId);
        const pinned = pinnedGroups.has(agent.agentId);
        const drag = groupDragProps(agent.agentId, agentGroupSequence);
        /** An organization's employee says so in its header's tooltip. */
        const employments = employmentsOf(agent);
        const employeeNote = employments.length === 0 ? null : S.agent.employeeMark(employments);
        const name = agentDisplayName(agent);
        return (
          <GroupBlock
            key={agent.agentId}
            open={!collapsed}
            onToggle={() => toggleGroup(agent.agentId)}
            icon={
              <AgentAvatar id={agent.agentId} src={avatarSrc(agent.agentId)} size={16} />
            }
            label={name}
            // The group's conversations, as a workspace head counts them: the server's share,
            // loaded rows win a disagreement; while searching, the matches.
            count={
              searching
                ? groupRows.length
                : Math.max(countsByAgent.get(agent.agentId)?.active ?? 0, groupRows.length)
            }
            pinned={pinned}
            {...(employeeNote === null ? {} : { title: employeeNote })}
            header={drag.header}
            dropEdge={drag.dropEdge}
            actions={
              <>
                {/* New chat: enters the draft with this group's Agent (every option lives on the draft card). */}
                <ListIconButton
                  label={S.chat.newSessionMenu}
                  onClick={() => newChat({ agentId: agent.agentId })}
                >
                  <LineIcon icon={PlusIcon} />
                </ListIconButton>
                <GroupMenu
                  label={S.chat.moreActions}
                  items={[
                    groupPinItem(pinned, () => togglePin(agent.agentId)),
                    {
                      id: "settings",
                      label: S.agent.settings,
                      icon: <LineIcon icon={SettingsIcon} />,
                      onSelect: () => go(`/agents/${agent.agentId}`),
                    },
                  ]}
                />
              </>
            }
          >
            {() =>
              renderGroupBody(
                agent.agentId,
                groupRows,
                false,
                countsByAgent.get(agent.agentId)?.active,
                [agent.agentId],
              )
            }
          </GroupBlock>
        );
      })
    )
  ) : null;
}
