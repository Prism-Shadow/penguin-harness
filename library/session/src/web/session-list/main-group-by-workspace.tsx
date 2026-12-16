import { FolderIcon, FolderOpenIcon, PlusIcon } from "kubai-icons-react/line";
import { LineIcon, ListIconButton, S, nameOnMachine } from "@prismshadow/penguin-web/internal";

import { GroupBlock } from "./main-group-block";
import { WorkspaceGroupMenu } from "./main-group-overflow-menu";
import { ListNote, ListWaiting } from "./list-parts";
import { CrossFade } from "./list-motion";
import type { MainSidebarState } from "./main-sidebar-controller";

export function renderMainGroupByWorkspace(scope: MainSidebarState) {
  const {
    loading,
    sessions,
    groupMode,
    collapsedGroups,
    pinnedGroups,
    setDeletingWorkspace,
    workspaceGroupCounts,
    orderedWorkspaceGroups,
    workspaceGroupSequence,
    toggleGroup,
    togglePin,
    searching,
    groupsOnPage,
    filterRows,
    groupDragProps,
    newChat,
    machineNameOf,
    openRenameWorkspace,
    renderGroupBody,
    onNavigate,
  } = scope;
  return groupMode !== "workspace" ? null : loading && sessions.length === 0 ? (
    <ListWaiting rows={5} />
  ) : orderedWorkspaceGroups.length === 0 && !searching ? (
    <ListNote>{S.chat.noSessions}</ListNote>
  ) : (
    // Same search treatment as agent mode: paging bypassed, zero-match groups hidden, the rest forced open.
    groupsOnPage(orderedWorkspaceGroups).map((group) => {
      const groupRows = filterRows(group.sessions);
      if (searching && groupRows.length === 0) return null;
      const collapsed = !searching && collapsedGroups.has(group.key);
      const pinned = pinnedGroups.has(group.key);
      /** Header tooltip: the full Workspace path, named on its machine. */
      const qualifiedPath =
        group.fullPath !== null
          ? nameOnMachine(group.fullPath, machineNameOf(group.machineId))
          : null;
      const drag = groupDragProps(group.key, workspaceGroupSequence);
      /** This group's exact server share (per-Workspace fold) and its fetch fan-out. */
      const counts = workspaceGroupCounts.get(group.key);
      /** Read once so the registry actions below keep the narrowing (null = the merged temp group, which has no single path). */
      const fullPath = group.fullPath;
      /** The ssh alias qualifying this group's names, or null when it is on this server. */
      const machineName = machineNameOf(group.machineId);
      const activeAgents = [
        ...new Set([...(counts?.agents.active ?? []), ...group.sessions.map((s) => s.agentId)]),
      ];
      return (
        <GroupBlock
          key={group.key}
          open={!collapsed}
          onToggle={() => toggleGroup(group.key)}
          // The folder opens and closes with the group.
          icon={
            <CrossFade inline swapKey={collapsed} layerClassName="flex items-center">
              <LineIcon icon={collapsed ? FolderIcon : FolderOpenIcon} />
            </CrossFade>
          }
          label={group.temp ? S.chat.tempWorkspaces : group.label}
          // The machine stays readable however narrow the column: two machines' groups can
          // share a name, and the machine is what tells them apart.
          {...(machineName !== null ? { qualifier: S.chat.machineTag(machineName) } : {})}
          // The group's conversations: the exact server share, loaded rows win a disagreement.
          count={
            searching ? groupRows.length : Math.max(counts?.totals.active ?? 0, groupRows.length)
          }
          {...(qualifiedPath !== null ? { title: qualifiedPath } : {})}
          pinned={pinned}
          header={drag.header}
          dropEdge={drag.dropEdge}
          actions={
            <>
              {/* New chat in this Workspace: pre-fills the group's path ("" = a temporary
                  workspace); the Agent is the Project's new-chat default. */}
              <ListIconButton
                label={S.chat.newSessionInWorkspace}
                onClick={() =>
                  newChat({
                    workspace: fullPath ?? "",
                    // The machine travels with the path: this group's rows live on it, and
                    // the same path here is a different directory (or none).
                    ...(group.machineId ? { machineId: group.machineId } : {}),
                  })
                }
              >
                <LineIcon icon={PlusIcon} />
              </ListIconButton>
              {/* The count the delete confirmation names is the group's whole active share,
                  never the search-filtered rows. */}
              <WorkspaceGroupMenu
                pinned={pinned}
                onTogglePin={() => togglePin(group.key)}
                target={fullPath !== null ? { path: fullPath, machineId: group.machineId } : null}
                host={{ newChat, ...(onNavigate ? { onNavigate } : {}) }}
                onRename={() => fullPath !== null && openRenameWorkspace(fullPath, group.machineId)}
                onDelete={() =>
                  fullPath !== null &&
                  setDeletingWorkspace({
                    path: fullPath,
                    machineId: group.machineId,
                    label: group.label,
                    key: group.key,
                    count: Math.max(counts?.totals.active ?? 0, group.sessions.length),
                  })
                }
              />
            </>
          }
        >
          {/* A workspace group can span Agents: "More" fans out to the Agents whose share of
              THIS group is non-zero (plus those already contributing loaded rows). */}
          {() => renderGroupBody(group.key, groupRows, true, counts?.totals.active, activeAgents)}
        </GroupBlock>
      );
    })
  );
}
