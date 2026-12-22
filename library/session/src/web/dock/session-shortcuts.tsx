import { useContext, useSyncExternalStore, type ReactNode } from "react";
import { EyeIcon, EyeOffIcon, LayoutGridIcon } from "lucide-react";
import { toastInfo } from "@prismshadow/penguin-ui";
import { DropdownMenuShortcut } from "@prismshadow/penguin-kit";
import {
  ChatSessionContext,
  useShortcutLabel,
  PageIdentity,
  S,
  machineForSession,
  usePageWorkspace,
} from "@prismshadow/penguin-web/internal";

import {
  launcherHiddenVersion,
  readLauncherHidden,
  subscribeLauncherHidden,
  writeLauncherHidden,
} from "./dock-launcher-state";
import { openPanel, type DockPosition } from "./dock-state";
import type { DockPanelDefinition } from "./panel-registry";
import type { CommandId } from "@prismshadow/penguin-web/internal";

/**
 * One thing a conversation's launch surfaces open: a menu row reads `label`, a start-page tile
 * `name` (the App Center's "Open App Center" row is its "App Center" tile), and a tile's hint
 * names `shortcut`'s keys while they are bound.
 */
export interface SessionShortcut {
  key: string;
  label: string;
  name: string;
  /** The entry's icon, sized by the slot that draws it (a menu row, a tile, the launcher). */
  icon: ReactNode;
  shortcut?: CommandId;
  choose: () => void;
}

/**
 * The conversation's launch surfaces — the launcher's fan, the right dock's "+" menu and its start
 * page — open the same visible Session's capability-filtered panels, in this order. Only the
 * floating launcher offers "hide the launcher": it is the ball's own control, while the dock's "+"
 * menu is for opening things and a hidden ball is shown again in Settings.
 */
export function useSessionShortcuts(
  panels: DockPanelDefinition[],
  position?: DockPosition,
  options: { hideEntry?: boolean } = {},
) {
  const chat = useContext(ChatSessionContext);
  const selected = chat?.selected;
  const host = useContext(PageIdentity)?.sessionHost;
  const workspace = usePageWorkspace();
  useSyncExternalStore(subscribeLauncherHidden, launcherHiddenVersion);
  const hidden = readLauncherHidden();
  const entries: SessionShortcut[] = panels.map((panel) => ({
    key: panel.id,
    label: panel.label(),
    name: panel.label(),
    icon: <panel.icon />,
    ...(panel.shortcut !== undefined ? { shortcut: panel.shortcut } : {}),
    choose: () => openPanel(panel.id, position, panel.defaultPosition),
  }));
  if (
    workspace &&
    selected &&
    selected.projectId === chat?.projectId &&
    (!host ||
      (host.session.sessionId === selected.sessionId &&
        host.session.projectId === selected.projectId))
  ) {
    entries.unshift({
      key: "app-center",
      label: S.dock.openAppCenter,
      name: S.appCenter.title,
      icon: <LayoutGridIcon aria-hidden />,
      choose: () =>
        workspace.openAppCenterBesideSession(
          selected.sessionId,
          {
            projectId: selected.projectId,
            machineId: host ? host.machineId : machineForSession(selected.sessionId),
            session: selected,
          },
          { to: position },
        ),
    });
  }
  if (!options.hideEntry) return entries;
  entries.push({
    key: "hide",
    label: hidden ? S.dock.launcherShow : S.dock.launcherHide,
    name: hidden ? S.dock.launcherShow : S.dock.launcherHide,
    icon: hidden ? <EyeIcon aria-hidden /> : <EyeOffIcon aria-hidden />,
    choose: () => {
      writeLauncherHidden(!hidden);
      if (!hidden) toastInfo(S.dock.launcherHiddenToast);
    },
  });
  return entries;
}

/** A menu row's shortcut: the keys bound to its command, as the platform writes them. */
export function ShortcutKeys({ id }: { id: CommandId }) {
  const keys = useShortcutLabel(id);
  return keys === null ? null : <DropdownMenuShortcut>{keys}</DropdownMenuShortcut>;
}
