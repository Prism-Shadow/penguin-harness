/**
 * A conversation's row in the sidebar's list: a plain indented line, the kit's `SidebarMenuItem`
 * whose `SidebarMenuButton` carries the title and, at its end, at most one mark (row-glyph.ts:
 * approvals waiting, running, compacting, an unread reply, then the standing facts). The current
 * row is the kit's soft fill. The same menu opens from the row's "more" button, at the pointer on
 * a right-click, from the keyboard with Shift+F10, and on touch with a long press (the kit's
 * `ContextMenu`).
 *
 * The mark stays on screen on hover, so its tooltip can say what it means. The "more" button,
 * shown on hover, keyboard focus or an open menu, stands in a box before the mark, which a marked
 * row keeps empty for it; on a row with no mark it takes the empty end box. Either way nothing in
 * the row moves when it shows. On a phone, where the button always shows and keeps its own gutter,
 * the mark stands just before it, and a row with no mark keeps no box for one.
 *
 * The title starts one icon in, under its folder's name, and is heavier while the row has an unread
 * reply. A cut title ends in an ellipsis and says itself whole on hover (the kit's
 * `SidebarMenuButton` sets its title while the label is cut). The Agent is not drawn: the row's
 * accessible name says it after the title.
 */
import {
  memo,
  useCallback,
  useContext,
  useState,
  type DragEvent as ReactDragEvent,
  type Ref,
} from "react";
import {
  ActivityIcon,
  AlarmClockIcon,
  ChevronsDownUpIcon,
  CircleCheckIcon,
  ExternalLinkIcon,
  HourglassIcon,
  PinIcon,
  SendIcon,
} from "kubai-icons-react/line";
import {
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
  LineIcon,
  RegistryIcon,
  RowActionsMenu,
  RowMenuItems,
  S,
  backgroundSourceMark,
  getLatestPageWorkspace,
  sessionActivityLabel,
  sessionRowActions,
  writeClipboard,
} from "@prismshadow/penguin-web/internal";
import type {
  OpenPage,
  RowActionItem,
  SessionActivity,
  SessionRowAction,
} from "@prismshadow/penguin-web/internal";

import type { SessionInfo } from "@prismshadow/penguin-server/api";

import { CrossFade } from "./list-motion";
import { ICON_BOX } from "./list-parts";
import { rowGlyph, type RowGlyph } from "./row-glyph";

/** What a mark says, for its tooltip and a screen reader. */
export function glyphLabel(glyph: RowGlyph): string {
  switch (glyph.kind) {
    case "approvals":
      return S.chat.pendingApprovals(glyph.count);
    case "running":
    case "compacting":
      return sessionActivityLabel(glyph.kind);
    case "unread":
      return sessionActivityLabel("completedUnread");
    case "background":
      return S.chat.backgroundTasks(glyph.count);
    case "pinned":
      return S.chat.pinnedSession;
    default:
      return glyph.label;
  }
}

/** The mark's drawing: a spinner for live work, else a line icon, each kind its own shape. */
function GlyphMark({ glyph }: { glyph: RowGlyph }) {
  switch (glyph.kind) {
    case "approvals":
      // The warning tone mixed halfway to the ink (the kit's warning badge mixes its text so): a
      // pack's warning is a fill-grade tone, under 3:1 on a light sidebar alone; half holds
      // 3.1:1 on the selected fill in every pack.
      return (
        <LineIcon
          icon={HourglassIcon}
          box={14}
          className="text-[color-mix(in_oklab,var(--warning)_50%,var(--foreground))]"
        />
      );
    case "running":
      return <Spinner aria-hidden className="size-3.5 text-muted-foreground" />;
    case "compacting":
      return <LineIcon icon={ChevronsDownUpIcon} box={14} className="text-muted-foreground" />;
    case "unread":
      return <LineIcon icon={CircleCheckIcon} box={14} className="text-info" />;
    case "scheduled":
      return <LineIcon icon={AlarmClockIcon} box={14} className="text-muted-foreground" />;
    case "background":
      return <LineIcon icon={ActivityIcon} box={14} className="text-muted-foreground" />;
    case "relay":
      return <LineIcon icon={SendIcon} box={14} className="text-muted-foreground" />;
    case "pinned":
      return <LineIcon icon={PinIcon} box={14} className="text-muted-foreground" />;
    case "source":
      return <LineIcon icon={glyph.icon} box={14} className="text-muted-foreground" />;
  }
}

/**
 * The row's end box: the mark, named by its tooltip and its `aria-label` (`role="img"`, so the
 * button's cut-title hint never reads it as the title), or nothing. One mark turning into another
 * (running, then an unread reply) cross-fades in place. It stays on screen while the row is
 * hovered, so its tooltip can say what it means: the "more" button stands in the box before it
 * (MARKED_ACTION). A row with no mark keeps the box empty for the "more" button, except on a
 * phone, where the button keeps its own gutter and an empty box would only cost the title room.
 */
function TrailingGlyph({ glyph }: { glyph: RowGlyph | null }) {
  const label = glyph === null ? "" : glyphLabel(glyph);
  return (
    <span
      data-row-part="glyph"
      {...(glyph === null ? { "aria-hidden": true } : { "data-glyph": glyph.kind })}
      className={cn(
        "flex w-5 shrink-0 items-center justify-center",
        glyph === null && "max-md:hidden",
      )}
    >
      <CrossFade
        inline
        swapKey={glyph === null ? "" : `${glyph.kind}:${label}`}
        className="size-4 shrink-0"
        layerClassName="flex items-center justify-center"
      >
        {glyph !== null && (
          <Tooltip>
            <TooltipTrigger
              render={
                <span role="img" aria-label={label} className="flex items-center justify-center" />
              }
            >
              <GlyphMark glyph={glyph} />
            </TooltipTrigger>
            <TooltipContent>{label}</TooltipContent>
          </Tooltip>
        )}
      </CrossFade>
    </span>
  );
}

const EMPTY_MENU: readonly RowActionItem[] = [];

/**
 * Where the "more" button stands on a row with a mark: in the box before the mark (the row's end
 * padding, the mark's box and the gap: 1 + 5 + 2 units), which the row keeps empty for it from
 * `md` up, so the title never moves when the button shows. On a phone it keeps the kit's place,
 * after the mark, in the row's gutter.
 */
const MARKED_ACTION = "md:right-8";

export const SidebarSessionRow = memo(function SidebarSessionRow({
  ref,
  layoutDependency,
  inPlace = false,
  s,
  active,
  activity,
  background,
  pinned,
  moving = false,
  gone = false,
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
  /** The row takes a place its list already showed (gradual-rows.tsx): it is there without a fade. */
  inPlace?: boolean;
  s: SessionInfo;
  active: boolean;
  /** Busy / settled-read / settled-unread / never-ran, already resolved by sessionRowActivity. */
  activity: SessionActivity;
  /** Background tasks the Session still owns (sessionBackgroundTasks); 0 draws no mark. */
  background: number;
  /** Row is pinned (bubbled to its group's top; the pin is its mark when it has nothing else to say). */
  pinned: boolean;
  /**
   * The row is to change its place, or just did: the list never keeps its view by it. A browser
   * holds the first row on screen in its place, and would follow this one up the list.
   */
  moving?: boolean;
  /**
   * The conversation was archived or deleted elsewhere, and the row only keeps its place until the
   * reader's hand is off the list (held-list.ts): dimmed, and nothing in it can be pressed.
   */
  gone?: boolean;
  /** Agent display name, where the group does not name it (workspace and time modes): the row's accessible name says it after the title. */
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
  const extensions = useContext(MainRowExtensions);
  if (extensions === null) throw new Error("Session row mounted outside contributed list");
  const { rows } = extensions;
  const contributedMarks = extensions.marks(s);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  // The context menu counts as open until its exit ends: focus comes back to the row only then,
  // so the mark would otherwise fade back in for that moment and straight out again.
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
  }, [
    pinned,
    rows.sessionEntries,
    s,
    onNavigate,
    onTogglePin,
    onRename,
    onMessaging,
    onDelete,
    onArchive,
  ]);
  const contextItems = menuShown ? buildMenu() : EMPTY_MENU;
  const title = s.title ?? S.chat.defaultSessionTitle;
  const glyph = rowGlyph({
    approvals: s.pendingApprovalCount,
    activity,
    scheduled: contributedMarks.scheduled,
    relay: contributedMarks.relay,
    background,
    pinned,
    source: backgroundSourceMark(s),
  });
  // The visible title first, then what the eye gets elsewhere: the Agent, and the mark's words.
  const name = [title, agentHint, glyph === null ? undefined : glyphLabel(glyph)]
    .filter(Boolean)
    .join(", ");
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
          fadeIn={!inPlace}
          // motion's own prop, passed through to the row's motion element.
          {...({ layoutDependency } as object)}
          render={
            <SidebarMenuItem
              data-menu-open={menuShown || actionsMenuOpen || undefined}
              {...(moving ? { style: { overflowAnchor: "none" } } : {})}
              {...(gone ? { inert: true, "data-gone": true } : {})}
              {...(draggable
                ? { draggable: true, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop }
                : {})}
            />
          }
          className={cn(draggable && "cursor-grab", gone && "opacity-50")}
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
                size="compact"
                aria-label={name}
                // From `md` up the "more" button takes a box inside the row (the empty end box, or
                // the one before the mark), so the row keeps no gutter for it; on a phone it always
                // shows, so the row keeps a gutter for it and the mark stands just before it.
                className="max-md:pe-7 md:pe-1"
              />
            }
          >
            {/* One icon in, so the title starts under its folder's name. */}
            <span aria-hidden className="shrink-0" style={ICON_BOX} />
            <span
              data-row-part="title"
              className={cn(
                "min-w-0 flex-1 truncate",
                // By ink as well as weight: a theme's font may stop at medium (MiSans does).
                activity === "completedUnread"
                  ? "font-semibold"
                  : !active && "text-sidebar-foreground/80",
              )}
            >
              {title}
            </span>
            {/* The "more" button's box, kept on a row with a mark (MARKED_ACTION). */}
            {glyph !== null && <span aria-hidden className="w-5 shrink-0 max-md:hidden" />}
            <TrailingGlyph glyph={glyph} />
          </ContextMenuTrigger>
          <RowActionsMenu
            getItems={buildMenu}
            onOpenChange={setActionsMenuOpen}
            {...(glyph !== null ? { className: MARKED_ACTION } : {})}
          />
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
