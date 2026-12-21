import type { ReactNode } from "react";
import { FolderIcon, FolderOpenIcon } from "kubai-icons-react/line";
import { LineIcon, S, nameOnMachine } from "@prismshadow/penguin-web/internal";

import { GroupBlock } from "./main-group-block";
import { WorkspaceGroupMenu } from "./main-group-overflow-menu";
import { ListNote, ListWaiting } from "./list-parts";
import { CrossFade } from "./list-motion";
import type { MainSidebarState } from "./main-sidebar-controller";
import { spansMachines, workspaceSections } from "./workspace-sections";

/** One section of the list as the list draws it: its heading's words and its groups. */
export interface ListSection {
  key: string;
  /** Empty: a section with no heading (the temporary folders on one machine). */
  label: string;
  title: string | null;
  body: ReactNode;
}

/**
 * The workspace list, cut into sections (workspace-sections.ts): by machine when the folders
 * live on more than one, else by the directory they live in. Each folder is a plain row (the
 * folder icon, open while the folder is, and its name), its conversations under it. While the
 * groups load, or with none, it is one section named for the grouping.
 */
export function renderMainGroupByWorkspace(scope: MainSidebarState): ListSection[] {
  const {
    loading,
    sessions,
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
  const whole = (body: ReactNode): ListSection[] => [
    { key: "workspaces", label: S.chat.sessionListByMode.workspace, title: null, body },
  ];
  if (loading && sessions.length === 0) return whole(<ListWaiting rows={5} />);
  if (orderedWorkspaceGroups.length === 0 && !searching)
    return whole(<ListNote>{S.chat.noSessions}</ListNote>);
  // Same search treatment as agent mode: paging bypassed, zero-match groups hidden, the rest
  // forced open. The cut follows every group the list knows, not the page of them on screen, so
  // paging never turns a machine heading into a directory heading.
  const shown = groupsOnPage(orderedWorkspaceGroups).filter(
    (group) => !searching || filterRows(group.sessions).length > 0,
  );
  const sections = workspaceSections(
    shown,
    spansMachines(orderedWorkspaceGroups),
    (machineId) => machineNameOf(machineId) ?? S.chat.start.thisMachine,
  );
  if (sections.length === 0) return whole(null);
  return sections.map((section) => ({
    key: section.key,
    label: section.label,
    title: section.title,
    body: section.groups.map((group) => {
      const groupRows = filterRows(group.sessions);
      const collapsed = !searching && collapsedGroups.has(group.key);
      const pinned = pinnedGroups.has(group.key);
      /** Hover hint: the full Workspace path, named on its machine. */
      const qualifiedPath =
        group.fullPath !== null
          ? nameOnMachine(group.fullPath, machineNameOf(group.machineId))
          : null;
      const drag = groupDragProps(group.key, workspaceGroupSequence);
      /** This group's exact server share (per-Workspace fold) and its fetch fan-out. */
      const counts = workspaceGroupCounts.get(group.key);
      /** Read once so the registry actions below keep the narrowing (null = the merged temp group, which has no single path). */
      const fullPath = group.fullPath;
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
          {...(qualifiedPath !== null ? { title: qualifiedPath } : {})}
          pinned={pinned}
          header={drag.header}
          dropEdge={drag.dropEdge}
          menu={
            // The count the delete confirmation names is the group's whole active share, never
            // the search-filtered rows.
            <WorkspaceGroupMenu
              // A new chat in this Workspace: pre-fills the group's path ("" = a temporary
              // workspace) and its machine, where the same path is a different directory (or
              // none); the Agent is the Project's new-chat default.
              onNewChat={() =>
                newChat({
                  workspace: fullPath ?? "",
                  ...(group.machineId ? { machineId: group.machineId } : {}),
                })
              }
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
          }
        >
          {/* A workspace group can span Agents: "More" fans out to the Agents whose share of
              THIS group is non-zero (plus those already contributing loaded rows). */}
          {() => renderGroupBody(group.key, groupRows, true, counts?.totals.active, activeAgents)}
        </GroupBlock>
      );
    }),
  }));
}
