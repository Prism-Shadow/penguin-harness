/**
 * The ticket board: five columns in lifecycle order (shaping in ticket-board.ts), each headed by
 * its status badge and count, an outlined item per ticket — its title, then its priority, due
 * date (destructive once passed), the blocked and invalid marks, the parent it hangs from and
 * its owner — a search box and a "Blocked only" toggle, moving a ticket between columns by
 * dragging it, which confirms the move (a move into rejected asks for a one-line reason) before
 * posting it, the create form, and the tickets and files the server could not accept.
 * A ticket's item is one button, the board's one whole-area click target, holding no control
 * of its own. A click anywhere on it (Enter and Space too) opens the detail sheet beside the
 * board (the shell's one host renders it). Dragging it moves it: a mouse or pen press that
 * travels a few pixels lifts it, the ghost follows the pointer and, released over another
 * column, asks to move there. A finger has to hold still for a moment before it lifts, so a
 * finger that moves scrolls the page as usual (ticket-press.ts, ticket-drag.ts). The sheet's
 * move control is the way to move a ticket without dragging. The create form's Create is live
 * once a title is typed and the slug, if any, keeps its rule; closing it with anything typed
 * asks first. What an item deliberately does not carry is the session count, the cost and any
 * live session status — those are the sheet's.
 * The board is always on screen: a skeleton of it until the first fetch, the empty columns
 * as drop zones — with a one-line note above them while the organization has no tickets at
 * all, dismissible and repeated in the page's "?" — the board plus an error callout when a
 * refetch fails.
 * `?column=` / `?blocked=1` deep links arrive from the overview, and `?ticket=` is this
 * page's own: it opens the sheet on arrival and follows it while it is open, so a ticket
 * being read can be linked to and survives a reload. No other page writes it — the sheet is
 * shell state, not a route.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";

import { createPortal } from "react-dom";
import { useLocation, useSearchParams } from "react-router";
import type {
  OrgChartResponse,
  OrgTicketItem,
  OrgTicketPriority,
  OrgTicketStatus,
  OrgTicketsResponse,
} from "@prismshadow/penguin-library-organization/types";
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
  FieldGroup,
  Item,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemGroup,
  ItemTitle,
  PageFrameBleed,
  SearchInput,
  Skeleton,
  Spinner,
  Toggle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import {
  CircleAlertIcon,
  ClockIcon,
  InfoIcon,
  OctagonPauseIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import { discardUnsaved, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  orgKey,
  useDocumentTitle,
  useAuth,
  toastApiError,
  ReadFailed,
  focusFirstInvalid,
} from "@prismshadow/penguin-web/internal";
import {
  DetailsFold,
  sayNotCreated,
  useCreateRun,
} from "@prismshadow/penguin-web/features/semantic-id";

import { useCompany } from "./company-state";
import { OrgPage, useOrg } from "./org-layout";
import {
  BlockedBadge,
  InvalidIcon,
  PrincipalChip,
  PriorityBadge,
  TicketStatusBadge,
  TitleButton,
} from "./shared";
import {
  TICKET_COLUMNS,
  allTickets,
  boardColumns,
  canMove,
  invalidTickets,
  isBlocked,
  isOverdue,
  isTicketSlug,
  isTicketStatus,
  moveNeedsReason,
} from "./ticket-board";
import {
  DueField,
  MoveTicketConfirm,
  NotifyField,
  PriorityField,
  TicketSelectField,
  TicketTextField,
  useProjectMemberIds,
} from "./ticket-dialog";
import { dismissHint, hintKey, isHintDismissed } from "./page-hints";
import { agentPrincipal, splitPrincipalList } from "./principals";
import { dayKey } from "./calendar-geom";
import { TICKET_COLUMN_ATTR, useTicketBoardDrag } from "./ticket-drag";

export function TicketsPage() {
  const { projectId, orgId, org } = useOrg();
  const company = useCompany();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.tickets}` : S.nav.org.tickets);
  const [board, setBoard] = useState<OrgTicketsResponse | null>(null);
  const [chart, setChart] = useState<OrgChartResponse | null>(null);
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  const [blockedOnly, setBlockedOnly] = useState(params.get("blocked") === "1");
  const [query, setQuery] = useState("");
  const [move, setMove] = useState<{ ticket: OrgTicketItem; to: OrgTicketStatus } | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const highlightColumn = params.get("column");
  // The empty-board note goes away for good once read; the page's "?" carries the same
  // sentence. The key holds the organization, so switching to another one — which does not
  // unmount this page — re-reads the dismissal instead of carrying the last answer over.
  const emptyHintKey = hintKey(user?.userId ?? null, projectId, orgId, "tickets");
  const [hintDismissed, setHintDismissed] = useState(() => isHintDismissed(emptyHintKey));
  useEffect(() => {
    setHintDismissed(isHintDismissed(emptyHintKey));
  }, [emptyHintKey]);

  const load = useCallback(async () => {
    // Each half stands without the other: the board with ids for names, the names for a new ticket.
    const [b, c] = await Promise.allSettled([
      api.listOrgTickets(projectId, orgId),
      api.getOrgChart(projectId, orgId),
    ]);
    if (b.status === "fulfilled") setBoard(b.value);
    if (c.status === "fulfilled") setChart(c.value);
    const refused = [b, c].find((half) => half.status === "rejected");
    setFailed(refused === undefined ? null : { cause: refused.reason });
  }, [projectId, orgId]);
  const { tickets: ticketsVersion, runs } = company.versions;
  useEffect(() => {
    void load();
  }, [load, ticketsVersion, runs]);

  const employees = chart?.employees ?? [];
  const names = new Map(employees.map((e) => [e.agentId, e.name]));
  const titles = new Map(
    (board === null ? [] : allTickets(board)).map((t) => [t.ticketId, t.title]),
  );
  const todayKey = dayKey(Date.now());

  const setQueryParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  };
  const openTicket = (ticketId: string) => company.openTicket(projectId, orgId, ticketId);
  const drag = useTicketBoardDrag({
    onOpen: (ticket) => openTicket(ticket.ticketId),
    onDrop: (ticket, to) => setMove({ ticket, to }),
  });
  const { lifted, dropOver } = drag;

  // `?ticket=` and the open dialog, kept in step in both directions: the query opens the
  // dialog on arrival (a deep link, a reload), and the dialog writes itself back into the
  // query as it moves and clears it when it closes. One effect rather than two, and one ref
  // holding the value last read or written — two effects writing to each other would chase
  // one round trip behind and reopen a ticket the reader had just left.
  const urlTicket = params.get("ticket");
  const openDialog = company.ticketDialog;
  const dialogTicket =
    openDialog !== null && openDialog.projectId === projectId && openDialog.orgId === orgId
      ? openDialog.ticketId
      : null;
  const routeOrg = orgKey(projectId, orgId);
  const currentOrg = company.currentOrgKey;
  const synced = useRef<{ org: string; ticket: string | null } | null>(null);
  const { openTicket: openTicketInShell } = company;
  const routedPath = location.pathname;
  useEffect(() => {
    // The browser has already left this page: a click that closes the dialog and navigates
    // (opening a ticket session) is rendered first with the dialog closed and this page still
    // mounted, since the router commits its new location in a transition. Writing the query now
    // would resolve against this page's stale location and replace the new history entry with
    // the board — the navigation would silently land back here.
    if (window.location.pathname !== routedPath) return;
    // Selecting the route's organization clears the previous dialog. Open bookmarks after
    // that selection, even if the previous organization had a ticket with the same id.
    if (currentOrg !== routeOrg) return;
    if (synced.current?.org !== routeOrg || synced.current.ticket !== urlTicket) {
      synced.current = { org: routeOrg, ticket: urlTicket };
      if (urlTicket !== null) {
        openTicketInShell(projectId, orgId, urlTicket);
        return;
      }
    }
    if (dialogTicket === urlTicket) return;
    synced.current = { org: routeOrg, ticket: dialogTicket };
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (dialogTicket === null) next.delete("ticket");
        else next.set("ticket", dialogTicket);
        return next;
      },
      { replace: true },
    );
  }, [
    urlTicket,
    dialogTicket,
    projectId,
    orgId,
    openTicketInShell,
    setParams,
    routedPath,
    routeOrg,
    currentOrg,
  ]);

  const confirmMove = async (reason: string) => {
    if (move === null) return;
    setBusy(true);
    try {
      await api.moveOrgTicket(projectId, orgId, move.ticket.ticketId, {
        status: move.to,
        ...(moveNeedsReason(move.to) ? { reason: reason.trim() } : {}),
      });
      toast.success(S.company.tickets.moved);
      setMove(null);
      // One signal for a ticket written here: this board, the open dialog and the
      // organization summaries all refetch off it.
      company.ticketsChanged();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  /** A ticket's face: its title, where it hangs, then its marks and its owner. */
  const ticketFace = (t: OrgTicketItem) => {
    const overdue = isOverdue(t.due, todayKey) && t.status !== "done" && t.status !== "rejected";
    return (
      <>
        <ItemContent>
          {/* Two lines before it is cut: on a board of five narrow columns the title is what
              tells tickets apart (the item's hint carries it whole). */}
          <ItemTitle>
            <span className="line-clamp-2">{t.title}</span>
          </ItemTitle>
          {t.parent !== undefined && (
            <ItemDescription className="truncate">
              {S.company.tickets.parentLine(titles.get(t.parent) ?? t.parent)}
            </ItemDescription>
          )}
        </ItemContent>
        {/* One anatomy on every card: the title, one row of marks, the owner in one corner. In a
            board column the owner has the row under the marks, at its start; on a card wide
            enough to hold both (a phone's full-width column) it ends the marks' row. The switch
            is the card's own width (a container query), never how many marks a ticket has. */}
        <ItemFooter className="@container min-w-0">
          <div className="flex w-full min-w-0 flex-col gap-1.5 @[18rem]:flex-row @[18rem]:items-center @[18rem]:justify-between">
            <div className="flex min-w-0 flex-wrap items-center gap-1.5">
              <PriorityBadge priority={t.priority} />
              {t.due !== undefined && (
                <Badge variant={overdue ? "destructive" : "outline"} className="tabular-nums">
                  <ClockIcon aria-hidden />
                  {/* The year only when it is not this one: the mark stays short enough for a
                      blocked ticket's row to hold all three. */}
                  {t.due.startsWith(`${todayKey.slice(0, 4)}-`) ? (
                    <>
                      <span className="sr-only">{t.due.slice(0, 5)}</span>
                      {t.due.slice(5)}
                    </>
                  ) : (
                    t.due
                  )}
                  {overdue && <span className="sr-only">{S.company.tickets.overdue}</span>}
                </Badge>
              )}
              {isBlocked(t) && (
                <BlockedBadge
                  reason={t.blocked ?? ""}
                  {...(t.blockedBy !== undefined ? { by: t.blockedBy } : {})}
                />
              )}
              {t.invalid !== undefined && (
                <Badge variant="destructive">
                  <InvalidIcon aria-hidden />
                  {S.company.tickets.invalid}
                </Badge>
              )}
            </div>
            <span className="flex min-w-0 max-w-full shrink-0 overflow-hidden text-xs text-muted-foreground @[18rem]:max-w-[50%]">
              <PrincipalChip principal={t.owner} names={names} size={16} />
            </span>
          </div>
        </ItemFooter>
      </>
    );
  };

  /**
   * A ticket: one outlined item, rendered as the button that opens it and that a drag lifts.
   * Unselectable and without the platform's long-press callout, so dragging never selects its
   * words and holding it on a touch screen never raises a menu; dimmed in place while its ghost
   * is being carried.
   */
  const ticketItem = (t: OrgTicketItem) => (
    <Tooltip key={t.ticketId}>
      <TooltipTrigger
        render={
          <Item
            variant="outline"
            size="sm"
            // The kit's interactive card: shadow-4, then 8 with the hover wash, the pressed wash.
            interactive
            render={<button type="button" />}
            data-ticket-card={t.ticketId}
            // The card's own tooltip carries the whole title: the clamped title shows no second one.
            data-tooltip-owned=""
            {...drag.cardProps(t)}
            className={cn(
              "cursor-pointer bg-card text-start select-none [-webkit-touch-callout:none]",
              lifted?.ticket.ticketId === t.ticketId && "opacity-40",
            )}
          >
            {ticketFace(t)}
          </Item>
        }
      />
      <TooltipContent className="max-w-[min(20rem,calc(100vw-1rem))] wrap-anywhere">
        {`${t.title} (${t.ticketId}). ${S.company.tickets.dragHint}`}
      </TooltipContent>
    </Tooltip>
  );

  const columns = board === null ? null : boardColumns(board, { blockedOnly, query, names });
  const narrowed = blockedOnly || query.trim() !== "";
  const noneMatch =
    narrowed && columns !== null && lifted === null && columns.every((c) => c.tickets.length === 0);
  const invalids = board === null ? [] : invalidTickets(board);
  // "Blocked only" swaps every column's cards (or the one Empty for none) at once: the board's
  // box stays and fades the new board in, as it does when the skeleton gives way. The search
  // filters as it is typed, so it is not a swap and does not fade.
  const boardBox = useRef<HTMLDivElement>(null);
  useSwapFade(boardBox, `${blockedOnly}:${board === null ? "loading" : "ready"}`);

  return (
    <OrgPage
      title={S.nav.org.tickets}
      wide
      actions={
        <>
          <SearchInput
            size="sm"
            aria-label={S.company.tickets.searchPlaceholder}
            placeholder={S.company.tickets.searchPlaceholder}
            value={query}
            onValueChange={setQuery}
          />
          <Toggle
            size="sm"
            variant="outline"
            pressed={blockedOnly}
            onPressedChange={(v) => {
              setBlockedOnly(v);
              setQueryParams({ blocked: v ? "1" : null });
            }}
          >
            <OctagonPauseIcon />
            {S.company.tickets.blockedOnly}
          </Toggle>
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <PlusIcon />
            {S.company.tickets.create}
          </Button>
        </>
      }
    >
      <div ref={boardBox} className="flex flex-col gap-4">
        {failed !== null && (
          <ReadFailed
            title={
              board === null
                ? S.readFailed.orgBoard
                : chart === null
                  ? S.readFailed.orgEmployees
                  : S.readFailed.stale
            }
            cause={failed.cause}
            context={{ what: "an organization's tickets could not be loaded" }}
            onRetry={load}
          />
        )}

        {board !== null &&
          allTickets(board).length === 0 &&
          board.invalidFiles.length === 0 &&
          !hintDismissed && (
            <Alert role="status">
              <InfoIcon />
              <AlertDescription>{S.company.tickets.emptyHint}</AlertDescription>
              <AlertAction>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={S.company.tickets.dismissHint}
                  onClick={() => {
                    dismissHint(emptyHintKey);
                    setHintDismissed(true);
                  }}
                >
                  <XIcon />
                </Button>
              </AlertAction>
            </Alert>
          )}

        {/* The board is layout: five columns side by side, scrolled sideways on a phone. A
            column is a quiet run of items under its badge; only a drag gives it a surface,
            the one it can be dropped on. */}
        {/* A search or the blocked filter that matches nothing anywhere: one Empty over the board
            with the way back, not the same line under every column. */}
        {noneMatch && (
          <Empty className="border border-dashed">
            <EmptyHeader>
              <EmptyTitle>
                {query.trim() !== ""
                  ? S.company.tickets.noMatchFor(query.trim())
                  : S.company.tickets.noBlocked}
              </EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  if (blockedOnly) {
                    setBlockedOnly(false);
                    setQueryParams({ blocked: null });
                  }
                }}
              >
                {query.trim() !== "" ? S.company.tickets.clearSearch : S.company.tickets.showAll}
              </Button>
            </EmptyContent>
          </Empty>
        )}

        {/* The board scrolls sideways out to the frame's edges (PageFrameBleed): at rest its
            first column is on the gutter line, and a column past an edge fades instead of
            being cut at the gutter. */}
        <PageFrameBleed
          ref={drag.boardRef}
          aria-label={S.company.tickets.boardLabel}
          className={cn(noneMatch && "hidden")}
        >
          <div className="grid min-w-[60rem] grid-cols-5 gap-4">
            {columns === null
              ? failed === null &&
                TICKET_COLUMNS.map((status) => <ColumnSkeleton key={status} status={status} />)
              : columns.map((col) => {
                  const label = S.company.tickets.columns[col.status] ?? col.status;
                  const target = lifted !== null && canMove(lifted.ticket.status, col.status);
                  return (
                    <section
                      key={col.status}
                      aria-label={`${label}, ${col.tickets.length}`}
                      {...{ [TICKET_COLUMN_ATTR]: col.status }}
                      className={cn(
                        "flex min-h-96 flex-col gap-2 rounded-xl p-1 transition-colors",
                        // The column wells are the recessed plane, so the cards on them keep their
                        // step in dark. text-accent-foreground keeps the kit's accent wash: the
                        // Web App gives a bare `bg-accent` the brand accent (styles.css).
                        dropOver === col.status
                          ? "bg-accent text-accent-foreground ring-2 ring-ring"
                          : target
                            ? "bg-surface"
                            : highlightColumn === col.status &&
                              isTicketStatus(highlightColumn) &&
                              "bg-surface",
                      )}
                    >
                      <ColumnHeader status={col.status} count={col.tickets.length} />
                      {col.tickets.length === 0 ? (
                        <Empty className="flex-1 border border-dashed p-4">
                          <EmptyDescription>
                            {target
                              ? S.company.tickets.dropHere
                              : narrowed
                                ? S.company.tickets.searchNoMatch
                                : S.company.tickets.columnEmpty}
                          </EmptyDescription>
                        </Empty>
                      ) : (
                        <ItemGroup className="gap-2">{col.tickets.map(ticketItem)}</ItemGroup>
                      )}
                    </section>
                  );
                })}
          </div>
        </PageFrameBleed>

        {(invalids.length > 0 || (board !== null && board.invalidFiles.length > 0)) && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertTitle>
              {invalids.length > 0
                ? S.company.tickets.invalidTickets
                : S.company.tickets.invalidFiles}
            </AlertTitle>
            <AlertDescription>
              {invalids.length > 0 && (
                <ul className="flex flex-col gap-1">
                  {invalids.map((t) => (
                    <li key={t.ticketId} className="flex items-baseline">
                      <TitleButton
                        className="shrink-0 font-mono"
                        onClick={() => openTicket(t.ticketId)}
                      >
                        {t.ticketId}
                      </TitleButton>
                      <span className="min-w-0">: {t.invalid}</span>
                    </li>
                  ))}
                </ul>
              )}
              {board !== null && board.invalidFiles.length > 0 && (
                <>
                  {invalids.length > 0 && (
                    <p className="mt-2 font-medium">{S.company.tickets.invalidFiles}</p>
                  )}
                  <ul className="flex flex-col gap-1 font-mono">
                    {board.invalidFiles.map((f) => (
                      <li key={f.path}>
                        {f.path}: {f.error}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </AlertDescription>
          </Alert>
        )}
      </div>

      {/* The lifted ticket's ghost: its own face at its own width, following the pointer above
          everything else and never under it — the column hit test reads through it. The
          pointer's moves write its position straight to the element. */}
      {lifted !== null &&
        createPortal(
          <div
            ref={drag.ghostRef}
            aria-hidden
            style={{ width: lifted.width, transform: drag.ghostTransform() }}
            className="pointer-events-none fixed top-0 left-0 z-drag-preview"
          >
            <Item variant="outline" size="sm" className="rotate-1 bg-card shadow-lg">
              {ticketFace(lifted.ticket)}
            </Item>
          </div>,
          document.body,
        )}

      {/* Move confirmation: the target column, and a reason when the target is rejected —
          the same question the sheet's own move asks. */}
      <MoveTicketConfirm
        move={move === null ? null : { title: move.ticket.title, to: move.to }}
        busy={busy}
        onClose={() => (busy ? undefined : setMove(null))}
        onConfirm={(reason) => void confirmMove(reason)}
      />

      <CreateTicketDialog
        open={createOpen}
        projectId={projectId}
        orgId={orgId}
        employees={employees.map((e) => ({ agentId: e.agentId, name: e.name }))}
        tickets={board === null ? [] : allTickets(board)}
        onClose={() => setCreateOpen(false)}
        onCreated={(ticketId, away) => {
          company.ticketsChanged();
          if (away) return;
          setCreateOpen(false);
          openTicket(ticketId);
        }}
      />
    </OrgPage>
  );
}

/** A column's head: its status as a badge in the status's colour, and how many it holds. */
function ColumnHeader({ status, count }: { status: OrgTicketStatus; count: number | null }) {
  return (
    <header className="flex h-8 items-center justify-between gap-2 px-1">
      <TicketStatusBadge status={status} />
      {count === null ? (
        <Skeleton className="h-4 w-6" />
      ) : (
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      )}
    </header>
  );
}

/** A column while the first fetch is out: the header in place, item-shaped placeholders. */
function ColumnSkeleton({ status }: { status: OrgTicketStatus }) {
  return (
    <div className="flex min-h-96 flex-col gap-2 p-1" aria-busy="true">
      <ColumnHeader status={status} count={null} />
      {Array.from({ length: status === "proposed" || status === "in_progress" ? 2 : 1 }, (_, i) => (
        <Skeleton key={i} className="h-24 rounded-lg" />
      ))}
    </div>
  );
}

interface CreateTicketDialogProps {
  open: boolean;
  projectId: string;
  orgId: string;
  employees: ReadonlyArray<{ agentId: string; name: string }>;
  tickets: readonly OrgTicketItem[];
  onClose: () => void;
  /** `away`: the person closed the dialog before the answer came, so the ticket is not opened. */
  onCreated: (ticketId: string, away: boolean) => void;
}

/** The create form, mounted per opening. Exported for test/company-dialogs-guard.test.ts. */
export function CreateTicketDialog({ open, ...props }: CreateTicketDialogProps) {
  // Mounted only while open (and through its exit, DialogPresence), so every opening starts blank.
  return (
    <DialogPresence when={open}>
      {(_, presence) => <CreateTicketForm {...props} {...presence} />}
    </DialogPresence>
  );
}

function CreateTicketForm({
  projectId,
  orgId,
  employees,
  tickets,
  onClose,
  onCreated,
  open,
  onOpenChangeComplete,
}: Omit<CreateTicketDialogProps, "open"> & Required<DialogPresenceProps>) {
  const form = useFormDraft(
    {
      title: "",
      slug: "",
      goal: "",
      acceptance: "",
      owner: "",
      parent: "",
      notify: "",
      priority: "P1" as OrgTicketPriority,
      due: "",
    },
    {
      normalize: (d) => ({
        ...d,
        title: d.title.trim(),
        slug: d.slug.trim(),
        goal: d.goal.trim(),
        acceptance: d.acceptance.trim(),
        notify: d.notify.trim(),
      }),
    },
  );
  const { title, slug, goal, acceptance, owner, parent, notify, priority, due } = form.draft;
  const run = useCreateRun(() => discardUnsaved(form.scope));
  const { busy } = run;
  const memberIds = useProjectMemberIds(projectId);
  const askClose = useGuardedClose(onClose, form.scope);
  const requestClose = () => run.leave(askClose, onClose);
  // Checked on Create (the kit's Forms pattern); after the first press, as each field changes.
  const [submitted, setSubmitted] = useState(false);
  const ids = useId();
  const check = () => ({
    title: title.trim() === "" ? S.company.tickets.errTitle : undefined,
    slug:
      slug.trim() !== "" && !isTicketSlug(slug.trim()) ? S.company.tickets.slugInvalid : undefined,
  });
  const errors = submitted ? check() : { title: undefined, slug: undefined };

  const submit = async () => {
    if (busy) return;
    setSubmitted(true);
    const found = check();
    if (found.title !== undefined || found.slug !== undefined) {
      // The field marks itself invalid on this render, unfolded if it was not; put the caret in it.
      focusFirstInvalid();
      return;
    }
    const current = run.start();
    try {
      const detail = await api.createOrgTicket(projectId, orgId, {
        title: title.trim(),
        ...(slug.trim() ? { slug: slug.trim() } : {}),
        ...(goal.trim() ? { goal: goal.trim() } : {}),
        ...(acceptance.trim() ? { acceptanceCriteria: acceptance.trim() } : {}),
        ...(owner ? { owner } : {}),
        ...(parent ? { parent } : {}),
        ...(notify.trim() ? { notify: splitPrincipalList(notify) } : {}),
        priority,
        ...(due ? { due } : {}),
      });
      toast.success(S.company.tickets.created);
      // Saved: forget the form now, not at unmount. The board opens the new ticket next, and the
      // leave guard would hold that over a form with nothing left unsaved.
      if (!current.left) discardUnsaved(form.scope);
      onCreated(detail.ticketId, current.left);
    } catch (e) {
      if (current.left) sayNotCreated(title.trim(), e, "a ticket could not be created");
      else toastApiError(e);
    } finally {
      run.end(current);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) run.leave(askClose, onClose);
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      {/* The kit's scrolling-body dialog: the header and the footer stay, the fields scroll
          between them (DialogBody), so Create is always whole however tall the textareas grow. */}
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.company.tickets.createTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <DialogBody>
            <FieldGroup className="gap-4">
              <TicketTextField
                id={`${ids}-title`}
                label={S.company.tickets.ticketTitle}
                required
                value={title}
                autoFocus
                {...(errors.title !== undefined ? { error: errors.title } : {})}
                onChange={(v) => form.patch({ title: v })}
              />
              <TicketTextField
                label={S.company.tickets.goal}
                optional
                rows={3}
                value={goal}
                info={S.company.tickets.goalHint}
                onChange={(v) => form.patch({ goal: v })}
              />
              <TicketTextField
                label={S.company.tickets.acceptance}
                optional
                rows={3}
                value={acceptance}
                info={S.company.tickets.acceptanceHint}
                onChange={(v) => form.patch({ acceptance: v })}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <TicketSelectField
                  label={S.company.tickets.owner}
                  value={owner}
                  items={[
                    { value: "", label: S.company.tickets.ownerSelf },
                    ...employees.map((e) => ({ value: agentPrincipal(e.agentId), label: e.name })),
                  ]}
                  onChange={(v) => form.patch({ owner: v })}
                />
                <TicketSelectField
                  label={S.company.tickets.parent}
                  value={parent}
                  items={[
                    { value: "", label: S.company.tickets.noParent },
                    ...tickets.map((t) => ({ value: t.ticketId, label: t.title })),
                  ]}
                  onChange={(v) => form.patch({ parent: v })}
                />
                <PriorityField
                  value={priority}
                  onChange={(next) => form.patch({ priority: next })}
                />
                <DueField value={due} onChange={(next) => form.patch({ due: next })} />
              </div>
              <NotifyField
                value={notify}
                employees={employees}
                members={memberIds}
                onChange={(v) => form.patch({ notify: v })}
              />
              {/* Made from the title when left empty; folded away for who wants a certain one. */}
              <DetailsFold needed={errors.slug !== undefined}>
                <TicketTextField
                  id={`${ids}-slug`}
                  label={S.company.tickets.slug}
                  optional
                  value={slug}
                  info={S.company.tickets.slugHint}
                  {...(errors.slug !== undefined ? { error: errors.slug } : {})}
                  mono
                  onChange={(v) => form.patch({ slug: v })}
                />
              </DetailsFold>
            </FieldGroup>
          </DialogBody>
          {/* A submit button inside the form: Enter in a one-line field creates, as Create does. */}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
