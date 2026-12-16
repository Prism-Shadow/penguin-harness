/**
 * The Desks and Temporary groups under the company sidebar's channel list, and the collapsed
 * rail's twins.
 *
 * Desks: one row per employee, in chart order, expanded by default: the organization's people
 * are its primary objects, and a desk is where a person is talked to. Every employee has a desk
 * session from the moment it is hired, so a row normally carries one; a row whose id these
 * caches have not learned yet still stands there and opens the desk on click, exactly as the
 * org chart's card does.
 *
 * Temporary: ticket sessions have no group of their own. Each exists because a ticket started
 * it, and it is opened from that ticket's dialog. The ones opened from there are listed below the
 * desks, newest first, until the reader removes one with its ✕ or all of them with the header's
 * "Close all"; the group shows only while it lists something (temp-session.ts).
 *
 * An employee whose Agent was deleted keeps its row, dimmed and inert, its hint saying why:
 * the employee is still in the chart until a person makes it leave, and there is no desk to
 * open — a click must never land in somebody else's conversation instead.
 *
 * A row that names a desk session carries a row menu (right-click or press-and-hold, and the
 * hover ellipsis), pared down to the two actions an organization leaves to the reader: copy the
 * Session id, and bind the desk to a messaging bot. A desk's title and its lifecycle are the
 * organization's — the employee names it, hiring and firing open and close it — so rename,
 * archive, delete and pin are not offered here. The binding's own indicator is read from the
 * organization's sessions route, which marks a desk the way the Session's own row is marked;
 * the session list store never holds a desk, so it cannot say.
 *
 * The group reads the company store's caches (the organization's chart and its sessions
 * route), so opening it costs no request; the session the shell is on is marked in place. The
 * run marks come from the session list's live statuses wherever it holds the row — those
 * caches are only re-read on an organization event, and a run ending publishes none
 * (org-sessions.ts).
 *
 * Built from the kit's Sidebar parts with Kubai line marks (sidebar-glyph.tsx); the row menus are
 * the kit's ContextMenu and DropdownMenu.
 */
import { useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import {
  Alert,
  AlertAction,
  AlertDescription,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSkeleton,
  SidebarSeparator,
  Spinner,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
} from "@prismshadow/penguin-kit";
import {
  ChevronDownIcon,
  CircleAlertIcon,
  CopyIcon,
  MoreHorizontalIcon,
  SendIcon,
  XIcon,
} from "kubai-icons-react/line";
import {
  api,
  S,
  sessionActivityLabel,
  useAuth,
  useProject,
  useLiveSessionStatuses,
  writeClipboard,
  orgKey,
  toastApiError,
} from "@prismshadow/penguin-web/internal";

import { MessagingBindingModal } from "@prismshadow/penguin-library-messaging/web";

import { usePresence } from "@prismshadow/penguin-library-workspace/web/motion";
import { useCompany } from "./company-state";

import { EmployeeAvatar, FACE_PX } from "./employee-avatar";
import { SidebarGlyph } from "./sidebar-glyph";
import {
  deskRowLabel,
  deskRows,
  orgRowActivity,
  ticketSessionTitles,
  type OrgDeskRow,
} from "./org-sessions";

import {
  dismissAllTempSessions,
  dismissTempSession,
  tempSessionRows,
  useTempSessions,
  type TempSessionRow,
} from "./temp-session";

/** The two things a reader may do to a desk's Session. */
type DeskAction = "copy" | "messaging";

/**
 * Opening a desk: the store's row when one exists, and otherwise the desk endpoint, which
 * creates it — the same call the org chart's card makes, so the two entry points cannot
 * disagree about what "open the desk" means. `openSession` is how a Temporary row opens its
 * session.
 */
function useOpenDesk(projectId: string, orgId: string, onNavigate?: () => void) {
  const navigate = useNavigate();
  const company = useCompany();
  const { setCurrentAgentId } = useProject();
  const [opening, setOpening] = useState<string | null>(null);

  /** Opens an existing Session: the current Agent follows it, as every other list does. */
  const openSession = (sessionId: string, agentId: string) => {
    if (agentId !== "") setCurrentAgentId(agentId);
    navigate(`/chat/${sessionId}`);
    onNavigate?.();
  };

  const openDesk = async (agentId: string, sessionId: string | null) => {
    if (opening !== null) return;
    if (sessionId !== null) {
      openSession(sessionId, agentId);
      return;
    }
    setOpening(agentId);
    try {
      const desk = await api.getOrgDesk(projectId, orgId, agentId);
      // Freshly created: the row has to learn its Session id to mark itself as the open one.
      void company.reloadOrgChart();
      void company.reloadOrgSessions();
      openSession(desk.sessionId, agentId);
    } catch (e) {
      toastApiError(e);
    } finally {
      setOpening(null);
    }
  };
  return { openDesk, openSession, opening };
}

/**
 * A run in progress: the kit's spinner in the muted text colour (running is quiet), its state in
 * words. It fades in when a run starts and out when it ends (DESIGN.md §Motion, presence).
 */
function RunMark({ label }: { label: string | null }) {
  const ref = useRef<SVGSVGElement>(null);
  const last = useRef(label ?? "");
  if (label !== null) last.current = label;
  if (!usePresence(ref, label !== null)) return null;
  return (
    <Spinner
      ref={ref}
      aria-label={last.current}
      className="ms-auto size-3.5 shrink-0 text-muted-foreground"
    />
  );
}

/** The menu rows of a desk, as either menu draws them. */
function deskMenuRows(run: (action: DeskAction) => void, Item: typeof ContextMenuItem | typeof DropdownMenuItem) {
  return (
    <>
      <Item onClick={() => run("copy")}>
        <SidebarGlyph icon={CopyIcon} />
        {S.chat.copySessionId}
      </Item>
      <Item onClick={() => run("messaging")}>
        <SidebarGlyph icon={SendIcon} />
        {S.messaging.bindAction}
      </Item>
    </>
  );
}

/**
 * One desk row. The menu hangs off a desk this list knows the id of; while it does not (the
 * caches have not caught up with a hire, or the desk has yet to be provisioned) there is no
 * Session to copy or bind, so the row stays a plain button until a click opens one.
 */
function DeskRow({
  row,
  active,
  opening,
  onOpen,
  onMessaging,
}: {
  row: OrgDeskRow;
  active: boolean;
  /** This row's desk is being created right now (the click that creates it is in flight). */
  opening: boolean;
  onOpen: () => void;
  onMessaging: (sessionId: string) => void;
}) {
  const sessionId = row.sessionId;
  /** The enabled messaging binding of this desk's Session, as the organization's sessions route marks it. */
  const messagingChannel = row.messagingChannel;
  const activity = orgRowActivity(row.status);
  const shown = deskRowLabel(row);
  const missing = row.agentMissing === true;
  const baseLabel = [
    shown.primary,
    shown.note,
    messagingChannel !== undefined ? S.messaging.enabledIndicator[messagingChannel] : "",
  ]
    .filter((part) => part !== "")
    .join(" ");
  const label = missing
    ? `${baseLabel} · ${S.company.sessionList.agentMissing}`
    : activity === "running"
      ? `${baseLabel} · ${S.company.sessionList.running}`
      : baseLabel;

  const run = (action: DeskAction) => {
    if (sessionId === null) return;
    if (action === "messaging") {
      onMessaging(sessionId);
      return;
    }
    // The menu closes under the click, so the confirmation is a toast, shown once the write
    // has landed.
    void writeClipboard(sessionId).then((ok) => ok && toast.success(S.common.copied));
  };

  const hint = row.jobTitle !== "" ? `${row.name} · ${row.jobTitle}` : row.name;
  const button = (
    <SidebarMenuButton
      isActive={active}
      aria-current={active ? "true" : undefined}
      disabled={opening}
      // Inert rather than disabled: the row stays in the tab order, and its name says why.
      {...(missing ? { "aria-disabled": true } : {})}
      aria-label={label}
      onClick={() => {
        if (!missing) onOpen();
      }}
      className={`h-8 pe-8 ${active ? "" : "text-muted-foreground"} ${missing ? "pointer-events-auto cursor-default opacity-60" : ""}`}
    />
  );
  const content = (
    <>
      {/* A 22px face centred on the 16px marks' axis: 3px out on both sides, so the name also
          starts where a nav row's label does. */}
      <EmployeeAvatar id={row.agentId} size={FACE_PX.row} className="-mx-[3px] shrink-0 rounded-md" />
      {/* Who, then the note that tells them apart (deskRowLabel); the note yields first when
          the row runs out of room. */}
      <span className="flex min-w-0 flex-1 items-baseline gap-1">
        <span className="min-w-0 truncate">{shown.primary}</span>
        {shown.note !== "" && (
          <span className="max-w-[45%] shrink-[9999] truncate text-xs text-muted-foreground">
            {shown.note}
          </span>
        )}
      </span>
      {/* Enabled-messaging indicator, the development row's own mark: one glyph for every
          channel, the channel named in the screen-reader text (and the row's hint). */}
      {messagingChannel !== undefined && (
        <span className="shrink-0 text-muted-foreground">
          <SidebarGlyph icon={SendIcon} box={14} />
          <span className="sr-only">{S.messaging.enabledIndicator[messagingChannel]}</span>
        </span>
      )}
      <RunMark label={activity !== null ? sessionActivityLabel(activity) : null} />
    </>
  );
  // The name and title are cut in a narrow column; a messaging binding is a mark only.
  const tip =
    messagingChannel !== undefined
      ? `${hint} · ${S.messaging.enabledIndicator[messagingChannel]}`
      : hint;
  const withHint = (trigger: React.ReactElement) => (
    <Tooltip>
      <TooltipTrigger render={trigger}>{content}</TooltipTrigger>
      <TooltipContent side="right">{tip}</TooltipContent>
    </Tooltip>
  );

  return (
    <SidebarMenuItem>
      {sessionId === null ? (
        withHint(button)
      ) : (
        // Right-click / press-and-hold open the row's menu.
        <ContextMenu>
          <ContextMenuTrigger render={withHint(button)} />
          <ContextMenuContent className="w-44">{deskMenuRows(run, ContextMenuItem)}</ContextMenuContent>
        </ContextMenu>
      )}
      {/* A deleted Agent's row has no menu: the trailing slot carries the mark saying why it
          does not open. */}
      {missing && (
        <Tooltip>
          <TooltipTrigger
            render={
              <span className="absolute end-1.5 top-1/2 flex -translate-y-1/2 text-destructive" />
            }
          >
            <SidebarGlyph icon={CircleAlertIcon} box={14} />
            <span className="sr-only">{S.company.sessionList.agentMissing}</span>
          </TooltipTrigger>
          <TooltipContent side="right">{S.company.sessionList.agentMissing}</TooltipContent>
        </Tooltip>
      )}
      {sessionId !== null && (
        /* The pointer's and the keyboard's way into the same menu: right-click alone leaves it
           undiscoverable. */
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SidebarMenuAction showOnHover aria-label={S.chat.moreActions} className="text-muted-foreground" />
            }
          >
            <SidebarGlyph icon={MoreHorizontalIcon} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="start" className="w-44">
            {deskMenuRows(run, DropdownMenuItem)}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SidebarMenuItem>
  );
}

/** A Temporary row with what it draws besides its entry. */
interface TempRowView extends TempSessionRow {
  /** The employee's name, for the avatar and the tooltip. */
  name: string;
  activity: ReturnType<typeof orgRowActivity>;
}

/**
 * This organization's Temporary rows for the signed-in user, with what each draws: the title the
 * organization gives the session (the ticket's listing at open time until the route names it),
 * the employee's name, and the live run state. A desk session is left to its desk row.
 */
function useTempRows(
  projectId: string,
  orgId: string,
  desks: readonly OrgDeskRow[],
  activeSessionId: string | null,
): TempRowView[] {
  const company = useCompany();
  const { user } = useAuth();
  const live = useLiveSessionStatuses();
  const list = useTempSessions(user?.userId ?? null, projectId, orgId);
  const titles = ticketSessionTitles(company.orgSessions.get(orgKey(projectId, orgId)));
  return tempSessionRows(
    list,
    desks.map((d) => d.sessionId),
    activeSessionId,
  ).map((row) => {
    const named = titles.get(row.sessionId);
    const title = named ?? (row.title !== "" ? row.title : S.company.sessionList.untitledSession);
    const name =
      company.orgChart?.employees.find((e) => e.agentId === row.agentId)?.name ?? row.agentId;
    const status = live.get(row.sessionId);
    return { ...row, title, name, activity: status === undefined ? null : orgRowActivity(status) };
  });
}

/**
 * One Temporary row: the employee's avatar, the session's title and its run mark, then a ✕ that
 * removes the row and nothing else. The page stays where it is, even on this session.
 */
function TempRow({
  row,
  onOpen,
  onDismiss,
}: {
  row: TempRowView;
  onOpen: () => void;
  onDismiss: () => void;
}) {
  const label =
    row.activity === "running" ? `${row.title} · ${S.company.sessionList.running}` : row.title;
  const remove = S.company.sessionList.closeTemporary;
  return (
    <SidebarMenuItem>
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuButton
              isActive={row.active}
              aria-current={row.active ? "true" : undefined}
              aria-label={label}
              onClick={onOpen}
              className={`pe-8 ${row.active ? "" : "text-muted-foreground"}`}
            />
          }
        >
          <EmployeeAvatar id={row.agentId} size={16} className="shrink-0 rounded" />
          <span className="min-w-0 flex-1 truncate">{row.title}</span>
          <RunMark label={row.activity !== null ? sessionActivityLabel(row.activity) : null} />
        </TooltipTrigger>
        <TooltipContent side="right">{`${row.name} · ${row.title}`}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger
          render={
            <SidebarMenuAction aria-label={remove} onClick={onDismiss} className="text-muted-foreground" />
          }
        >
          <SidebarGlyph icon={XIcon} />
        </TooltipTrigger>
        <TooltipContent side="right">{remove}</TooltipContent>
      </Tooltip>
    </SidebarMenuItem>
  );
}

/**
 * A folding group of the company sidebar: the kit's collapsible SidebarGroup, its label the
 * trigger, with an optional group action beside it.
 */
function FoldGroup({
  label,
  open,
  onOpenChange,
  count,
  action,
  children,
}: {
  label: string;
  /** How many rows the group holds: a quiet figure after the label, no brackets. */
  count?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Collapsible open={open} onOpenChange={onOpenChange} className="group/collapsible">
      <SidebarGroup className="px-0">
        <SidebarGroupLabel render={<CollapsibleTrigger />} className="w-full gap-1.5">
          {label}
          {count !== undefined && <span className="tabular-nums">{count}</span>}
          <SidebarGlyph
            icon={ChevronDownIcon}
            className="ml-auto motion-chevron group-data-open/collapsible:rotate-180"
          />
        </SidebarGroupLabel>
        {action}
        <CollapsibleContent>
          <SidebarGroupContent>{children}</SidebarGroupContent>
        </CollapsibleContent>
      </SidebarGroup>
    </Collapsible>
  );
}

/**
 * The collapsed rail's Temporary entries, after the desks and a hairline: avatars with their
 * running dots, drawn the way the desks are.
 */
export function TempSessionRailRows({ projectId, orgId }: { projectId: string; orgId: string }) {
  const company = useCompany();
  const live = useLiveSessionStatuses();
  const desks = deskRows(company.orgChart, company.orgSessions.get(orgKey(projectId, orgId)), live);
  const rows = useTempRows(projectId, orgId, desks, null);
  const { openSession } = useOpenDesk(projectId, orgId);
  if (rows.length === 0) return null;
  return (
    <>
      <SidebarSeparator />
      <SidebarMenu className="p-2">
        {rows.map((row) => {
          const entry = S.company.sessionList.temporaryEntry(row.title);
          const name = row.activity !== null ? `${entry} · ${S.company.sessionList.running}` : entry;
          return (
            <SidebarMenuItem key={row.sessionId}>
              <SidebarMenuButton
                aria-label={name}
                tooltip={name}
                onClick={() => openSession(row.sessionId, row.agentId)}
                className="relative justify-center overflow-visible"
              >
                <EmployeeAvatar id={row.agentId} size={18} className="rounded" />
                {row.activity !== null && <RailRunDot />}
              </SidebarMenuButton>
            </SidebarMenuItem>
          );
        })}
      </SidebarMenu>
    </>
  );
}

/**
 * The running mark on a rail entry's corner, still (running is quiet); the entry's name says it
 * in words.
 */
function RailRunDot() {
  return (
    <span
      aria-hidden
      className="pointer-events-none absolute -end-0.5 -top-0.5 size-1.5 rounded-full bg-muted-foreground"
    />
  );
}

export function OrgSessionGroups({
  projectId,
  orgId,
  activeSessionId,
  onNavigate,
}: {
  projectId: string;
  orgId: string;
  /** The Session the shell is on, so the group can mark it. */
  activeSessionId: string | null;
  onNavigate?: () => void;
}) {
  const company = useCompany();
  const { user } = useAuth();
  const [desksOpen, setDesksOpen] = useState(true);
  const [tempOpen, setTempOpen] = useState(true);
  /** The desk whose messaging binding is open in the dialog; null when none is. */
  const [messagingSessionId, setMessagingSessionId] = useState<string | null>(null);
  const live = useLiveSessionStatuses();
  const orgSessions = company.orgSessions.get(orgKey(projectId, orgId));
  const desks = deskRows(company.orgChart, orgSessions, live);
  const { openDesk, openSession, opening } = useOpenDesk(projectId, orgId, onNavigate);
  const tempRows = useTempRows(projectId, orgId, desks, activeSessionId);
  // Nothing has been read for this organization yet: a skeleton, not an "empty" claim.
  const chartFailed = company.orgChart === null && company.orgChartError !== null;
  const loading = company.orgChart === null && orgSessions === undefined && !chartFailed;

  return (
    <>
        <FoldGroup
          label={S.company.sessionList.desks}
          count={desks.length}
          open={desksOpen}
          onOpenChange={setDesksOpen}
        >
          {loading ? (
            <SidebarMenu aria-busy="true">
              <SidebarMenuItem>
                <SidebarMenuSkeleton showIcon />
              </SidebarMenuItem>
              <SidebarMenuItem>
                <SidebarMenuSkeleton showIcon />
              </SidebarMenuItem>
            </SidebarMenu>
          ) : chartFailed && desks.length === 0 ? (
            <Alert variant="destructive">
              <CircleAlertIcon trigger="none" />
              <AlertDescription>{company.orgChartError}</AlertDescription>
              <AlertAction>
                <Button size="xs" variant="outline" onClick={() => void company.reloadOrgChart()}>
                  {S.common.retry}
                </Button>
              </AlertAction>
            </Alert>
          ) : desks.length === 0 ? (
            <p className="px-2 py-1 text-xs text-muted-foreground">
              {S.company.sessionList.noEmployees}
            </p>
          ) : (
            <SidebarMenu>
              {desks.map((d) => (
                <DeskRow
                  key={d.agentId}
                  row={d}
                  active={d.sessionId !== null && d.sessionId === activeSessionId}
                  opening={opening === d.agentId}
                  onOpen={() => void openDesk(d.agentId, d.sessionId)}
                  onMessaging={setMessagingSessionId}
                />
              ))}
            </SidebarMenu>
          )}
        </FoldGroup>
        {tempRows.length > 0 && (
          <FoldGroup
            label={S.company.sessionList.temporary(tempRows.length)}
            open={tempOpen}
            onOpenChange={setTempOpen}
            // One click, no confirmation: nothing is lost, each session stays one click away in
            // its ticket. Nothing navigates, even when the session on screen was listed.
            action={
              <Tooltip>
                <TooltipTrigger
                  render={
                    <SidebarGroupAction
                      aria-label={S.company.sessionList.closeAllTemporary}
                      onClick={() => dismissAllTempSessions(user?.userId ?? null, projectId, orgId)}
                    />
                  }
                >
                  <SidebarGlyph icon={XIcon} />
                </TooltipTrigger>
                <TooltipContent side="right">{S.company.sessionList.closeAllTemporary}</TooltipContent>
              </Tooltip>
            }
          >
            <SidebarMenu>
              {tempRows.map((row) => (
                <TempRow
                  key={row.sessionId}
                  row={row}
                  onOpen={() => openSession(row.sessionId, row.agentId)}
                  onDismiss={() =>
                    dismissTempSession(user?.userId ?? null, projectId, orgId, row.sessionId)
                  }
                />
              ))}
            </SidebarMenu>
          </FoldGroup>
        )}
      {/* Messaging binding dialog (the row menu's "Messaging binding…"): the row's indicator
          follows the dialog's own enable/disable outcome, written into the company store's
          copy of the sessions route. */}
      {messagingSessionId !== null && (
        <MessagingBindingModal
          sessionId={messagingSessionId}
          onClose={() => setMessagingSessionId(null)}
          // The row's Session id comes from the company store's cache of the organization's
          // sessions route. A row naming an id the server cannot find means the cache is
          // stale: re-read it, and the editor's own toast has already said why it closed.
          onLoadFailed={() => void company.reloadOrgSessions()}
          onChanged={company.setDeskMessagingChannel}
        />
      )}
    </>
  );
}

/** The collapsed rail's desks: the same rows as avatars, each with its running dot. */
export function DeskRailRows({ projectId, orgId }: { projectId: string; orgId: string }) {
  const company = useCompany();
  const live = useLiveSessionStatuses();
  const desks = deskRows(company.orgChart, company.orgSessions.get(orgKey(projectId, orgId)), live);
  const { openDesk, opening } = useOpenDesk(projectId, orgId);
  if (desks.length === 0) return null;
  return (
    <SidebarMenu className="p-2">
      {desks.map((d) => {
        const missing = d.agentMissing === true;
        const running = orgRowActivity(d.status) !== null;
        const name = missing
          ? `${S.company.sessionList.deskOf(d.name)} · ${S.company.sessionList.agentMissing}`
          : running
            ? `${S.company.sessionList.deskOf(d.name)} · ${S.company.sessionList.running}`
            : S.company.sessionList.deskOf(d.name);
        return (
          <SidebarMenuItem key={d.agentId}>
            <SidebarMenuButton
              aria-label={name}
              tooltip={name}
              disabled={opening === d.agentId}
              {...(missing ? { "aria-disabled": true } : {})}
              onClick={() => {
                if (!missing) void openDesk(d.agentId, d.sessionId);
              }}
              className={`relative justify-center overflow-visible ${missing ? "pointer-events-auto opacity-60" : ""}`}
            >
              {/* The face is the button's one mark, centred on the rail's centre line at the
                  rail's face size: wider than the button's content box, it overhangs both sides
                  of it equally instead of pushing off one. */}
              <EmployeeAvatar id={d.agentId} size={FACE_PX.rail} className="shrink-0 rounded-md" />
              {running && <RailRunDot />}
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}
