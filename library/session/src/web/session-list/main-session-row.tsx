/**
 * A conversation's row in the sidebar's list, as the kit's session-list block draws it: a
 * `SidebarMenuItem` whose `SidebarMenuButton` carries the title, the marks, the state and the
 * last-activity time. The same menu opens from the row's "more" button, at the pointer on a
 * right-click, from the keyboard with Shift+F10, and on touch with a long press (the kit's
 * `ContextMenu`).
 *
 * The row reads in columns from its end, so a glance down the list answers "what is running, what
 * waits for me, how old is it":
 *
 * - the time, in a box of one width at the row's edge, its figures tabular and end-aligned. On
 *   hover or focus the "more" button (`SidebarMenuAction`) shows in that same box and the time
 *   fades, so nothing in the row moves and no gutter is kept for the button;
 * - the state, in one box left of the time: running is quiet (a spinner in the text ink),
 *   compacting a mark, an unread reply a dot. Approvals waiting on the person stand left of it, in
 *   the warning ink with their count;
 * - the standing marks before those, always in one order: the program that opened it, pinned,
 *   relayed to a messaging channel, scheduled to run on its own, work still running in the
 *   background. Each names itself in a tooltip and in visually hidden text.
 *
 * In workspace and time modes the Agent's avatar leads the title, revealed only on hover, keyboard
 * focus or an open menu, in a slot that stays reserved so the title never shifts.
 *
 * A row with nothing to mark keeps no box for one: the title takes the width, and a title that is
 * still cut ends in an ellipsis and says itself whole in the button's title (the kit's
 * `SidebarMenuButton` sets it while the label is cut). Nothing scrolls on hover.
 */
import {
  memo,
  useCallback,
  useContext,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type ReactNode,
  type Ref,
} from "react";
import {
  ActivityIcon,
  AlarmClockIcon,
  ChevronsDownUpIcon,
  ExternalLinkIcon,
  HourglassIcon,
  PinIcon,
  SendIcon,
} from "kubai-icons-react/line";
import {
  AgentAvatar,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  MotionItem,
  SidebarMenuButton,
  SidebarMenuItem,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { withEntries, MainRowExtensions } from "./index";
import {
  CONTEXT_MENU_ACTIONS,
  GlyphPath,
  LineIcon,
  RegistryIcon,
  RowActionsMenu,
  RowMenuItems,
  S,
  backgroundSourceMark,
  getLatestPageWorkspace,
  machineForSession,
  sessionActivityLabel,
  sessionRowActions,
  useAgentAvatarSrc,
  writeClipboard,
} from "@prismshadow/penguin-web/internal";
import type {
  OpenPage,
  RowActionItem,
  SessionActivity,
  SessionRowAction,
} from "@prismshadow/penguin-web/internal";

import type { SessionInfo } from "@prismshadow/penguin-server/api";

import { CrossFade, useFadePresence } from "./list-motion";

/**
 * A mark after the title: its icon, its tooltip, and its words for a screen reader. The words are
 * the mark's own name (`role="img"`), not hidden text: the row's button says its cut title whole
 * from the first span that overflows, and a visually hidden span always does.
 */
function RowMark({
  show = true,
  label,
  children,
}: {
  /** Whether the mark is on: it fades in and out instead of popping. */
  show?: boolean;
  label: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  // The words it last said, so a leaving mark fades out still saying them.
  const [said, setSaid] = useState(label);
  if (show && label !== said) setSaid(label);
  const mounted = useFadePresence(ref, show);
  if (!mounted) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            ref={ref}
            role="img"
            aria-label={said}
            data-row-part="mark"
            className="flex shrink-0 items-center text-muted-foreground"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{said}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The state's box, the column left of the time: one width whatever it holds. While there is
 * nothing to say it closes to no width (the row's gap with it) and fades, so the title takes the
 * room back by gliding instead of jumping, and a state arriving opens it the same way. It stays
 * mounted, so a run starting and ending never pops a node in or out of the row.
 */
function LiveMark({ activity }: { activity: SessionActivity }) {
  // The last state it said, so the box can close still saying it.
  const [said, setSaid] = useState(activity);
  if (activity !== null && activity !== said) setSaid(activity);
  const shown = activity ?? said;
  const idle = activity === null;
  return (
    <span
      data-row-part="state"
      {...(idle ? { "aria-hidden": true } : { "data-activity": activity })}
      {...(idle || activity === "running"
        ? {}
        : { role: "img", "aria-label": sessionActivityLabel(activity) })}
      className={cn(
        "flex h-4 w-4 shrink-0 items-center justify-center overflow-hidden [transition:width_var(--duration-spring-spatial-fast)_var(--ease-spring-spatial-fast),margin_var(--duration-spring-spatial-fast)_var(--ease-spring-spatial-fast),opacity_var(--duration-spring-effects-fast)_var(--ease-spring-effects-fast)]",
        // No width and no gap: the row lays out as if the box were not there. The spinner it
        // last held stops turning.
        idle && "-ms-2 w-0 opacity-0 [&_*]:[animation-play-state:paused]",
      )}
    >
      {/* One state turning into another (running, then an unread reply) cross-fades. */}
      {shown !== null && (
        <CrossFade
          inline
          swapKey={shown}
          className="size-4 shrink-0"
          layerClassName="flex items-center justify-center"
        >
          {shown === "running" ? (
            <Spinner aria-label={sessionActivityLabel(shown)} className="size-3.5" />
          ) : shown === "compacting" ? (
            <LineIcon icon={ChevronsDownUpIcon} box={14} className="text-muted-foreground" />
          ) : (
            <span aria-hidden className="size-2 rounded-full bg-info" />
          )}
        </CrossFade>
      )}
    </span>
  );
}

/** The waiting approvals, in the warning ink with their count: fades in and out like the marks. */
function ApprovalsMark({ count }: { count: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [said, setSaid] = useState(count);
  if (count > 0 && count !== said) setSaid(count);
  const mounted = useFadePresence(ref, count > 0);
  if (!mounted || said <= 0) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <span
            ref={ref}
            role="img"
            aria-label={S.chat.pendingApprovals(said)}
            data-row-part="approvals"
            className="flex shrink-0 items-center gap-1 text-xs font-medium text-warning tabular-nums"
          />
        }
      >
        <LineIcon icon={HourglassIcon} box={14} />
        <span aria-hidden>{said}</span>
      </TooltipTrigger>
      <TooltipContent>{S.chat.pendingApprovals(said)}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The time column's width, in the time's own em so it follows the text size: the longest age each
 * language writes (`formatRelativeShort`: "59 分钟前", "12月31日"; "59m", "Dec 31") and no more.
 */
const TIME_COLUMN: Record<"zh" | "en", string> = { zh: "w-[4.75em]", en: "w-[3.5em]" };

const EMPTY_MENU: readonly RowActionItem[] = [];

export const SidebarSessionRow = memo(function SidebarSessionRow({
  ref,
  layoutDependency,
  s,
  active,
  activity,
  background,
  pinned,
  lastActive,
  locale,
  agentHint,
  draggable = false,
  dropEdge = null,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDragLeave,
  onDrop,
  onOpen,
  onNavigate,
  onTogglePin,
  onRename,
  onMessaging,
  onDelete,
  onArchive,
}: {
  /** The row's element, for the list's MotionList (it lifts a leaving row out of the flow). */
  ref?: Ref<HTMLElement>;
  /**
   * The list's set of rows (`rowSet`): the MotionList moves the row only when it changes, an
   * insert or a removal. A pure reorder is GlidingRows' (it glides off the main thread).
   */
  layoutDependency?: string;
  s: SessionInfo;
  active: boolean;
  /** Busy / settled-read / settled-unread / never-ran, already resolved by sessionRowActivity. */
  activity: SessionActivity;
  /** Background tasks the Session still owns (sessionBackgroundTasks); 0 draws no mark. */
  background: number;
  /** Row is pinned (bubbled to its group's top; a pin mark after the title). */
  pinned: boolean;
  /** Compact last-active time in the interface language. */
  lastActive: string;
  /** The interface language: it sets how wide the time's column is. */
  locale: "zh" | "en";
  /** Agent display name; when set (workspace and time modes) the row's lead slot holds the Agent's avatar, shown on hover and keyboard focus; else the slot stays empty. */
  agentHint?: string;
  /** Manual sort: the row can be drag-reordered (the sidebar wires the handlers below). */
  draggable?: boolean;
  /** Drop indicator edge while another row hovers over this one. */
  dropEdge?: "above" | "below" | null;
  onDragStart?: (e: ReactDragEvent) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: ReactDragEvent) => void;
  onDragLeave?: (e: ReactDragEvent) => void;
  onDrop?: (e: ReactDragEvent) => void;
  onOpen: (s: SessionInfo) => void;
  onNavigate?: () => void;
  onTogglePin: (s: SessionInfo) => void;
  onRename: (s: SessionInfo) => void;
  onMessaging: (s: SessionInfo) => void;
  onDelete: (s: SessionInfo) => void;
  onArchive: (s: SessionInfo) => void;
}) {
  /** Run one action on this Session (the menu has closed first). */
  const run = (action: SessionRowAction) => {
    const handler: Record<SessionRowAction, (x: SessionInfo) => void> = {
      pin: onTogglePin,
      rename: onRename,
      // The menu closes under the reader, so a toast is the confirmation that survives it —
      // once the write has landed.
      copy: (x) => {
        void writeClipboard(x.sessionId).then((ok) => ok && toast.success(S.common.copied));
      },
      messaging: onMessaging,
      archive: onArchive,
      delete: onDelete,
    };
    handler[action](s);
  };
  // (rowState built lazily inside buildMenu)
  const avatarSrc = useAgentAvatarSrc();
  const extensions = useContext(MainRowExtensions);
  if (extensions === null) throw new Error("Session row mounted outside contributed list");
  const { rows } = extensions;
  const contributedMarks = extensions.marks(s);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  // The context menu counts as open until its exit ends: focus comes back to the row only then,
  // so the time would otherwise fade back in for that moment and straight out again.
  // Keep Base UI ContextMenu mounted (touch long-press, edge flip, keyboard Shift+F10/ContextMenu)
  // and lazy-mount only ContextMenuContent while open or exiting.
  const [menuShown, setMenuShown] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const selectedEntry = rows.sessionEntries.find((entry) => entry.id === openEntry);
  const EntryDialog = selectedEntry?.Dialog;
  // Build menu items lazily only while a menu is open, and read the latest PageWorkspace snapshot
  // on demand so switching sessions never subscribes all 40+ sidebar rows to workspace changes.
  const buildMenu = useCallback((): RowActionItem[] => {
    const rowState = { pinned };
    const items: RowActionItem[] = withEntries(
      sessionRowActions(CONTEXT_MENU_ACTIONS, rowState, run).filter(
        (item) => !rows.sessionEntries.some((entry) => entry.id === item.id),
      ),
      rows.sessionEntries.map((entry) => ({
        id: entry.id,
        label: entry.label(),
        icon: <RegistryIcon name={entry.icon} />,
        onSelect: () => setOpenEntry(entry.id),
      })),
    );
    const workspace = getLatestPageWorkspace();
    if (workspace) {
      const id = "chat:" + s.sessionId;
      const page: OpenPage = workspace.layout.pages.find((entry) => entry.id === id) ?? {
        id,
        kind: "session",
        title: s.title ?? S.chat.defaultSessionTitle,
        path: "/chat/" + encodeURIComponent(s.sessionId),
      };
      items.unshift({
        id: "separate",
        label: S.pageWorkspace.separate,
        icon: <LineIcon icon={ExternalLinkIcon} />,
        onSelect: () => {
          workspace.separate(page);
          onNavigate?.();
        },
      });
    }
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pinned, rows.sessionEntries, s, onNavigate, onTogglePin, onRename, onMessaging, onDelete, onArchive]);
  const contextItems = menuShown ? buildMenu() : EMPTY_MENU;
  const title = s.title ?? S.chat.defaultSessionTitle;
  const timeColumn = TIME_COLUMN[locale];
  const source = backgroundSourceMark(s);
  const approvals = s.pendingApprovalCount;
  // Any mark or state after the title: on a phone, where the "more" button is always shown and
  // keeps its own gutter, the time then gives up its room to the title, and the states of every
  // row still stand in one column, at the gutter's edge.
  const marked =
    activity !== null ||
    source !== null ||
    pinned ||
    Boolean(contributedMarks.relay) ||
    Boolean(contributedMarks.scheduled) ||
    background > 0 ||
    approvals > 0;
  return (
    <>
      {EntryDialog && <EntryDialog session={s} onClose={() => setOpenEntry(null)} />}
      {/* The row's place in the list's MotionList: it fades in where it lands, out as it
          leaves, and glides when the order changes. */}
      <ContextMenu
        onOpenChange={(open) => {
          if (open) setMenuShown(true);
        }}
        onOpenChangeComplete={(open) => {
          if (!open) setMenuShown(false);
        }}
      >
        <MotionItem
          ref={ref}
          // motion's own prop, passed through to the row's motion element.
          {...({ layoutDependency } as object)}
          render={
            <SidebarMenuItem
              data-menu-open={menuShown || actionsMenuOpen || undefined}
              {...(draggable
                ? { draggable: true, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop }
                : {})}
            />
          }
          className={cn(draggable && "cursor-grab")}
        >
          {/* The drop line: the edge a dragged row would land on. */}
          {dropEdge !== null && (
            <span
              aria-hidden
              className={cn(
                "pointer-events-none absolute inset-x-2 h-0.5 rounded-full bg-primary",
                dropEdge === "above" ? "-top-px" : "-bottom-px",
              )}
            />
          )}
          <ContextMenuTrigger
            render={
              <SidebarMenuButton
                isActive={active}
                data-testid="session-row"
                data-session-id={s.sessionId}
                aria-current={active ? "page" : undefined}
                onClick={() => onOpen(s)}
                // No gutter for the "more" button where it shows on hover: it takes the time's box.
                // A marked row in a narrow list has no time box (below), so there it keeps the
                // kit's gutter and the button never lands on the state.
                className={marked ? "md:@min-[17rem]/session-list:pe-2" : "md:pe-2"}
              />
            }
          >
            {/* Workspace and time modes: the Agent's avatar leads, since the group no longer
                names it. It shows only while the row is hovered, focused from the keyboard or
                holding its menu open, and fades in its own slot, which stays reserved at rest so
                the title never moves; on touch, where nothing hovers, it stays hidden. Agent mode
                keeps the slot empty, so every title starts where its group head's name does. */}
            {agentHint !== undefined ? (
              <span
                role="img"
                aria-label={agentHint}
                data-row-part="avatar"
                className="flex shrink-0 opacity-0 transition-opacity group-hover/menu-item:opacity-100 group-has-focus-visible/menu-item:opacity-100 group-data-menu-open/menu-item:opacity-100"
              >
                <AgentAvatar
                  id={s.agentId}
                  src={avatarSrc(s.agentId, machineForSession(s.sessionId))}
                  size={16}
                />
              </span>
            ) : (
              // The avatar's own 16px, so the titles of every mode start on one line.
              <span aria-hidden className="shrink-0" style={{ width: 16 }} />
            )}
            {/* A floor for the title: the marks, the time and the phone's always-shown ⋯ would
                otherwise squeeze it to a character or two. */}
            <span
              data-row-part="title"
              className="min-w-16 flex-1 truncate @max-[17rem]/session-list:min-w-12"
            >
              {title}
            </span>
            {source !== null && (
              <RowMark label={source.sourceLabel}>
                <GlyphPath d={source.sourceGlyph} size={14} />
              </RowMark>
            )}
            <RowMark show={pinned} label={S.chat.pinnedSession}>
              <LineIcon icon={PinIcon} box={14} />
            </RowMark>
            <RowMark show={Boolean(contributedMarks.relay)} label={contributedMarks.relay || ""}>
              <LineIcon icon={SendIcon} box={14} />
            </RowMark>
            <RowMark
              show={Boolean(contributedMarks.scheduled)}
              label={contributedMarks.scheduled || ""}
            >
              <LineIcon icon={AlarmClockIcon} box={14} />
            </RowMark>
            <RowMark show={background > 0} label={S.chat.backgroundTasks(background)}>
              <LineIcon icon={ActivityIcon} box={14} />
            </RowMark>
            {/* Approvals wait on the person: the one colour on the row, with its count. */}
            <ApprovalsMark count={approvals} />
            <LiveMark activity={activity} />
            {/* The time's column: one width for every row (the longest age the language writes),
                end-aligned at the row's edge, so the states left of it line up too. On hover or
                focus the menu button shows in this box and the time fades. On a phone, and in a
                list narrower than 17rem (the sidebar dragged toward its minimum), a marked row
                drops it, so the title, the marks and the state keep their room and nothing is
                cut by the row's edge. */}
            {lastActive && (
              <span
                data-row-part="time"
                className={cn(
                  "shrink-0 text-end text-xs whitespace-nowrap text-muted-foreground tabular-nums transition-opacity md:group-focus-within/menu-item:opacity-0 md:group-hover/menu-item:opacity-0 md:group-data-menu-open/menu-item:opacity-0",
                  timeColumn,
                  marked && "max-md:hidden @max-[17rem]/session-list:hidden",
                )}
              >
                {lastActive}
              </span>
            )}
          </ContextMenuTrigger>
          <RowActionsMenu getItems={buildMenu} onOpenChange={setActionsMenuOpen} />
        </MotionItem>
        {menuShown && (
          <ContextMenuContent className="min-w-40">
            <RowMenuItems items={contextItems} kind="context" />
          </ContextMenuContent>
        )}
      </ContextMenu>
    </>
  );
});
