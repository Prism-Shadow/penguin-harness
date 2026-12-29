/**
 * A conversation's row in the sidebar's list: its title, heavier with an unread reply, and at its
 * end at most one mark (row-glyph.ts). One menu opens from the "more" button, a right-click,
 * Shift+F10 and a long press. The mark stays on hover, for its tooltip: "more" stands in a box
 * before it that the row keeps empty, or takes the end box of a row with no mark, so nothing moves
 * as it shows. The Agent is in the row's accessible name only.
 */
import { memo, useCallback, useContext, useState } from "react";
import { AlarmClockIcon, MessageSquareDotIcon, PinIcon, SendIcon } from "kubai-icons-react/line";
import {
  ContextMenuTrigger,
  MotionItem,
  SidebarMenuButton,
  SidebarMenuItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
} from "@prismshadow/penguin-kit";
import { MainRowExtensions } from "./index";
import { conversationMenu } from "./menus";
import {
  LineIcon,
  RowActionsMenu,
  ROW_MENU_MARK,
  RowContextMenu,
  S,
  WorkMark,
  backgroundSourceMark,
  sessionActivityLabel,
  sessionWorkLabel,
  useLastingMark,
} from "@prismshadow/penguin-web/internal";
import type { RowActionItem, SessionActivity } from "@prismshadow/penguin-web/internal";

import type { SessionInfo } from "@prismshadow/penguin-server/api";

import { CrossFade } from "./list-motion";
import { ICON_BOX } from "./list-parts";
import { glyphUrgency, rowGlyph, type RowGlyph } from "./row-glyph";

/** What a mark says, for its tooltip and a screen reader. */
export function glyphLabel(glyph: RowGlyph): string {
  switch (glyph.kind) {
    case "approvals":
    case "running":
    case "compacting":
    case "background":
      return sessionWorkLabel(glyph);
    case "unread":
      return sessionActivityLabel("completedUnread");
    case "pinned":
      return S.chat.pinnedSession;
    default:
      return glyph.label;
  }
}

/** The mark's drawing: what goes on as every list draws it, else a line icon of its own shape. */
function GlyphMark({ glyph }: { glyph: RowGlyph }) {
  switch (glyph.kind) {
    case "approvals":
    case "running":
    case "compacting":
    case "background":
      return <WorkMark kind={glyph.kind} />;
    case "unread":
      return <LineIcon icon={MessageSquareDotIcon} box={14} className="text-info" />;
    case "scheduled":
      return <LineIcon icon={AlarmClockIcon} box={14} className="text-muted-foreground" />;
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
 * button's cut-title hint never reads it as the title), one cross-fading into another. Without a
 * mark it stays empty for the "more" button, but not on a phone, where the button keeps its own
 * gutter.
 */
function TrailingGlyph({ glyph }: { glyph: RowGlyph | null }) {
  const label = glyph === null ? "" : glyphLabel(glyph);
  return (
    <span
      data-row-part="glyph"
      {...(glyph === null ? { "aria-hidden": true } : { "data-glyph": glyph.kind })}
      className={cn(
        "flex w-5 shrink-0 items-center justify-center",
        glyph === null && "max-md:hidden pointer-coarse:hidden",
      )}
    >
      <CrossFade
        inline
        // The drawing, not its words: a count that changes redraws nothing.
        swapKey={glyph?.kind ?? ""}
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

/**
 * Where the "more" button stands on a row with a mark, from `md` up: in the box before it (the
 * row's end padding, the mark's box and the gap: 1 + 5 + 2 units).
 */
const MARKED_ACTION = "md:right-8 pointer-coarse:right-0";

export const SidebarSessionRow = memo(function SidebarSessionRow({
  inPlace = false,
  s,
  active,
  activity,
  background,
  pinned,
  gone = false,
  agentHint,
  movable = false,
  onOpen,
  acts,
}: {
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
   * Archived or deleted elsewhere; the row keeps its place, dimmed and dead, until the reader's
   * hand is off the list (held-list.ts).
   */
  gone?: boolean;
  /** Agent display name, where the group does not name it (workspace and time modes): the row's accessible name says it after the title. */
  agentHint?: string;
  /** Manual sort: the row can be dragged to another place (main-sidebar-render-rows.tsx). */
  movable?: boolean;
  onOpen: (s: SessionInfo) => void;
  /** What its menu does (conversation-acts.tsx). */
  acts: (s: SessionInfo) => Parameters<typeof conversationMenu>[1]["run"];
}) {
  const extensions = useContext(MainRowExtensions);
  if (extensions === null) throw new Error("Session row mounted outside contributed list");
  const { rows } = extensions;
  const contributedMarks = extensions.marks(s);
  const [openEntry, setOpenEntry] = useState<string | null>(null);
  // The context menu counts as open until its exit ends: focus comes back to the row only then,
  // so the mark would otherwise fade back in for that moment and straight out again.
  const [menuShown, setMenuShown] = useState(false);
  const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
  const selectedEntry = rows.sessionEntries.find((entry) => entry.id === openEntry);
  const EntryDialog = selectedEntry?.Dialog;
  // Built only as a menu opens; the acts read the page then, so switching conversations never
  // subscribes the sidebar's rows to it.
  const buildMenu = useCallback(
    (): RowActionItem[] =>
      conversationMenu(s, {
        pinned,
        run: acts(s),
        entries: rows.sessionEntries,
        onEntry: setOpenEntry,
      }),
    [pinned, rows.sessionEntries, s, acts],
  );
  const title = s.title ?? S.chat.defaultSessionTitle;
  const glyph = useLastingMark(
    rowGlyph({
      approvals: s.pendingApprovalCount,
      activity,
      scheduled: contributedMarks.scheduled,
      relay: contributedMarks.relay,
      background,
      pinned,
      source: backgroundSourceMark(s),
    }),
    glyphUrgency,
  );
  // The visible title first, then what the eye gets elsewhere: the Agent, and the mark's words.
  const name = [title, agentHint, glyph === null ? undefined : glyphLabel(glyph)]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      {EntryDialog && <EntryDialog session={s} onClose={() => setOpenEntry(null)} />}
      <RowContextMenu getItems={buildMenu} onShownChange={setMenuShown}>
        {/* The MotionList only fades it: what glides is glide.tsx's, which tells it of no change. */}
        <MotionItem
          layoutDependency=""
          fadeIn={!inPlace}
          render={
            <SidebarMenuItem
              data-menu-open={menuShown || actionsMenuOpen || undefined}
              {...(gone ? { inert: true, "data-gone": true } : {})}
            />
          }
          className={cn(movable && "cursor-grab", gone && "opacity-50")}
        >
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
                // From `md` up the "more" button takes a box inside the row; on a phone it always
                // shows, in a gutter.
                className={cn("max-md:pe-7 md:pe-1 pointer-coarse:pe-10", ROW_MENU_MARK)}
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
            {glyph !== null && (
              <span aria-hidden className="w-5 shrink-0 max-md:hidden pointer-coarse:hidden" />
            )}
            <TrailingGlyph glyph={glyph} />
          </ContextMenuTrigger>
          <RowActionsMenu
            getItems={buildMenu}
            onOpenChange={setActionsMenuOpen}
            {...(glyph !== null ? { className: MARKED_ACTION } : {})}
          />
        </MotionItem>
      </RowContextMenu>
    </>
  );
});
