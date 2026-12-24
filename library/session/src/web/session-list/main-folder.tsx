/**
 * A folder of the list (a Workspace, an Agent) with its conversations, drawn again only when what
 * it shows has changed. Something changes in the list many times while others work, and nearly
 * always in one folder: the others, each with its row, its menu and its moving rows, stay as they
 * are.
 *
 * So a folder is drawn from plain data (`shown`), and what a press on it does is asked for by its
 * key when it is pressed (`acts`), from the list as it is by then.
 */
import { memo, useRef } from "react";
import { FolderIcon, FolderOpenIcon } from "kubai-icons-react/line";
import { AgentAvatar } from "@prismshadow/penguin-kit";
import {
  LineIcon,
  copyAndSay,
  saysTheSame,
  sessionWork,
  type RowActionItem,
} from "@prismshadow/penguin-web/internal";

import { GroupBlock, type GroupHeaderDrag } from "./main-group-block";
import type { RowsFrom } from "./main-sidebar-render-rows";
import {
  GroupBody,
  type GroupBodyShown,
  type useMainSidebarRenderGroupBody,
} from "./main-sidebar-render-group-body";
import type { RevealActs } from "./main-sidebar-show-more";
import { agentMenu, folderMenu } from "./menus";
import type { RowExtensions } from "./row-actions";

/** What a folder shows: plain data, for `saysTheSame` to compare. */
export interface FolderShown {
  key: string;
  open: boolean;
  label: string;
  /** A tooltip that says what the label does not. */
  title: string | null;
  /** The Agent whose avatar leads the row; null for a Workspace, which has the folder icon. */
  agent: { agentId: string; src: string | undefined } | null;
  pinned: boolean;
  draggable: boolean;
  dropEdge: "above" | "below" | null;
  menuLabel?: string;
  /** Its conversations, worked out only while it is open. */
  body: GroupBodyShown | null;
}

/** What can be done with a folder, by its key: the same object for as long as the list is there. */
export interface FolderActs extends RevealActs {
  toggle: (key: string) => void;
  menu: (key: string, contributed: RowExtensions) => RowActionItem[];
  drag: (key: string) => GroupHeaderDrag;
}

const DRAG_EVENTS = ["onDragStart", "onDragEnd", "onDragOver", "onDragLeave", "onDrop"] as const;

/** The drag wiring of a folder's row, each handler as the list has it when the event comes. */
const dragWiring = (key: string, acts: FolderActs): GroupHeaderDrag => ({
  draggable: true,
  ...Object.fromEntries(
    DRAG_EVENTS.map((on) => [
      on,
      (e: Parameters<NonNullable<GroupHeaderDrag["onDrop"]>>[0]) => acts.drag(key)[on]?.(e),
    ]),
  ),
});

export const Folder = memo(
  function Folder({ shown, from, acts }: { shown: FolderShown; from: RowsFrom; acts: FolderActs }) {
    const { key, open, agent, title, menuLabel } = shown;
    // Its rows fold away as they were: it has none to show from the moment it closes.
    const body = useRef(shown.body);
    if (shown.body !== null) body.current = shown.body;
    return (
      <GroupBlock
        groupKey={key}
        open={open}
        onToggle={() => acts.toggle(key)}
        icon={
          agent === null ? (
            // The folder opens and closes with the group, in one step: two icons fading into each
            // other are both pale half way.
            <LineIcon icon={open ? FolderOpenIcon : FolderIcon} />
          ) : (
            // As wide as the rows' icon slot (ICON_BOX), whatever the text size.
            // ui-allow hand-forced: the old library's drawing has its size in px, on the element
            <AgentAvatar id={agent.agentId} src={agent.src} size={16} className="size-4!" />
          )
        }
        label={shown.label}
        {...(title !== null ? { title } : {})}
        foldCue={agent !== null}
        pinned={shown.pinned}
        header={shown.draggable ? dragWiring(key, acts) : {}}
        dropEdge={shown.dropEdge}
        rows={body.current === null ? 0 : body.current.list.rows.length + body.current.held}
        menu={(contributed) => acts.menu(key, contributed)}
        {...(menuLabel !== undefined ? { menuLabel } : {})}
      >
        {() => body.current && <GroupBody shown={body.current} from={from} acts={acts} />}
      </GroupBlock>
    );
  },
  (a, b) => a.from === b.from && a.acts === b.acts && saysTheSame(a.shown, b.shown),
);

type Scope = ReturnType<typeof useMainSidebarRenderGroupBody>;

/** A Workspace folder's menu. */
function workspaceEntries(scope: Scope, key: string, contributed: RowExtensions): RowActionItem[] {
  const group = scope.orderedWorkspaceGroups.find((g) => g.key === key);
  if (group === undefined) return [];
  const { newChat, onNavigate, openRenameWorkspace } = scope;
  /** Null: the merged temp group, which has no single path. */
  const { fullPath, machineId } = group;
  return folderMenu({
    pinned: scope.pinnedGroups.has(key),
    target: fullPath !== null ? { path: fullPath, machineId } : null,
    host: { newChat, ...(onNavigate ? { onNavigate } : {}) },
    entries: contributed.workspaceEntries,
    // A new chat in this Workspace: pre-fills the group's path ("" = a temporary workspace) and
    // its machine, where the same path is a different directory (or none); the Agent is the
    // Project's new-chat default.
    onNewChat: () => newChat({ workspace: fullPath ?? "", ...(machineId ? { machineId } : {}) }),
    onTogglePin: () => scope.togglePin(key),
    onRename: () => fullPath !== null && openRenameWorkspace(fullPath, machineId),
    onCopyPath: () => void copyAndSay(fullPath ?? ""),
    // What the list knows of it: the group's whole active share, never the search-filtered rows.
    // The question asks the server: the list stands still under the pointer.
    onDelete: () => {
      if (fullPath === null) return;
      // A mark changes without the list: what goes on is asked for now.
      const going = group.sessions.flatMap((s) => sessionWork(scope.rowNow(s))?.kind ?? []);
      const waiting = going.filter((kind) => kind === "approvals").length;
      const active = scope.workspaceGroupCounts.get(key)?.totals.active ?? 0;
      void scope.askDeleteWorkspace({
        path: fullPath,
        machineId,
        label: group.label,
        key,
        count: Math.max(active, group.sessions.length),
        running: going.length - waiting,
        waiting,
      });
    },
  });
}

/** An Agent's menu: its new chat enters the draft with this Agent (every option lives on the draft card). */
const agentEntries = ({ pinnedGroups, newChat, togglePin, go }: Scope, agentId: string) =>
  agentMenu({
    pinned: pinnedGroups.has(agentId),
    onNewChat: () => newChat({ agentId }),
    onTogglePin: () => togglePin(agentId),
    onSettings: () => go(`/agents/${agentId}`),
  });

export function useMainSidebarFolderActs(scope: Scope) {
  const latest = useRef(scope);
  latest.current = scope;
  const acts = useRef<FolderActs>(undefined);
  acts.current ??= {
    toggle: (key) => latest.current.toggleGroup(key),
    menu: (key, contributed) =>
      latest.current.groupMode === "agent"
        ? agentEntries(latest.current, key)
        : workspaceEntries(latest.current, key, contributed),
    drag: (key) => {
      const { groupMode, groupDragProps, agentGroupSequence, workspaceGroupSequence } =
        latest.current;
      const all = groupMode === "agent" ? agentGroupSequence : workspaceGroupSequence;
      return groupDragProps(key, all).header;
    },
    showRest: (...list) => latest.current.showRest(...list),
    showLess: (...list) => latest.current.showLess(...list),
  };
  return { ...scope, folderActs: acts.current };
}
