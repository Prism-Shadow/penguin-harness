/**
 * The drawing of a system app's tile: a Lucide icon and a tint chosen for what the app is, drawn
 * on the kit's app tile (`EntityIcon icon tone`) like every other app, so the App Center is one
 * family of tinted Lucide tiles. The sidebar's destinations keep their Kubai colour drawings
 * (web-app/sidebar/nav-icon.tsx): that is a different place.
 *
 * A built-in app is named by its key; a page a server module contributes as a system app is named
 * by the registry icon its page data gives (`PageData.icon`), mapped to the Lucide drawing of the
 * same meaning. One neither names gets the default drawing for its key, as any app without an icon.
 */
import type { EntityIconTone } from "@prismshadow/penguin-kit";
import {
  ActivityIcon,
  AlarmClockIcon,
  BookOpenIcon,
  BotIcon,
  BrainCircuitIcon,
  BrainIcon,
  BuildingIcon,
  CalendarIcon,
  ChartColumnIcon,
  CoinsIcon,
  CpuIcon,
  EyeIcon,
  FolderIcon,
  GlobeIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  MessageCircleIcon,
  NetworkIcon,
  PuzzleIcon,
  SendIcon,
  ServerIcon,
  SettingsIcon,
  SquareKanbanIcon,
  SquareTerminalIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";

export interface SystemAppIcon {
  icon: LucideIcon;
  tone: EntityIconTone;
}

/** The built-in system apps, by key: one hue each, so no two of them read alike. */
const BY_KEY: Readonly<Record<string, SystemAppIcon>> = {
  models: { icon: BrainCircuitIcon, tone: "violet" },
  plugins: { icon: PuzzleIcon, tone: "amber" },
  machines: { icon: ServerIcon, tone: "blue" },
  usage: { icon: ChartColumnIcon, tone: "green" },
  tasks: { icon: ActivityIcon, tone: "red" },
  "session-tools-terminal": { icon: SquareTerminalIcon, tone: "pink" },
  "session-tools-builtin-browser": { icon: GlobeIcon, tone: "teal" },
};

/** A page's registry icon name (the UI package's `ICONS` keys) → the Lucide drawing it means. */
const BY_NAME: Readonly<Record<string, SystemAppIcon>> = {
  robot: { icon: BotIcon, tone: "violet" },
  robotPair: { icon: UsersIcon, tone: "violet" },
  brain: { icon: BrainIcon, tone: "pink" },
  tiles: { icon: LayoutGridIcon, tone: "blue" },
  chip: { icon: CpuIcon, tone: "green" },
  server: { icon: ServerIcon, tone: "blue" },
  puzzle: { icon: PuzzleIcon, tone: "amber" },
  barChart: { icon: ChartColumnIcon, tone: "green" },
  eye: { icon: EyeIcon, tone: "teal" },
  terminalWindow: { icon: SquareTerminalIcon, tone: "pink" },
  folder: { icon: FolderIcon, tone: "amber" },
  folderOpen: { icon: FolderIcon, tone: "amber" },
  alarmClock: { icon: AlarmClockIcon, tone: "red" },
  paperPlane: { icon: SendIcon, tone: "blue" },
  building: { icon: BuildingIcon, tone: "teal" },
  dashboard: { icon: LayoutDashboardIcon, tone: "blue" },
  calendar: { icon: CalendarIcon, tone: "red" },
  network: { icon: NetworkIcon, tone: "teal" },
  kanban: { icon: SquareKanbanIcon, tone: "blue" },
  dollarCircle: { icon: CoinsIcon, tone: "green" },
  bookOpen: { icon: BookOpenIcon, tone: "teal" },
  chat: { icon: MessageCircleIcon, tone: "blue" },
  gear: { icon: SettingsIcon, tone: "blue" },
  globe: { icon: GlobeIcon, tone: "teal" },
  pulse: { icon: ActivityIcon, tone: "red" },
};

/** The drawing of the system app `key`, whose page names `iconName`; null for the default one. */
export function systemAppIcon(key: string, iconName: string | undefined): SystemAppIcon | null {
  if (Object.hasOwn(BY_KEY, key)) return BY_KEY[key]!;
  if (iconName !== undefined && Object.hasOwn(BY_NAME, iconName)) return BY_NAME[iconName]!;
  return null;
}
