/**
 * The app's side of the grouped Session list, on the kit: the grouping modes and their icons,
 * the stored grouping preference, what the header's "new" button creates in each mode, and the
 * controls the grouped lists share (an icon button with its tooltip, the group pager). The rows
 * themselves are the kit's Sidebar menu parts.
 *
 * The sidebar's icons are Kubai line (`LineIcon`), as the kit site's session-list block draws
 * them. A contribution names its icon by the app's registry name (`RegistryIcon` maps the names
 * the list's contributions use) or hands over a registry drawing's path data (`GlyphPath`, for
 * surfaces outside the sidebar), which keeps the registry's 24-unit grid.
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
  ChevronLeftIcon,
  ChevronRightIcon,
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
import {
  Button,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { S } from "../../lib/strings";
import { glyphOf } from "../../lib/nav-icons";
import type { SessionSortMode } from "../../lib/session-order";

/** A Lucide-shaped icon component. */
export type IconComponent = ComponentType<SVGProps<SVGSVGElement>>;

/**
 * A registry drawing by its path data, at the size the kit gives an icon in its slot (or
 * `size`): 24-unit grid, stroked in the current ink, like Lucide. For a glyph a contribution
 * hands over as path data, such as a Session tool's mark.
 */
export function GlyphPath({ d, size, className }: { d: string; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...(size !== undefined ? { width: size, height: size } : {})}
      className={cn("shrink-0", className)}
    >
      <path d={d} />
    </svg>
  );
}

/** A registry drawing at a pixel size: the grouped lists' older spelling of `GlyphPath`. */
export function Icon({ d, size = 16 }: { d: string; size?: number }) {
  return <GlyphPath d={d} size={size} />;
}

/*
 * The sidebar is PenguinHarness's own, so its controls are Kubai line icons (DESIGN.md
 * §Iconography; the kit site's session-list block). Kubai draws with more inner margin than
 * Lucide, so a line icon renders 18/16 larger with its stroke scaled down by as much, and a
 * negative margin keeps its layout box at `box`.
 */
const LINE_SCALE = 18 / 16;
const LINE_STROKE = 1.75 / LINE_SCALE;

/** A Kubai line icon in the sidebar's lists, sized to sit beside Lucide at `box` px. */
export function LineIcon({
  icon: Kubai,
  box = 16,
  style,
  ...props
}: { icon: KubaiIconComponent; box?: number } & KubaiIconProps) {
  const size = box * LINE_SCALE;
  const inset = (box - size) / 2;
  return (
    <Kubai
      aria-hidden
      size={size}
      strokeWidth={LINE_STROKE}
      style={{ width: size, height: size, margin: inset, flexShrink: 0, ...style }}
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

/**
 * An icon a contribution names by the registry's name: its Lucide drawing where the list knows
 * one (Kubai line), else the registry's own drawing (nothing for a name the registry lacks either).
 */
export function RegistryIcon({ name, className }: { name: string | undefined; className?: string }) {
  const Line = name !== undefined ? REGISTRY_LINE[name] : undefined;
  if (Line !== undefined) return <LineIcon icon={Line} {...(className !== undefined ? { className } : {})} />;
  const d = glyphOf(name);
  return d === "" ? null : <GlyphPath d={d} {...(className !== undefined ? { className } : {})} />;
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

/**
 * The pager under the sidebar's grouped list (it renders at most SIDEBAR_GROUP_PAGE_SIZE groups
 * per page), in words that say it steps through groups rather than pages of rows. Rendered only
 * by callers that already know there is more than one page.
 */
export function GroupPager({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  return (
    <div className="mt-1 flex items-center justify-center gap-1">
      <ListIconButton
        label={S.chat.prevGroupPage}
        disabled={page <= 0}
        onClick={() => onChange(page - 1)}
      >
        <LineIcon icon={ChevronLeftIcon} />
      </ListIconButton>
      <span
        aria-live="polite"
        aria-label={S.chat.groupPagePosition(page + 1, pageCount)}
        className="min-w-10 text-center text-xs font-medium text-muted-foreground tabular-nums"
      >
        {`${page + 1}/${pageCount}`}
      </span>
      <ListIconButton
        label={S.chat.nextGroupPage}
        disabled={page >= pageCount - 1}
        onClick={() => onChange(page + 1)}
      >
        <LineIcon icon={ChevronRightIcon} />
      </ListIconButton>
    </div>
  );
}
