/**
 * The ticket board: five columns in lifecycle order (shaping in ticket-board.ts), each headed by
 * its status badge and count, a card per ticket — title, priority, due date (danger once
 * passed), the blocked badge, a muted line naming its parent, and its owner — a search box
 * and a blocked-only switch, moving a card between columns by dragging it, which
 * confirms the move (a move into rejected asks for a one-line reason) before posting it, the
 * create form, and the tickets and files the server could not accept.
 * The whole card is one button — the board's one exception to the company pages' rule against
 * whole-area click targets, and it holds no control of its own. A click anywhere on it (Enter
 * and Space too) opens the detail dialog in place (the shell's one host renders it, so the
 * board stays where it is). Dragging it moves it: a mouse or pen press that travels a few pixels
 * lifts the card, which follows the pointer and, released over another column, asks to move
 * there. A finger has to hold the card still for a moment before it lifts, so a finger that moves
 * scrolls the page as usual (ticket-press.ts, ticket-drag.ts). The dialog's move control is the
 * way to move a ticket without dragging. The create form's Create is live once a title is typed
 * and the slug, if any, keeps its rule; closing it with anything typed asks first.
 * The priority rides on the title's line, one size under it. What a card deliberately does
 * not carry is the session count, the cost and any live session status — those are the
 * dialog's, and a ticket is not the place to watch a session run.
 * The board is always on screen: a skeleton of it until the first fetch, the empty columns
 * as drop zones — with a one-line note above them while the organization has no tickets at
 * all, dismissible and repeated in the page's "?" — the board plus an error strip when a
 * refetch fails.
 * `?column=` / `?blocked=1` deep links arrive from the overview, and `?ticket=` is this
 * page's own: it opens the dialog on arrival and follows it while it is open, so a ticket
 * being read can be linked to and survives a reload. No other page writes it — the dialog is
 * shell state, not a route.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FieldGroup,
  Label,
  SearchInput,
  Skeleton,
  Spinner,
  Switch,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import { CircleAlertIcon, ClockIcon, InfoIcon, XIcon } from "lucide-react";
import { discardUnsaved, useFormDraft, useGuardedClose } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  orgKey,
  apiErrorText,
  useDocumentTitle,
  useAuth,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";
import { OrgPage, useOrg } from "./org-layout";
import {
  BlockedBadge,
  ErrorLine,
  Hint,
  InvalidIcon,
  PrincipalChip,
  PriorityBadge,
  TicketStatusBadge,
  TitleButton,
  principalLabel,
  titledHint,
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
  PriorityField,
  TicketSelectField,
  TicketTextField,
} from "./ticket-dialog";
import { dismissHint, hintKey, isHintDismissed } from "./page-hints";
import { agentPrincipal, splitPrincipalList } from "./principals";
import { dayKey } from "./calendar-geom";
import { TICKET_COLUMN_ATTR, useTicketBoardDrag } from "./ticket-drag";

/**
 * A column: a quiet well holding its cards. Its status is said in its header (a word on a badge
 * whose colour follows the status: review waits, done finishes, rejected fails), never as a
 * coloured rule.
 */
const columnClass =
  "flex min-h-[26rem] flex-col rounded-xl bg-muted/40 ring-1 ring-foreground/10 transition-shadow duration-150";

export function TicketsPage() {
  const { projectId, orgId, org } = useOrg();
  const company = useCompany();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.tickets}` : S.nav.org.tickets);
  const [board, setBoard] = useState<OrgTicketsResponse | null>(null);
  const [chart, setChart] = useState<OrgChartResponse | null>(null);
  const [error, setError] = useState<ReactNode>(null);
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
    try {
      const [b, c] = await Promise.all([
        api.listOrgTickets(projectId, orgId),
        api.getOrgChart(projectId, orgId),
      ]);
      setBoard(b);
      setChart(c);
      setError(null);
    } catch (e) {
      setError(
        failureNode(e, {
          text: S.company.tickets.loadFailed(apiErrorText(e)),
          what: "an organization's tickets could not be loaded",
        }),
      );
    }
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

  /** A card's face: the title with its priority first, then what decides its urgency, then where it hangs and who holds it. */
  const cardBody = (t: OrgTicketItem) => {
    const overdue = isOverdue(t.due, todayKey) && t.status !== "done" && t.status !== "rejected";
    return (
      <>
        <span className="flex items-start gap-1.5">
          <span className="line-clamp-2 min-w-0 flex-1 text-sm leading-snug font-medium text-foreground">
            {t.title}
          </span>
          {/* The priority reads with the title and shares its line, a size under it; the line
              below carries what is time-bound — the due date and the blocked mark. */}
          <span className="mt-px shrink-0">
            <PriorityBadge priority={t.priority} />
          </span>
          {t.invalid !== undefined && (
            <Hint label={t.invalid}>
              <span className="mt-0.5 shrink-0 text-destructive">
                <InvalidIcon aria-hidden className="size-3.5" />
                <span className="sr-only">{S.company.tickets.invalid}</span>
              </span>
            </Hint>
          )}
        </span>
        {/* The time-bound line, drawn only when there is something on it: the priority has
            moved up to the title and an empty row would leave a gap under it. */}
        {(t.due !== undefined || isBlocked(t)) && (
          <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            {t.due !== undefined && (
              <Hint
                label={overdue ? `${S.company.tickets.overdue} · ${t.due}` : S.company.tickets.due}
              >
                <span
                  className={cn(
                    "inline-flex items-center gap-1 font-mono tabular-nums",
                    overdue && "text-destructive",
                  )}
                >
                  <ClockIcon aria-hidden className="size-3" />
                  {t.due}
                  {overdue && <span className="sr-only">{S.company.tickets.overdue}</span>}
                </span>
              </Hint>
            )}
            {isBlocked(t) && (
              <span className="ms-auto">
                <BlockedBadge
                  reason={t.blocked ?? ""}
                  {...(t.blockedBy !== undefined ? { by: t.blockedBy } : {})}
                />
              </span>
            )}
          </span>
        )}
        {t.parent !== undefined && (
          <Hint label={titledHint(titles.get(t.parent), t.parent)}>
            <span className="mt-2 block truncate text-xs text-muted-foreground">
              {S.company.tickets.parentLine(titles.get(t.parent) ?? t.parent)}
            </span>
          </Hint>
        )}
        <span className="mt-2 flex items-center gap-2 text-xs">
          <Hint label={`${S.company.tickets.owner} ${principalLabel(t.owner, names)}`}>
            <span className="flex min-w-0 text-foreground">
              <PrincipalChip principal={t.owner} names={names} size={16} />
            </span>
          </Hint>
        </span>
      </>
    );
  };

  /** The card's frame: a raised surface, ringed in the destructive hue when the server flagged the ticket. */
  const cardFrame = (t: OrgTicketItem) =>
    cn(
      "block w-full rounded-lg bg-card p-3 text-start text-xs text-card-foreground ring-1",
      t.invalid !== undefined ? "ring-destructive/50" : "ring-foreground/10",
    );

  /**
   * A card: one button over the whole face. Unselectable and without the platform's long-press
   * callout, so dragging it never selects its words and holding it on a touch screen never raises
   * a menu; dimmed in place while its ghost is being carried.
   */
  const card = (t: OrgTicketItem) => (
    <Hint key={t.ticketId} label={`${t.title} · ${t.ticketId} · ${S.company.tickets.dragHint}`}>
      <button
        type="button"
        data-ticket-card={t.ticketId}
        {...drag.cardProps(t)}
        className={cn(
          cardFrame(t),
          "select-none outline-none transition-[box-shadow,opacity] duration-150 [-webkit-touch-callout:none] hover:ring-foreground/25 focus-visible:ring-2 focus-visible:ring-ring",
          lifted?.ticket.ticketId === t.ticketId && "opacity-40",
        )}
      >
        {cardBody(t)}
      </button>
    </Hint>
  );

  const columns = board === null ? null : boardColumns(board, { blockedOnly, query, names });
  const narrowed = blockedOnly || query.trim() !== "";
  const invalids = board === null ? [] : invalidTickets(board);

  return (
    <OrgPage
      title={S.nav.org.tickets}
      info={S.company.tickets.info}
      wide
      actions={
        <>
          <SearchInput
            className="w-44"
            aria-label={S.company.tickets.searchPlaceholder}
            placeholder={S.company.tickets.searchPlaceholder}
            value={query}
            onValueChange={setQuery}
          />
          <Label className="gap-2 text-sm font-normal text-muted-foreground">
            {S.company.tickets.blockedOnly}
            <Switch
              checked={blockedOnly}
              onCheckedChange={(v) => {
                setBlockedOnly(v);
                setQueryParams({ blocked: v ? "1" : null });
              }}
            />
          </Label>
          <Button onClick={() => setCreateOpen(true)}>{S.company.tickets.create}</Button>
        </>
      }
    >
      {error !== null && (
        <ErrorLine className="mb-3" message={error} onRetry={() => void load()} />
      )}

      {board !== null &&
        allTickets(board).length === 0 &&
        board.invalidFiles.length === 0 &&
        !hintDismissed && (
          <Alert className="mb-3" role="status">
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

      <div ref={drag.boardRef} className="overflow-x-auto p-px pb-2">
        <div className="grid min-w-[50rem] grid-cols-5 gap-3">
          {columns === null
            ? TICKET_COLUMNS.map((status) => <ColumnSkeleton key={status} status={status} />)
            : columns.map((col) => (
                <div
                  key={col.status}
                  role="group"
                  aria-label={`${S.company.tickets.columns[col.status] ?? col.status} · ${col.tickets.length}`}
                  {...{ [TICKET_COLUMN_ATTR]: col.status }}
                  className={cn(
                    columnClass,
                    dropOver === col.status
                      ? "ring-2 ring-ring"
                      : highlightColumn === col.status &&
                          isTicketStatus(highlightColumn) &&
                          "ring-foreground/30",
                  )}
                >
                  <ColumnHeader status={col.status} count={col.tickets.length} />
                  <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
                    {col.tickets.map(card)}
                    {col.tickets.length === 0 && (
                      <div
                        className={cn(
                          "flex min-h-20 flex-1 items-center justify-center rounded-lg border border-dashed px-2 text-center text-xs",
                          dropOver === col.status
                            ? "border-ring text-foreground"
                            : "border-border text-muted-foreground",
                        )}
                      >
                        {lifted !== null && canMove(lifted.ticket.status, col.status)
                          ? S.company.tickets.dropHere
                          : narrowed
                            ? S.company.tickets.searchNoMatch
                            : S.company.tickets.columnEmpty}
                      </div>
                    )}
                  </div>
                </div>
              ))}
        </div>
      </div>

      {(invalids.length > 0 || (board !== null && board.invalidFiles.length > 0)) && (
        <Alert variant="destructive" className="mt-2">
          <CircleAlertIcon />
          <AlertTitle>
            {invalids.length > 0 ? S.company.tickets.invalidTickets : S.company.tickets.invalidFiles}
          </AlertTitle>
          <AlertDescription className="text-foreground">
            {invalids.length > 0 && (
              <ul className="mb-2 space-y-1">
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
                  <p className="mb-1 font-medium">{S.company.tickets.invalidFiles}</p>
                )}
                <ul className="space-y-1 font-mono">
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

      {/* The lifted card's ghost: the card's own face at its own width, following the
          pointer above everything else and never under it — the column hit test reads through
          it. The pointer's moves write its position straight to the element. */}
      {lifted !== null &&
        createPortal(
          <div
            ref={drag.ghostRef}
            aria-hidden
            style={{ width: lifted.width, transform: drag.ghostTransform() }}
            className="pointer-events-none fixed top-0 left-0 z-drag-preview"
          >
            <div className={cn(cardFrame(lifted.ticket), "rotate-1 shadow-lg ring-ring")}>
              {cardBody(lifted.ticket)}
            </div>
          </div>,
          document.body,
        )}

      {/* Move confirmation: the target column, and a reason when the target is rejected —
          the same dialog the detail's own move goes through. */}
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
        onCreated={(ticketId) => {
          setCreateOpen(false);
          company.ticketsChanged();
          openTicket(ticketId);
        }}
      />
    </OrgPage>
  );
}

/** A column's head: its status as a badge in the status's colour, and how many cards it holds. */
function ColumnHeader({ status, count }: { status: OrgTicketStatus; count: number | null }) {
  return (
    <div className="flex items-center justify-between gap-2 px-2.5 py-2">
      <TicketStatusBadge status={status} />
      {count === null ? (
        <Skeleton className="h-4 w-6" />
      ) : (
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      )}
    </div>
  );
}

/** A column while the first fetch is out: the header in place, card-shaped placeholders. */
function ColumnSkeleton({ status }: { status: OrgTicketStatus }) {
  return (
    <div className={columnClass} aria-busy="true">
      <ColumnHeader status={status} count={null} />
      <div className="flex flex-col gap-2 px-2 pb-2">
        {Array.from(
          { length: status === "proposed" || status === "in_progress" ? 2 : 1 },
          (_, i) => (
            <div key={i} className="space-y-2 rounded-lg bg-card p-3 ring-1 ring-foreground/10">
              <Skeleton className="h-3.5 w-4/5" />
              <Skeleton className="h-3 w-2/5" />
              <Skeleton className="h-3 w-3/5" />
            </div>
          ),
        )}
      </div>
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
  onCreated: (ticketId: string) => void;
}

/** The create form, mounted per opening. Exported for test/company-dialogs-guard.test.ts. */
export function CreateTicketDialog({ open, ...props }: CreateTicketDialogProps) {
  // Mounted only while open, so every opening starts blank.
  return open ? <CreateTicketForm {...props} /> : null;
}

function CreateTicketForm({
  projectId,
  orgId,
  employees,
  tickets,
  onClose,
  onCreated,
}: Omit<CreateTicketDialogProps, "open">) {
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
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  // The rule sits behind the "?", so a slug that breaks it says so as it is typed.
  const slugBroken = slug.trim() !== "" && !isTicketSlug(slug.trim());
  const valid = title.trim() !== "" && !slugBroken;

  const submit = async () => {
    if (!valid || busy) return;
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
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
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
          <FieldGroup className="gap-4">
            <TicketTextField
              label={S.company.tickets.ticketTitle}
              required
              value={title}
              autoFocus
              onChange={(v) => form.patch({ title: v })}
            />
            <TicketTextField
              label={S.company.tickets.slug}
              value={slug}
              info={S.company.tickets.slugHint}
              {...(slugBroken ? { error: S.company.tickets.slugInvalid } : {})}
              mono
              onChange={(v) => form.patch({ slug: v })}
            />
            <TicketTextField
              label={S.company.tickets.goal}
              rows={3}
              value={goal}
              info={S.company.tickets.goalHint}
              onChange={(v) => form.patch({ goal: v })}
            />
            <TicketTextField
              label={S.company.tickets.acceptance}
              rows={3}
              value={acceptance}
              info={S.company.tickets.acceptanceHint}
              onChange={(v) => form.patch({ acceptance: v })}
            />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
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
              <PriorityField value={priority} onChange={(next) => form.patch({ priority: next })} />
              <DueField value={due} onChange={(next) => form.patch({ due: next })} />
            </div>
            <TicketTextField
              label={S.company.tickets.notify}
              value={notify}
              description={S.company.tickets.notifyHint}
              info={S.company.tickets.notifyInfo}
              mono
              onChange={(v) => form.patch({ notify: v })}
            />
          </FieldGroup>
          {/* A submit button inside the form: Enter in a one-line field creates, as Create does. */}
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy || !valid}>
              {busy && <Spinner />}
              {S.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
