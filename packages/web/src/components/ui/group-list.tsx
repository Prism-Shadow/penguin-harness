/**
 * The app's side of the grouped Session list, on the kit: the grouping modes and their icons,
 * the stored grouping preference, what the header's "new" button creates in each mode, and the
 * controls the grouped lists share (an icon button with its tooltip). The rows
 * themselves are the kit's Sidebar menu parts.
 *
 * The sidebar's icons are Kubai line (`LineIcon`), as the kit site's session-list block draws
 * them. A contribution names its icon (`RegistryIcon`): the names the list's own contributions use
 * are Kubai too, the others Lucide (lib/named-icons.ts).
 */
import type { ComponentProps, ComponentType, ReactNode, SVGProps } from "react";
import type { KubaiIconComponent, KubaiIconProps } from "kubai-icons-react";
import {
  AlarmClockIcon,
  AppWindowIcon,
  ArchiveIcon,
  ArrowUpDownIcon,
  BotIcon,
  BrainIcon,
  CalendarIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  ClockIcon,
  CopyIcon,
  ExternalLinkIcon,
  EyeIcon,
  FolderIcon,
  FolderOpenIcon,
  FolderPlusIcon,
  GlobeIcon,
  MinusIcon,
  PencilIcon,
  PinIcon,
  PlusIcon,
  PuzzleIcon,
  SearchIcon,
  SendIcon,
  SettingsIcon,
  SquareTerminalIcon,
  TrashIcon,
  XIcon,
} from "kubai-icons-react/line";
import { Button, Tooltip, TooltipContent, TooltipTrigger, cn } from "@prismshadow/penguin-kit";
import { S } from "../../lib/strings";
import { NAMED_ICONS } from "../../lib/named-icons";
import { KUBAI_STROKE, kubaiSize } from "../../lib/kubai-size";
import type { SessionSortMode } from "../../lib/session-order";

/** A Lucide-shaped icon component. */
export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * A Kubai line icon in the sidebar's lists, sized to sit beside Lucide at `box` (kubai-size.ts).
 * The sidebar is PenguinHarness's own, so its controls are Kubai (DESIGN.md §Iconography; the kit
 * site's session-list block).
 */
export function LineIcon({
  icon: Kubai,
  box = 16,
  style,
  ...props
}: { icon: KubaiIconComponent; box?: number } & KubaiIconProps) {
  const { size, style: sized } = kubaiSize(box);
  return (
    <Kubai
      aria-hidden
      size={size}
      strokeWidth={KUBAI_STROKE}
      style={{ ...sized, ...style }}
      {...props}
      // Still: Kubai's hover tween runs far outside the kit's motion tokens (ML6); the icon
      // takes its control's ink, which fades with the control (lib/kubai-runtime.js).
      trigger="none"
    />
  );
}

/** The registry names the sidebar's contributions use, in Kubai line. */
const REGISTRY_LINE: Readonly<Record<string, KubaiIconComponent>> = {
  paperPlane: SendIcon,
  folder: FolderIcon,
  folderOpen: FolderOpenIcon,
  folderPlus: FolderPlusIcon,
  pin: PinIcon,
  pencil: PencilIcon,
  copy: CopyIcon,
  archive: ArchiveIcon,
  trash: TrashIcon,
  externalLink: ExternalLinkIcon,
  gear: SettingsIcon,
  plus: PlusIcon,
  minus: MinusIcon,
  search: SearchIcon,
  robot: BotIcon,
  calendar: CalendarIcon,
  clock: ClockIcon,
  alarmClock: AlarmClockIcon,
  arrowUpDown: ArrowUpDownIcon,
  terminalWindow: SquareTerminalIcon,
  puzzle: PuzzleIcon,
  eye: EyeIcon,
  globe: GlobeIcon,
  brain: BrainIcon,
  appWindow: AppWindowIcon,
  cross: XIcon,
  chevronUp: ChevronUpIcon,
  chevronDown: ChevronDownIcon,
};

/** Whether a page or a plugin that asks for this icon gets one. */
export const isIconName = (name: string | undefined): boolean =>
  name !== undefined && (Object.hasOwn(REGISTRY_LINE, name) || Object.hasOwn(NAMED_ICONS, name));

/** The icon a page or a plugin asks for by name: the sidebar's own set, else Lucide, else nothing. */
export function RegistryIcon({
  name,
  className,
}: {
  name: string | undefined;
  className?: string;
}) {
  if (name === undefined || !isIconName(name)) return null;
  const look = className !== undefined ? { className } : {};
  const Line = REGISTRY_LINE[name];
  if (Line !== undefined) return <LineIcon icon={Line} {...look} />;
  const Named = NAMED_ICONS[name]!;
  return <Named aria-hidden {...look} />;
}

/** Grouping mode of a Session list (persisted; Workspace is the default). */
export type GroupMode = "workspace" | "agent" | "time";

/**
 * Leading icon per grouping mode — the one place these are chosen, read by the list-options menu
 * and the groups' headers, so a row and its option can never wear different icons for the same
 * mode. Each names the thing the list is grouped *into*: a folder for Workspaces, the bot for
 * Agents. Time uses the calendar, deliberately not the clock: that already names the recency
 * SORT one section below in the same menu, and two rows wearing one mark would read as one
 * setting.
 */
export const GROUP_MODE_ICONS: Record<GroupMode, KubaiIconComponent> = {
  workspace: FolderIcon,
  agent: BotIcon,
  time: CalendarIcon,
};

/**
 * Leading icon per sort mode, distinguishing what actually decides the order rather than
 * decorating the rows: a clock for recency, and the opposed arrows of the drag that produces a
 * manual order.
 */
export const SORT_MODE_ICONS: Record<SessionSortMode, KubaiIconComponent> = {
  recent: ClockIcon,
  manual: ArrowUpDownIcon,
};

/**
 * One storage key for every grouped-list surface (sidebar + Trace page): the grouping
 * choice is a single user preference, not a per-page one — switching it anywhere
 * switches it everywhere.
 */
const GROUP_MODE_KEY = "penguin.sidebarGroupMode";

export function initialGroupMode(): GroupMode {
  const stored = localStorage.getItem(GROUP_MODE_KEY);
  return stored === "agent" || stored === "time" ? stored : "workspace";
}

/**
 * Entity the sidebar's "new" header button creates, decided by the grouping mode (the
 * created object follows what the list is grouped by): agent mode → an Agent (the
 * Agents page's existing create dialog), workspace mode → a Workspace (a new-chat
 * draft — there is no Workspace entity on the server; a Workspace comes into being
 * with the conversation created in it, chosen or auto-created on the draft card).
 * Time mode groups into buckets nothing can be created in, so its button falls back to
 * the plain new conversation — the one object every mode's list is made of.
 */
export function newEntityForGroupMode(mode: GroupMode): "agent" | "workspace" | "chat" {
  if (mode === "agent") return "agent";
  return mode === "time" ? "chat" : "workspace";
}

export function storeGroupMode(mode: GroupMode): void {
  localStorage.setItem(GROUP_MODE_KEY, mode);
}

// ----------------------------------------------------------------------------- controls

/**
 * An icon-only control on a list's or a group's header: a ghost icon button named by its
 * tooltip (the words are not on screen). Spread extra props (a menu trigger's) onto it.
 */
export function ListIconButton({
  label,
  tooltip,
  className,
  children,
  ...props
}: Omit<ComponentProps<typeof Button>, "aria-label" | "children"> & {
  /** The accessible name, and the tooltip when `tooltip` is absent. */
  label: string;
  /** The tooltip, when it says more than the name (the name with its shortcut). */
  tooltip?: string;
  children?: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={label}
            className={cn(
              "text-muted-foreground hover:text-foreground aria-expanded:bg-sidebar-accent aria-expanded:text-foreground",
              // A finger's size in the sidebar's list, as its rows have it.
              "in-data-[sidebar=content]:pointer-coarse:size-10",
              className,
            )}
            {...props}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{tooltip ?? label}</TooltipContent>
    </Tooltip>
  );
}
