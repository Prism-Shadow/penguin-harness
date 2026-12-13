/**
 * A conversation's row in the sidebar's list, as the kit's session-list block draws it: a
 * `SidebarMenuItem` whose `SidebarMenuButton` carries the live state, the title, the marks and
 * the last-activity time; the time gives way on hover or focus to the row's "more" menu
 * (`SidebarMenuAction`). The same menu opens at the pointer on a right-click, from the keyboard
 * with Shift+F10, and on touch with a long press (the kit's `ContextMenu`).
 *
 * Every mark after the title names itself, in a tooltip and in visually hidden text, so the
 * standing ones stay quiet: the program that opened it, pinned, relayed to a messaging channel,
 * scheduled to run on its own, and work still running in the background. The live state has one
 * reserved box, kept empty when there is nothing to show, so the title never re-flows as a run
 * starts, finishes and is read. Running is quiet (a spinner in the text ink); approvals waiting
 * take the warning ink and their count; an unread reply is a dot.
 */
import { useContext, useState, type DragEvent as ReactDragEvent, type ReactNode } from "react";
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
  Avatar,
  AvatarFallback,
  AvatarImage,
  ContextMenu,
  ContextMenuContent,
  ContextMenuTrigger,
  SidebarMenuButton,
  SidebarMenuItem,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { avatarInitial } from "@prismshadow/penguin-ui";
import { withEntries, MainRowExtensions } from "./index";
import {
  CONTEXT_MENU_ACTIONS,
  GlyphPath,
  LineIcon,
  RegistryIcon,
  RowActionsMenu,
  RowMenuItems,
  S,
  Truncated,
  backgroundSourceMark,
  machineForSession,
  sessionActivityLabel,
  sessionRowActions,
  useAgentAvatarSrc,
  usePageWorkspace,
  writeClipboard,
} from "@prismshadow/penguin-web/internal";
import type {
  OpenPage,
  RowActionItem,
  SessionActivity,
  SessionRowAction,
} from "@prismshadow/penguin-web/internal";

import type { SessionInfo } from "@prismshadow/penguin-server/api";

/** A mark after the title: its icon, its tooltip, and its words for a screen reader. */
function RowMark({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={<span className="flex shrink-0 items-center text-muted-foreground" />}
      >
        {children}
        <span className="sr-only">{label}</span>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The live state's box: always reserved, so the title does not move when a run starts or ends. */
function LiveMark({ activity }: { activity: SessionActivity }) {
  return (
    <span className="flex size-4 shrink-0 items-center justify-center">
      {activity === "running" ? (
        <Spinner aria-label={sessionActivityLabel(activity)} className="size-3.5" />
      ) : activity === "compacting" ? (
        <>
          <LineIcon icon={ChevronsDownUpIcon} box={14} className="text-muted-foreground" />
          <span className="sr-only">{sessionActivityLabel(activity)}</span>
        </>
      ) : activity === "completedUnread" ? (
        <>
          <span aria-hidden className="size-2 rounded-full bg-info" />
          <span className="sr-only">{sessionActivityLabel(activity)}</span>
        </>
      ) : null}
    </span>
  );
}

export function SidebarSessionRow({
  s,
  active,
  activity,
  background,
  pinned,
  lastActive,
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
  /** Agent display name; when set (workspace mode) a small avatar keeps the Agent visible on the row. */
  agentHint?: string;
  /** Manual sort: the row can be drag-reordered (the sidebar wires the handlers below). */
  draggable?: boolean;
  /** Drop indicator edge while another row hovers over this one. */
  dropEdge?: "above" | "below" | null;
  onDragStart?: (e: ReactDragEvent) => void;
  onDragEnd?: () => void;
  onDragOver?: (e: ReactDragEvent) => void;
  onDragLeave?: () => void;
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
  const rowState = { pinned };
  const avatarSrc = useAgentAvatarSrc();
  const extensions = useContext(MainRowExtensions);
  if (extensions === null) throw new Error("Session row mounted outside contributed list");
  const { rows } = extensions;
  const contributedMarks = extensions.marks(s);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  const selectedEntry = rows.sessionEntries.find((entry) => entry.id === openEntry);
  const EntryDialog = selectedEntry?.Dialog;
  const menu: RowActionItem[] = withEntries(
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
  const workspace = usePageWorkspace();
  if (workspace) {
    const id = "chat:" + s.sessionId;
    const page: OpenPage = workspace.layout.pages.find((entry) => entry.id === id) ?? {
      id,
      kind: "session",
      title: s.title ?? S.chat.defaultSessionTitle,
      path: "/chat/" + encodeURIComponent(s.sessionId),
    };
    menu.unshift({
      id: "separate",
      label: S.pageWorkspace.separate,
      icon: <LineIcon icon={ExternalLinkIcon} />,
      onSelect: () => {
        workspace.separate(page);
        onNavigate?.();
      },
    });
  }
  const title = s.title ?? S.chat.defaultSessionTitle;
  const source = backgroundSourceMark(s);
  const approvals = s.pendingApprovalCount;
  const live = <LiveMark activity={activity} />;
  // Any mark after the title: on a phone the time then gives up its room to the title.
  const marked =
    source !== null ||
    pinned ||
    Boolean(contributedMarks.relay) ||
    Boolean(contributedMarks.scheduled) ||
    background > 0 ||
    approvals > 0;
  return (
    <>
      {EntryDialog && <EntryDialog session={s} onClose={() => setOpenEntry(null)} />}
      <ContextMenu>
        <SidebarMenuItem
          {...(draggable
            ? { draggable: true, onDragStart, onDragEnd, onDragOver, onDragLeave, onDrop }
            : {})}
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
                data-title-reveal
                aria-current={active ? "page" : undefined}
                onClick={() => onOpen(s)}
                className="max-md:pe-8"
              />
            }
          >
            {/* Workspace mode: the Agent's avatar leads, since the group no longer names it. */}
            {agentHint !== undefined ? (
              <Avatar className="size-4 rounded-sm">
                <AvatarImage src={avatarSrc(s.agentId, machineForSession(s.sessionId))} alt="" />
                <AvatarFallback className="rounded-sm text-xs">
                  {avatarInitial(agentHint)}
                </AvatarFallback>
              </Avatar>
            ) : (
              live
            )}
            {/* A floor for the title: the marks, the time and the phone's always-shown ⋯ would
                otherwise squeeze it to a character or two. */}
            <Truncated scrollReveal text={title} className="min-w-16 flex-1" />
            {agentHint !== undefined && live}
            {source !== null && (
              <RowMark label={source.sourceLabel}>
                <GlyphPath d={source.sourceGlyph} size={14} />
              </RowMark>
            )}
            {pinned && (
              <RowMark label={S.chat.pinnedSession}>
                <LineIcon icon={PinIcon} box={14} />
              </RowMark>
            )}
            {contributedMarks.relay && (
              <RowMark label={contributedMarks.relay}>
                <LineIcon icon={SendIcon} box={14} />
              </RowMark>
            )}
            {contributedMarks.scheduled && (
              <RowMark label={contributedMarks.scheduled}>
                <LineIcon icon={AlarmClockIcon} box={14} />
              </RowMark>
            )}
            {background > 0 && (
              <RowMark label={S.chat.backgroundTasks(background)}>
                <LineIcon icon={ActivityIcon} box={14} />
              </RowMark>
            )}
            {/* Approvals wait on the person: the one colour on the row, with its count. */}
            {approvals > 0 && (
              <Tooltip>
                <TooltipTrigger
                  render={
                    <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-warning tabular-nums" />
                  }
                >
                  <LineIcon icon={HourglassIcon} box={14} />
                  <span aria-hidden>{approvals}</span>
                  <span className="sr-only">{S.chat.pendingApprovals(approvals)}</span>
                </TooltipTrigger>
                <TooltipContent>{S.chat.pendingApprovals(approvals)}</TooltipContent>
              </Tooltip>
            )}
            {agentHint !== undefined && <span className="sr-only">{agentHint}</span>}
            {/* The time stands at the row's end; on hover or focus the menu button takes its place.
                On a phone a marked row drops it, so the title keeps its room. */}
            {lastActive && (
              <span
                className={cn(
                  "shrink-0 text-xs text-muted-foreground tabular-nums transition-opacity md:group-focus-within/menu-item:opacity-0 md:group-hover/menu-item:opacity-0 md:group-has-aria-expanded/menu-item:opacity-0",
                  marked && "max-md:hidden",
                )}
              >
                {lastActive}
              </span>
            )}
          </ContextMenuTrigger>
          <RowActionsMenu items={menu} />
        </SidebarMenuItem>
        <ContextMenuContent className="min-w-40">
          <RowMenuItems items={menu} kind="context" />
        </ContextMenuContent>
      </ContextMenu>
    </>
  );
}
