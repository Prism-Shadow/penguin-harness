/**
 * The menu of a tab in the dock's strip, as data: the tab full screen, the tab at the other edge,
 * and closing it or all but it. A tab whose body holds unsaved text asks before it closes, as its ×
 * does (`closeWhenAllowed`), so nothing here can lose work.
 */
import { Maximize2Icon, Minimize2Icon, PanelBottomIcon, PanelRightIcon, XIcon } from "lucide-react";
import { MENU_KEY, S } from "@prismshadow/penguin-web/internal";
import type { RowActionItem } from "@prismshadow/penguin-web/internal";

import type { DockPosition } from "./dock-state";

export interface DockTabMenuActs {
  fullscreen: boolean;
  onFullscreen: () => void;
  /** The other edge, where the dock has one: not full screen, and not on a narrow window. */
  moveTo?: DockPosition;
  onMove?: () => void;
  onClose: () => void;
  /** Given while there are other tabs. */
  onCloseOthers?: () => void;
}

export function dockTabMenu({
  fullscreen,
  onFullscreen,
  moveTo,
  onMove,
  onClose,
  onCloseOthers,
}: DockTabMenuActs): RowActionItem[] {
  return [
    {
      id: "fullscreen",
      label: fullscreen ? S.dock.exitFullscreen : S.dock.fullscreen,
      icon: fullscreen ? <Minimize2Icon /> : <Maximize2Icon />,
      group: "move",
      hotkey: MENU_KEY.fullScreen,
      onSelect: onFullscreen,
    },
    ...(moveTo !== undefined && onMove !== undefined
      ? [
          {
            id: "move",
            label: moveTo === "bottom" ? S.dock.moveToBottom : S.dock.moveToRight,
            icon: moveTo === "bottom" ? <PanelBottomIcon /> : <PanelRightIcon />,
            group: "move",
            hotkey: MENU_KEY.move,
            onSelect: onMove,
          } satisfies RowActionItem,
        ]
      : []),
    {
      id: "close",
      label: S.dock.closeTab,
      icon: <XIcon />,
      group: "remove",
      hotkey: MENU_KEY.close,
      onSelect: onClose,
    },
    ...(onCloseOthers !== undefined
      ? [
          {
            id: "close-others",
            label: S.dock.closeOtherTabs,
            icon: <XIcon />,
            group: "remove",
            hotkey: MENU_KEY.closeOthers,
            onSelect: onCloseOthers,
          } satisfies RowActionItem,
        ]
      : []),
  ];
}
