import type { ReactNode } from "react";
import { FolderIcon, FolderOpenIcon } from "kubai-icons-react/line";
import { toast } from "@prismshadow/penguin-kit";
import {
  LineIcon,
  S,
  nameOnMachine,
  sessionWork,
  writeClipboard,
} from "@prismshadow/penguin-web/internal";

import { GroupBlock } from "./main-group-block";
import { folderMenu } from "./menus";
import { ListNote, ListWaiting } from "./list-parts";
import { CrossFade } from "./list-motion";
import type { MainSidebarState } from "./main-sidebar-controller";
import { spansMachines, workspaceSections } from "./workspace-sections";

/** One section of the list as the list draws it: its heading's words and its groups. */
export interface ListSection {
  key: string;
  /** The heading's words: what the list groups by, or on several machines the machine's name. */
  label: string;
  body: ReactNode;
}

/**
 * The workspace list (workspace-sections.ts): on one machine, one flat run of folders under the
 * list's heading; on several, a section per machine under its name. Each folder is a plain row
 * (the folder icon, open while the folder is, and its name), its conversations under it.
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
    filterRows,
    groupDragProps,
    newChat,
    machineNameOf,
    openRenameWorkspace,
    renderGroupBody,
    onNavigate,
  } = scope;
  const whole = (body: ReactNode): ListSection[] => [
    { key: "all", label: S.chat.sessionListByMode.workspace, body },
  ];
  if (loading && sessions.length === 0) return whole(<ListWaiting rows={5} />);
  if (orderedWorkspaceGroups.length === 0 && !searching)
    return whole(<ListNote>{S.chat.noSessions}</ListNote>);
  // Same search treatment as agent mode: zero-match groups hidden, the rest forced open. Whether to
  // cut by machine follows every group the list knows, not the matching ones, so a search never
  // adds or drops the machine headings.
  const shown = orderedWorkspaceGroups.filter(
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
    label: section.machine ?? S.chat.sessionListByMode.workspace,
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
          groupKey={group.key}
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
          menuLabel={S.chat.workspaceMenu}
          menu={(contributed) =>
            folderMenu({
              pinned,
              target: fullPath !== null ? { path: fullPath, machineId: group.machineId } : null,
              host: { newChat, ...(onNavigate ? { onNavigate } : {}) },
              entries: contributed.workspaceEntries,
              // A new chat in this Workspace: pre-fills the group's path ("" = a temporary
              // workspace) and its machine, where the same path is a different directory (or
              // none); the Agent is the Project's new-chat default.
              onNewChat: () =>
                newChat({
                  workspace: fullPath ?? "",
                  ...(group.machineId ? { machineId: group.machineId } : {}),
                }),
              onTogglePin: () => togglePin(group.key),
              onRename: () => fullPath !== null && openRenameWorkspace(fullPath, group.machineId),
              onCopyPath: () =>
                void writeClipboard(fullPath ?? "").then(
                  (ok) => ok && toast.success(S.common.copied),
                ),
              // The count the delete confirmation names is the group's whole active share, never
              // the search-filtered rows.
              onDelete: () => {
                if (fullPath === null) return;
                const going = group.sessions.flatMap((s) => sessionWork(s)?.kind ?? []);
                const waiting = going.filter((kind) => kind === "approvals").length;
                setDeletingWorkspace({
                  path: fullPath,
                  machineId: group.machineId,
                  label: group.label,
                  key: group.key,
                  count: Math.max(counts?.totals.active ?? 0, group.sessions.length),
                  running: going.length - waiting,
                  waiting,
                });
              },
            })
          }
        >
          {/* A workspace group can span Agents: opening it whole asks the Agents whose share of
              THIS group is non-zero (plus those already contributing loaded rows). */}
          {() => renderGroupBody(group.key, groupRows, true, counts?.totals.active, activeAgents)}
        </GroupBlock>
      );
    }),
  }));
}
