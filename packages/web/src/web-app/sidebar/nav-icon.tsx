/**
 * The sidebar's icons (DESIGN.md §Iconography): a place's own drawing, else Kubai in two of its
 * styles.
 *
 * - A place that has a drawing (Agents, the App Center) wears it (the kit's `AppIcon`, owner
 *   2026-12-24), as it does in the dock and the search. `pageApp` says which pages have one.
 * - The other destinations (a company page, a page some module adds) use Kubai's layered colour
 *   style, each in its own accent, so places read apart at a glance. A page names its icon in its
 *   data (`PageData.icon`, a name of the UI package's registry); `destinationIcon` maps that name
 *   to the Kubai drawing, and a name it does not know gets the plain app window.
 * - Controls (new chat, the last conversation, the sidebar toggle, back and forward) use Kubai's
 *   line style, in the text colour.
 *
 * All take one box, and Kubai's two styles one size (lib/kubai-size.ts), so a destination and a
 * control side by side match, and all follow the reader's text size.
 *
 * No icon plays Kubai's hover motion (`trigger="none"`; lib/kubai-runtime.js stops it for every
 * other call site too): its tween runs far outside the kit's motion tokens (DESIGN.md §Motion,
 * the motion audit's ML6). The icon takes its control's ink, which fades with the control.
 */
import type { CSSProperties } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";
import {
  AlarmClockIcon,
  AppWindowIcon,
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  BuildingIcon,
  CalendarIcon,
  ChartBarIcon,
  CoinsIcon,
  CpuIcon,
  EyeIcon,
  FolderIcon,
  GridIcon,
  KanbanIcon,
  LayoutDashboardIcon,
  MessageCircleIcon,
  NetworkIcon,
  PuzzleIcon,
  SendIcon,
  ServerIcon,
  SettingsIcon,
  TerminalIcon,
  UsersIcon,
} from "kubai-icons-react";

import { APP_ICON_FILES, AppIcon } from "@prismshadow/penguin-kit";
import { KUBAI_STROKE, kubaiSize } from "../../lib/kubai-size";

/** A destination's drawing and its accent. */
interface Destination {
  icon: KubaiIconComponent;
  color: string;
}

/** Registry name (the UI package's `ICONS` keys a page names) → its destination drawing. */
// ui-allow fixed-color: each destination's own accent, which tells it from its neighbours in any theme
const DESTINATIONS: Readonly<Record<string, Destination>> = {
  robot: { icon: BotIcon, color: "#8B5CF6" },
  robotPair: { icon: UsersIcon, color: "#8B5CF6" },
  brain: { icon: BrainIcon, color: "#EC4899" },
  tiles: { icon: GridIcon, color: "#6366F1" },
  chip: { icon: CpuIcon, color: "#22C55E" },
  server: { icon: ServerIcon, color: "#22C55E" },
  puzzle: { icon: PuzzleIcon, color: "#F59E0B" },
  barChart: { icon: ChartBarIcon, color: "#6366F1" },
  eye: { icon: EyeIcon, color: "#0EA5E9" },
  terminalWindow: { icon: TerminalIcon, color: "#64748B" },
  folder: { icon: FolderIcon, color: "#F59E0B" },
  folderOpen: { icon: FolderIcon, color: "#F59E0B" },
  alarmClock: { icon: AlarmClockIcon, color: "#F97316" },
  paperPlane: { icon: SendIcon, color: "#3B82F6" },
  building: { icon: BuildingIcon, color: "#0EA5E9" },
  dashboard: { icon: LayoutDashboardIcon, color: "#6366F1" },
  calendar: { icon: CalendarIcon, color: "#F97316" },
  network: { icon: NetworkIcon, color: "#14B8A6" },
  kanban: { icon: KanbanIcon, color: "#6366F1" },
  dollarCircle: { icon: CoinsIcon, color: "#10B981" },
  bookOpen: { icon: BookOpenIcon, color: "#14B8A6" },
  chat: { icon: MessageCircleIcon, color: "#3B82F6" },
  gear: { icon: SettingsIcon, color: "#64748B" },
};

// ui-allow fixed-color: the slate of the destinations above, for a name without a drawing
const FALLBACK: Destination = { icon: AppWindowIcon, color: "#64748B" };

/** The destination drawing a page's registry icon name stands for. */
export function destinationIcon(name: string | undefined): Destination {
  return (
    (name !== undefined && Object.hasOwn(DESTINATIONS, name) && DESTINATIONS[name]) || FALLBACK
  );
}

/** The app id whose drawing a main-nav page wears: its key's; undefined for a page without one. */
export function pageApp(key: string): string | undefined {
  const app = key === "apps" ? "app-center" : key;
  return Object.hasOwn(APP_ICON_FILES, app) ? app : undefined;
}

/**
 * A destination icon: the page's own drawing (`app`, from `pageApp`), else the page's registry
 * name in Kubai's colour style. Drawn at the control icons' size, in a layout box of `box`, so a
 * column that mixes the styles, as the rail does, holds one icon size.
 */
export function DestinationIcon({
  name,
  app,
  box = 16,
}: {
  name: string | undefined;
  app?: string | undefined;
  box?: number;
}) {
  if (app !== undefined) return <AppIcon app={app} size={box} />;
  const { icon: Icon, color } = destinationIcon(name);
  return <Icon aria-hidden {...kubaiSize(box)} color={color} trigger="none" />;
}

/** A control icon: a Kubai line drawing (`kubai-icons-react/line`) in the text colour. */
export function ControlIcon({
  icon: Icon,
  box = 16,
  style,
}: {
  icon: KubaiIconComponent;
  box?: number;
  style?: CSSProperties;
}) {
  const { size, style: sized } = kubaiSize(box);
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={KUBAI_STROKE}
      style={{ ...sized, ...style }}
      trigger="none"
    />
  );
}
