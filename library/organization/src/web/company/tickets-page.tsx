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
  AlertDescription,
  AlertTitle,
  Board,
  BoardCard,
  BoardCardAsk,
  BoardCardDescription,
  BoardCardFact,
  BoardCardFooter,
  BoardCardMeta,
  BoardCardNotice,
  BoardCardTitle,
  BoardColumn,
  BoardColumnContent,
  BoardColumnCount,
  BoardColumnHeader,
  BoardColumnTitle,
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuGroup,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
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
  PageFrameBleed,
  SearchInput,
  Segmented,
  SegmentedItem,
  Skeleton,
  Spinner,
  cn,
  toast,
  useDrag,
  type DragOver,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, OctagonPauseIcon, PlusIcon } from "lucide-react";
import { discardUnsaved, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  orgKey,
  useDocumentTitle,
  useAuth,
  toastApiError,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";
import { OrgPage, useOrg } from "./org-layout";
import { PrincipalChip, TitleButton, principalLabel } from "./shared";
import {
  TICKET_COLUMNS,
  TICKET_SHOWS,
  allTickets,
  boardColumns,
  canMove,
  daysLate,
  firstOf,
  invalidTickets,
  isBlocked,
  isOpen,
  isTicketSlug,
  isTicketStatus,
  moveNeedsReason,
  shortDay,
  showCounts,
  showOf,
  waitsForMe,
  type TicketShow,
} from "./ticket-board";
import {
  DueField,
  RejectTicketDialog,
  NotifyField,
  PriorityField,
  TicketSelectField,
  TicketTextField,
  useProjectMemberIds,
} from "./ticket-dialog";
import { agentPrincipal, splitPrincipalList } from "./principals";
import { dayKey } from "./calendar-geom";
import { drawnMoves, moveTicket, withMoved } from "./ticket-move";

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
  const [show, setShow] = useState<TicketShow>(() => showOf(params));
  const [query, setQuery] = useState("");
  const [move, setMove] = useState<{ ticket: OrgTicketItem; to: OrgTicketStatus } | null>(null);
  const [menuOf, setMenuOf] = useState<OrgTicketItem | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const me = user ? `user:${user.userId}` : null;

  const [moves] = useState(drawnMoves);
  const load = useCallback(async () => {
    const arrived = moves.read();
    // Each half stands without the other: the board with ids for names, the names for a new ticket.
    const [b, c] = await Promise.allSettled([
      api.listOrgTickets(projectId, orgId),
      api.getOrgChart(projectId, orgId),
    ]);
    if (b.status === "fulfilled") {
      const next = arrived(b.value);
      if (next !== null) setBoard(next);
    }
    if (c.status === "fulfilled") setChart(c.value);
    const refused = [b, c].find((half) => half.status === "rejected");
    setFailed(refused === undefined ? null : { cause: refused.reason });
  }, [projectId, orgId, moves]);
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
  // The closed columns the reader asked to see whole.
  const [whole, setWhole] = useState<readonly OrgTicketStatus[]>([]);
  const choose = (next: TicketShow) => {
    setShow(next);
    setQueryParams({
      blocked: next === "blocked" ? "1" : null,
      show: next === "overdue" || next === "mine" ? next : null,
    });
  };
  const openTicket = (ticketId: string) => company.openTicket(projectId, orgId, ticketId);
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

  /** Puts the card into its new column at once; a write that fails puts it back and says why. */
  const moveNow = async (ticket: OrgTicketItem, to: OrgTicketStatus, reason?: string) => {
    let written = () => {};
    try {
      await moveTicket({
        projectId,
        orgId,
        ticket,
        to,
        ...(reason !== undefined ? { reason } : {}),
        nameOf: (id) => names.get(id) ?? id,
        draw: (status) => {
          const at = new Date().toISOString();
          written = moves.draw(ticket.ticketId, status, at);
          setBoard((was) => (was === null ? was : withMoved(was, ticket.ticketId, status, at)));
        },
        // One signal for a ticket written here: this board, the open dialog and the
        // organization summaries all refetch off it.
        changed: () => {
          written();
          company.ticketsChanged();
        },
      });
    } catch (e) {
      written();
      toastApiError(e);
      void load();
    }
  };
  /** The ticket a card on the page stands for. */
  const ticketOf = (card: Element | null | undefined): OrgTicketItem | undefined => {
    const id = card?.getAttribute("data-ticket-card");
    return board === null ? undefined : allTickets(board).find((t) => t.ticketId === id);
  };
  /** A refusal asks for its reason first; every other move happens and can be undone. */
  const askMove = (ticket: OrgTicketItem, to: OrgTicketStatus) =>
    moveNeedsReason(to) ? setMove({ ticket, to }) : void moveNow(ticket, to);
  const [lifted, setLifted] = useState<OrgTicketItem | null>(null);
  const [dropOver, setDropOver] = useState<OrgTicketStatus | null>(null);
  /** The column under the pointer, when the ticket may go there. */
  const columnFor = ({ item, target }: DragOver<OrgTicketItem>): OrgTicketStatus | null => {
    const status = target?.closest("[data-ticket-column]")?.getAttribute("data-ticket-column");
    return isTicketStatus(status) && canMove(item.status, status) ? status : null;
  };
  const drag = useDrag<OrgTicketItem>({
    touch: true,
    sourceAt: (target) => {
      const element = target.closest<HTMLElement>("[data-ticket-card]");
      const item = ticketOf(element);
      return element === null || item === undefined ? null : { element, item };
    },
    onStart: ({ item }) => setLifted(item),
    onMove: (over) => setDropOver(columnFor(over)),
    onDrop: (over) => {
      const to = columnFor(over);
      if (to === null) return;
      askMove(over.item, to);
      return () =>
        document.querySelector<HTMLElement>(
          `[data-ticket-card="${CSS.escape(over.item.ticketId)}"]`,
        );
    },
    onEnd: () => {
      setLifted(null);
      setDropOver(null);
    },
  });

  /** A ticket's face: its title, what holds it up, where it hangs, then whose it is and by when. */
  const ticketFace = (t: OrgTicketItem) => {
    const open = isOpen(t.status);
    const late = open && t.due !== undefined ? daysLate(t.due, todayKey) : 0;
    const asksMe = waitsForMe(t, me);
    return (
      <>
        <BoardCardTitle className="line-clamp-3">{t.title}</BoardCardTitle>
        {open && isBlocked(t) && (
          <BoardCardNotice>
            <OctagonPauseIcon aria-hidden />
            <span className="line-clamp-3">
              <span className="sr-only">{`${S.company.tickets.blocked}: `}</span>
              {t.blocked}
              {t.blockedBy !== undefined && t.blockedBy !== me && (
                <span className="ms-1.5 text-muted-foreground">
                  {S.company.tickets.waitsOn(
                    titles.get(t.blockedBy) ?? principalLabel(t.blockedBy, names),
                  )}
                </span>
              )}
            </span>
          </BoardCardNotice>
        )}
        {t.invalid !== undefined && (
          <BoardCardNotice>
            <CircleAlertIcon aria-hidden />
            <span>{S.company.tickets.invalid}</span>
          </BoardCardNotice>
        )}
        {t.parent !== undefined && (
          <BoardCardDescription className="truncate">
            {S.company.tickets.parentLine(titles.get(t.parent) ?? t.parent)}
          </BoardCardDescription>
        )}
        <BoardCardFooter>
          {asksMe ? (
            <BoardCardAsk>{S.company.tickets.waitsForYou}</BoardCardAsk>
          ) : (
            <PrincipalChip principal={t.owner} names={names} size={16} />
          )}
          <BoardCardMeta>
            {t.due !== undefined &&
              (late > 0 ? (
                <BoardCardFact urgent>{S.company.tickets.daysLate(late)}</BoardCardFact>
              ) : (
                <BoardCardFact>{shortDay(t.due, todayKey)}</BoardCardFact>
              ))}
            <BoardCardFact urgent={open && t.priority === "P0"}>{t.priority}</BoardCardFact>
          </BoardCardMeta>
        </BoardCardFooter>
      </>
    );
  };

  /** A ticket: the button that opens it and that a drag lifts; its place is dim meanwhile. */
  const ticketCard = (t: OrgTicketItem) => (
    <BoardCard
      key={t.ticketId}
      data-ticket-card={t.ticketId}
      onClick={() => openTicket(t.ticketId)}
    >
      {ticketFace(t)}
    </BoardCard>
  );

  const columns = board === null ? null : boardColumns(board, { show, me, todayKey, query, names });
  const narrowed = show !== "all" || query.trim() !== "";
  const totals = board === null ? null : showCounts(board, { me, todayKey });
  // Nobody has filed anything yet: one sentence and the button, instead of five titles over nothing.
  const none = totals !== null && totals.all === 0;
  // Only the choices that show something; one that did stays until the page is left, so that the
  // row does not move under the pointer when its last ticket is dealt with.
  const [seen, setSeen] = useState<readonly TicketShow[]>([]);
  const fresh = TICKET_SHOWS.filter((s) => (totals?.[s] ?? 0) > 0 && !seen.includes(s));
  if (fresh.length > 0) setSeen([...seen, ...fresh]);
  const asks = none ? [] : TICKET_SHOWS.filter((s) => s === show || seen.includes(s));
  const noneMatch =
    !none &&
    narrowed &&
    columns !== null &&
    lifted === null &&
    columns.every((c) => c.tickets.length === 0);
  const invalids = board === null ? [] : invalidTickets(board);
  // Another choice of what to show swaps every column's cards (or the one Empty) at once: the
  // board's box stays and fades the new board in, as it does when the skeleton gives way. The search
  // filters as it is typed, so it is not a swap and does not fade.
  const boardBox = useRef<HTMLDivElement>(null);
  useSwapFade(boardBox, `${show}:${board === null ? "loading" : "ready"}`);

  return (
    <OrgPage
      title={S.nav.org.tickets}
      wide
      fill
      actions={
        none ? undefined : (
          <>
            <SearchInput
              size="sm"
              aria-label={S.company.tickets.searchPlaceholder}
              placeholder={S.company.tickets.searchPlaceholder}
              value={query}
              onValueChange={setQuery}
            />
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <PlusIcon />
              {S.company.tickets.create}
            </Button>
          </>
        )
      }
    >
      <div ref={boardBox} className="flex h-full flex-col gap-4">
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

        {asks.length > 1 && (
          <Segmented
            size="sm"
            aria-label={S.company.tickets.show}
            value={show}
            onValueChange={(next) => choose(next as TicketShow)}
            className="shrink-0 self-start"
          >
            {asks.map((s) => (
              <SegmentedItem key={s} value={s}>
                {S.company.tickets.shows[s]}
                <span className="text-muted-foreground tabular-nums">{totals?.[s] ?? ""}</span>
              </SegmentedItem>
            ))}
          </Segmented>
        )}

        {none && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{S.company.tickets.empty}</EmptyTitle>
              <EmptyDescription>{S.company.tickets.emptyHint}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" onClick={() => setCreateOpen(true)}>
                <PlusIcon />
                {S.company.tickets.create}
              </Button>
            </EmptyContent>
          </Empty>
        )}

        {noneMatch && (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>
                {query.trim() !== ""
                  ? S.company.tickets.noMatchFor(query.trim())
                  : S.company.tickets.noneShown[show]}
              </EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setQuery("");
                  if (show !== "all") choose("all");
                }}
              >
                {query.trim() !== "" ? S.company.tickets.clearSearch : S.company.tickets.showAll}
              </Button>
            </EmptyContent>
          </Empty>
        )}

        {/* The board scrolls sideways out to the page's edges, and each column by itself. */}
        <PageFrameBleed
          ref={drag.areaRef}
          {...drag.props}
          aria-label={S.company.tickets.boardLabel}
          className={cn("min-h-0 flex-1", (noneMatch || none) && "hidden")}
        >
          <ContextMenu>
            <ContextMenuTrigger
              render={<Board />}
              // One menu for the board, about the card it was asked on; none off a card. A finger's
              // long press lifts the card, so the menu does not listen for it.
              onContextMenuCapture={(e) => {
                const at = ticketOf((e.target as Element).closest("[data-ticket-card]"));
                if (at === undefined || lifted !== null) e.stopPropagation();
                else setMenuOf(at);
              }}
              onTouchStartCapture={(e) => e.stopPropagation()}
            >
              {TICKET_COLUMNS.map((status) => {
                const column = columns?.find((c) => c.status === status);
                const tickets = column?.tickets;
                const shown =
                  column === undefined
                    ? []
                    : narrowed || whole.includes(status)
                      ? column.tickets
                      : firstOf(column);
                const label = S.company.tickets.columns[status] ?? status;
                const can = lifted !== null && canMove(lifted.status, status);
                return (
                  <BoardColumn
                    key={status}
                    aria-label={tickets === undefined ? label : `${label}, ${tickets.length}`}
                    aria-busy={tickets === undefined}
                    empty={tickets?.length === 0}
                    {...(can ? { drop: dropOver === status ? "over" : "can" } : {})}
                    data-ticket-column={status}
                  >
                    <BoardColumnHeader>
                      <BoardColumnTitle>{label}</BoardColumnTitle>
                      <BoardColumnCount>{tickets?.length}</BoardColumnCount>
                    </BoardColumnHeader>
                    {tickets === undefined
                      ? failed === null && (
                          <BoardColumnContent>
                            <Skeleton className="h-20" />
                            <Skeleton className="h-20" />
                          </BoardColumnContent>
                        )
                      : tickets.length > 0 && (
                          <BoardColumnContent>
                            {shown.map(ticketCard)}
                            {shown.length < tickets.length && (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => setWhole((was) => [...was, status])}
                              >
                                {S.company.tickets.allClosed(tickets.length)}
                              </Button>
                            )}
                          </BoardColumnContent>
                        )}
                  </BoardColumn>
                );
              })}
            </ContextMenuTrigger>
            <ContextMenuContent>
              {menuOf !== null && (
                <>
                  <ContextMenuItem onClick={() => openTicket(menuOf.ticketId)}>
                    {S.company.tickets.open}
                  </ContextMenuItem>
                  <ContextMenuSeparator />
                  <ContextMenuGroup>
                    <ContextMenuLabel>{S.company.tickets.moveTo}</ContextMenuLabel>
                    {TICKET_COLUMNS.filter((to) => canMove(menuOf.status, to)).map((to) => (
                      <ContextMenuItem key={to} onClick={() => askMove(menuOf, to)}>
                        {S.company.tickets.columns[to] ?? to}
                      </ContextMenuItem>
                    ))}
                  </ContextMenuGroup>
                </>
              )}
            </ContextMenuContent>
          </ContextMenu>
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

      {/* The one move that asks something: a refusal carries its reason. */}
      <RejectTicketDialog
        title={move?.ticket.title ?? null}
        onClose={() => setMove(null)}
        onConfirm={(reason) => {
          if (move === null) return;
          setMove(null);
          void moveNow(move.ticket, move.to, reason);
        }}
      />

      <CreateTicketDialog
        open={createOpen}
        projectId={projectId}
        orgId={orgId}
        employees={employees.map((e) => ({ agentId: e.agentId, name: e.name }))}
        tickets={board === null ? [] : allTickets(board)}
        onClose={() => setCreateOpen(false)}
        onCreated={(ticketId) => {
          setCreateOpen(false);
          company.ticketsChanged();
          openTicket(ticketId);
        }}
      />
    </OrgPage>
  );
}

interface CreateTicketDialogProps {
  open: boolean;
  projectId: string;
  orgId: string;
  employees: ReadonlyArray<{ agentId: string; name: string }>;
  tickets: readonly OrgTicketItem[];
  onClose: () => void;
  onCreated: (ticketId: string) => void;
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
  const [busy, setBusy] = useState(false);
  const memberIds = useProjectMemberIds(projectId);
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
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
      document.getElementById(`${ids}-${found.title !== undefined ? "title" : "slug"}`)?.focus();
      return;
    }
    setBusy(true);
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
      discardUnsaved(form.scope);
      onCreated(detail.ticketId);
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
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
                id={`${ids}-slug`}
                label={S.company.tickets.slug}
                optional
                value={slug}
                info={S.company.tickets.slugHint}
                {...(errors.slug !== undefined ? { error: errors.slug } : {})}
                mono
                onChange={(v) => form.patch({ slug: v })}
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
            </FieldGroup>
          </DialogBody>
          {/* A submit button inside the form: Enter in a one-line field creates, as Create does. */}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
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
