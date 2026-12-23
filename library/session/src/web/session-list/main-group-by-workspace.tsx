import type { ReactNode } from "react";
import { S, nameOnMachine } from "@prismshadow/penguin-web/internal";

import { Folder } from "./main-folder";
import { ListNote, ListWaiting } from "./list-parts";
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
    workspaceGroupCounts,
    orderedWorkspaceGroups,
    workspaceGroupSequence,
    searching,
    filterRows,
    groupDragProps,
    machineNameOf,
    groupBody,
    rowsFrom,
    folderActs,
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
      /** Hover hint: the full Workspace path, named on its machine. */
      const qualifiedPath =
        group.fullPath !== null
          ? nameOnMachine(group.fullPath, machineNameOf(group.machineId))
          : null;
      const { header, dropEdge } = groupDragProps(group.key, workspaceGroupSequence);
      /** This group's exact server share (per-Workspace fold) and its fetch fan-out. */
      const counts = workspaceGroupCounts.get(group.key);
      // A workspace group can span Agents: opening it whole asks the Agents whose share of THIS
      // group is non-zero (plus those already contributing loaded rows).
      const activeAgents = [
        ...new Set([...(counts?.agents.active ?? []), ...group.sessions.map((s) => s.agentId)]),
      ];
      return (
        <Folder
          key={group.key}
          from={rowsFrom}
          acts={folderActs}
          shown={{
            key: group.key,
            open: !collapsed,
            label: group.temp ? S.chat.tempWorkspaces : group.label,
            title: qualifiedPath,
            agent: null,
            pinned: pinnedGroups.has(group.key),
            draggable: header.draggable === true,
            dropEdge,
            menuLabel: S.chat.workspaceMenu,
            body: collapsed
              ? null
              : groupBody(group.key, groupRows, true, counts?.totals.active, activeAgents),
          }}
        />
      );
    }),
  }));
}
