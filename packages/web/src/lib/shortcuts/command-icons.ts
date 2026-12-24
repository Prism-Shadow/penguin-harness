/**
 * The drawing of each command: the palette's rows and Settings › Keyboard show the same one. Not
 * exported by the registry, which every page loads and which needs no drawings.
 */
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  CircleCheckIcon,
  CircleXIcon,
  CommandIcon,
  MessageSquareIcon,
  PaletteIcon,
  PanelBottomIcon,
  PanelRightIcon,
  SaveIcon,
  ScanSearchIcon,
  SearchIcon,
  SettingsIcon,
  SidebarIcon,
  SquarePenIcon,
  SquareTerminalIcon,
  SquareXIcon,
  TabGroupIcon,
  TerminalIcon,
  TextSearchIcon,
  Undo2Icon,
} from "kubai-icons-react/line";
import type { CommandId } from "./types";

export const COMMAND_ICONS: Readonly<Record<CommandId, KubaiIconComponent>> = {
  "palette.toggle": CommandIcon,
  "search.open": SearchIcon,
  "sessions.search": MessageSquareIcon,
  "chat.new": SquarePenIcon,
  "find.open": TextSearchIcon,
  "find.all": ScanSearchIcon,
  "approval.allow": CircleCheckIcon,
  "approval.deny": CircleXIcon,
  "notice.undo": Undo2Icon,
  "sidebar.toggle": SidebarIcon,
  "dock.toggleRight": PanelRightIcon,
  "dock.toggleBottom": PanelBottomIcon,
  "dock.closeTab": TabGroupIcon,
  "terminal.toggle": TerminalIcon,
  "terminal.new": SquareTerminalIcon,
  "terminal.close": SquareXIcon,
  "editor.save": SaveIcon,
  "settings.open": SettingsIcon,
  "appearance.reset": PaletteIcon,
};
