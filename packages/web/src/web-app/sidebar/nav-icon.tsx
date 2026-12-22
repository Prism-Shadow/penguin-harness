/**
 * The sidebar's icons (DESIGN.md §Iconography, as the kit site's own sidebar draws them): Kubai,
 * in two of its styles.
 *
 * - Destinations (Agents, the App Center, Models, a company page…) use Kubai's layered colour
 *   style, each in its own accent, so places read apart at a glance. A page names its icon in its
 *   data (`PageData.icon`, a name of the UI package's registry); `destinationIcon` maps that name
 *   to the Kubai drawing, and a name it does not know gets the plain app window.
 * - Controls (new chat, the last conversation, the sidebar toggle, back and forward) use Kubai's
 *   line style, in the text colour.
 *
 * Both styles are drawn 18/16 larger than their layout box (a line icon with its stroke scaled
 * down by as much): Kubai keeps more inner margin than Lucide, and this matches the two by eye.
 * One factor for both styles, so a destination and a control side by side are one size.
 *
 * Neither plays Kubai's hover motion (`trigger="none"`; lib/kubai-runtime.js stops it for every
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

const SCALE = 18 / 16;
const STROKE = 1.75 / SCALE;

/**
 * A destination icon: the page's registry name, drawn in Kubai's colour style. Drawn at the
 * control icons' size (the same 18/16 on the same grid and inner margin, in a layout box of
 * `box`), so a column that mixes the two styles, as the rail does, holds one icon size.
 */
export function DestinationIcon({ name, box = 16 }: { name: string | undefined; box?: number }) {
  const { icon: Icon, color } = destinationIcon(name);
  const size = box * SCALE;
  const inset = (box - size) / 2;
  return (
    <Icon
      aria-hidden
      size={size}
      color={color}
      style={{ width: size, height: size, margin: inset, flexShrink: 0 }}
      trigger="none"
    />
  );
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
  const size = box * SCALE;
  const inset = (box - size) / 2;
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={STROKE}
      style={{ width: size, height: size, margin: inset, flexShrink: 0, ...style }}
      trigger="none"
    />
  );
}
