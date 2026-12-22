import { SettingsIcon } from "kubai-icons-react/line";
import { AgentAvatar } from "@prismshadow/penguin-kit";
import { LineIcon, S, agentDisplayName } from "@prismshadow/penguin-web/internal";
import { employmentsOf } from "@prismshadow/penguin-web/internal-hub";

import { GroupBlock } from "./main-group-block";
import { GroupMenu, groupNewChatItem, groupPinItem } from "./main-group-overflow-menu";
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
      // While searching, zero-match groups hide and the rest are forced open — a hit inside a collapsed group would
      // look like a missing result.
      orderedAgents.map((agent) => {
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
            groupKey={agent.agentId}
            open={!collapsed}
            onToggle={() => toggleGroup(agent.agentId)}
            icon={
              // As wide as the rows' icon slot (ICON_BOX), whatever the text size.
              <AgentAvatar
                id={agent.agentId}
                src={avatarSrc(agent.agentId)}
                size={16}
                className="size-[1rem]!"
              />
            }
            label={name}
            foldCue
            pinned={pinned}
            {...(employeeNote === null ? {} : { title: employeeNote })}
            header={drag.header}
            dropEdge={drag.dropEdge}
            menu={
              <GroupMenu
                label={S.chat.moreActions}
                items={[
                  // New chat: enters the draft with this group's Agent (every option lives on the
                  // draft card).
                  groupNewChatItem(S.chat.newSessionMenu, () =>
                    newChat({ agentId: agent.agentId }),
                  ),
                  groupPinItem(pinned, () => togglePin(agent.agentId)),
                  {
                    id: "settings",
                    label: S.agent.settings,
                    icon: <LineIcon icon={SettingsIcon} />,
                    onSelect: () => go(`/agents/${agent.agentId}`),
                  },
                ]}
              />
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
