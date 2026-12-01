/**
 * The ticket board: five columns in lifecycle order (shaping in ticket-board.ts), each with
 * its colour bar and count, a card per ticket — title, priority, due date (danger once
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
} from "@prismshadow/penguin-server/api";
import { Count, GlyphIcon, toastSuccess } from "@prismshadow/penguin-ui";
import { ClockCompactIcon } from "@prismshadow/penguin-ui/icons";
import {
  Alert,
  AlertDescription,
  Button,
  DateField,
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  ICON_SIZE,
  Input,
  Label,
  SearchInput,
  Segmented,
  Select,
  Skeleton,
  Switch,
  Textarea,
  discardUnsaved,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-ui/primitives";
import {
  api,
  S,
  orgKey,
  apiErrorText,
  useDocumentTitle,
  toneDot,
  toneInk,
  useAuth,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";
import { OrgPage, useOrg } from "./org-layout";
import {
  BlockedBadge,
  INVALID_ICON,
  PrincipalChip,
  PriorityBadge,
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
import { MoveTicketConfirm } from "./ticket-dialog";
import { dismissHint, hintKey, isHintDismissed } from "./page-hints";
import { agentPrincipal, splitPrincipalList } from "./principals";
import { dayKey } from "./calendar-geom";
import { TICKET_COLUMN_ATTR, useTicketBoardDrag } from "./ticket-drag";

const PRIORITIES: readonly OrgTicketPriority[] = ["P0", "P1", "P2"];

/**
 * The colour bar atop each column. Proposed is neutral, in-progress takes the accent (it is
 * the column being worked, not a judgement), review waits on a person (attention), done is
 * finished well (success), rejected is danger.
 */
const COLUMN_BAR: Record<OrgTicketStatus, string> = {
  proposed: "bg-gray-300 dark:bg-gray-600",
  in_progress: "bg-accent",
  review: toneDot.attention,
  done: toneDot.success,
  rejected: toneDot.danger,
};

const columnClass =
  "flex min-h-[26rem] flex-col rounded-md border border-gray-200 bg-gray-50/60 transition-colors duration-150 dark:border-gray-800 dark:bg-gray-900/40";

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
      toastSuccess(S.company.tickets.moved);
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
          <span className="line-clamp-2 min-w-0 flex-1 text-sm font-medium leading-snug text-gray-900 dark:text-gray-100">
            {t.title}
          </span>
          {/* The priority reads with the title and shares its line, a size under it; the line
              below carries what is time-bound — the due date and the blocked mark. */}
          <span className="mt-px shrink-0">
            <PriorityBadge priority={t.priority} />
          </span>
          {t.invalid !== undefined && (
            <span className={`mt-0.5 shrink-0 ${toneInk.danger}`} data-tooltip={t.invalid}>
              <GlyphIcon d={INVALID_ICON} size={ICON_SIZE.inlineGlyph} />
              <span className="sr-only">{S.company.tickets.invalid}</span>
            </span>
          )}
        </span>
        {/* The time-bound line, drawn only when there is something on it: the priority has
            moved up to the title and an empty row would leave a gap under it. */}
        {(t.due !== undefined || isBlocked(t)) && (
          <span className="mt-2 flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
            {t.due !== undefined && (
              <span
                className={`inline-flex items-center gap-1 font-mono tabular-nums ${overdue ? toneInk.danger : ""}`}
                data-tooltip={
                  overdue ? `${S.company.tickets.overdue} · ${t.due}` : S.company.tickets.due
                }
                data-tooltip-extra={overdue}
              >
                <ClockCompactIcon size={ICON_SIZE.inlineGlyph} />
                {t.due}
                {overdue && <span className="sr-only">{S.company.tickets.overdue}</span>}
              </span>
            )}
            {isBlocked(t) && (
              <span className="ml-auto">
                <BlockedBadge
                  reason={t.blocked ?? ""}
                  {...(t.blockedBy !== undefined ? { by: t.blockedBy } : {})}
                />
              </span>
            )}
          </span>
        )}
        {t.parent !== undefined && (
          <span
            className="mt-2 block truncate text-xs text-gray-400 dark:text-gray-500"
            data-tooltip={titledHint(titles.get(t.parent), t.parent)}
            data-tooltip-content="text"
          >
            {S.company.tickets.parentLine(titles.get(t.parent) ?? t.parent)}
          </span>
        )}
        <span className="mt-2 flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
          <span
            className="flex min-w-0 text-gray-700 dark:text-gray-200"
            data-tooltip={`${S.company.tickets.owner} ${principalLabel(t.owner, names)}`}
          >
            <PrincipalChip principal={t.owner} names={names} size={ICON_SIZE.rowLead} />
          </span>
        </span>
      </>
    );
  };

  /** The card's frame: a hairline box, danger-edged when the server flagged the ticket. */
  const cardFrame = (t: OrgTicketItem) =>
    `block w-full rounded-md border bg-white p-3 text-left text-xs dark:bg-gray-900 ${
      t.invalid !== undefined
        ? "border-red-300 dark:border-red-800"
        : "border-gray-200 dark:border-gray-800"
    }`;

  /**
   * A card: one button over the whole face. Unselectable and without the platform's long-press
   * callout, so dragging it never selects its words and holding it on a touch screen never raises
   * a menu; dimmed in place while its ghost is being carried.
   */
  const card = (t: OrgTicketItem) => (
    <button
      key={t.ticketId}
      type="button"
      data-ticket-card={t.ticketId}
      data-tooltip={`${t.title} · ${t.ticketId} · ${S.company.tickets.dragHint}`}
      {...drag.cardProps(t)}
      className={`${cardFrame(t)} select-none transition-[border-color,opacity] duration-150 [-webkit-touch-callout:none] hover:border-gray-300 dark:hover:border-gray-600 ${
        lifted?.ticket.ticketId === t.ticketId ? "opacity-40" : ""
      }`}
    >
      {cardBody(t)}
    </button>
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
            size="sm"
            className="w-44"
            aria-label={S.company.tickets.searchPlaceholder}
            placeholder={S.company.tickets.searchPlaceholder}
            value={query}
            onChange={setQuery}
          />
          <label className="flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300">
            {S.company.tickets.blockedOnly}
            <Switch
              checked={blockedOnly}
              onChange={(v) => {
                setBlockedOnly(v);
                setQueryParams({ blocked: v ? "1" : null });
              }}
            />
          </label>
          <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
            {S.company.tickets.create}
          </Button>
        </>
      }
    >
      {error !== null && (
        <Alert
          tone="danger"
          role="alert"
          className="mb-3"
          retry={{ label: S.common.retry, onClick: () => void load() }}
        >
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {board !== null &&
        allTickets(board).length === 0 &&
        board.invalidFiles.length === 0 &&
        !hintDismissed && (
          <Alert
            tone="neutral"
            className="mb-3"
            dismiss={{
              ariaLabel: S.company.tickets.dismissHint,
              onClick: () => {
                dismissHint(emptyHintKey);
                setHintDismissed(true);
              },
            }}
          >
            <AlertDescription>{S.company.tickets.emptyHint}</AlertDescription>
          </Alert>
        )}

      <div ref={drag.boardRef} className="overflow-x-auto pb-2">
        <div className="grid min-w-[50rem] grid-cols-5 gap-3">
          {columns === null
            ? TICKET_COLUMNS.map((status) => <ColumnSkeleton key={status} status={status} />)
            : columns.map((col) => (
                <div
                  key={col.status}
                  role="group"
                  aria-label={`${S.company.tickets.columns[col.status] ?? col.status} · ${col.tickets.length}`}
                  {...{ [TICKET_COLUMN_ATTR]: col.status }}
                  className={`${columnClass} ${
                    dropOver === col.status
                      ? "border-accent ring-1 ring-accent"
                      : highlightColumn === col.status && isTicketStatus(highlightColumn)
                        ? "border-gray-400 dark:border-gray-600"
                        : ""
                  }`}
                >
                  <div className={`h-1 rounded-t-md ${COLUMN_BAR[col.status]}`} />
                  <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                    <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
                      {S.company.tickets.columns[col.status] ?? col.status}
                    </span>
                    <Count n={col.tickets.length} />
                  </div>
                  <div className="flex flex-1 flex-col gap-2 px-2 pb-2">
                    {col.tickets.map(card)}
                    {col.tickets.length === 0 && (
                      <div
                        className={`flex min-h-20 flex-1 items-center justify-center rounded-md border border-dashed px-2 text-center text-xs ${
                          dropOver === col.status
                            ? "border-accent text-gray-600 dark:text-gray-300"
                            : "border-gray-300 text-gray-400 dark:border-gray-700 dark:text-gray-500"
                        }`}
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
        <Alert tone="danger" className="mt-2">
          <AlertDescription>
            {invalids.length > 0 && (
              <>
                <p className="mb-1 flex items-center gap-1.5 font-medium">
                  <span data-slot="icon" className="shrink-0">
                    <GlyphIcon d={INVALID_ICON} size={ICON_SIZE.inlineGlyph} />
                  </span>
                  {S.company.tickets.invalidTickets}
                </p>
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
              </>
            )}
            {board !== null && board.invalidFiles.length > 0 && (
              <>
                <p className="mb-1 flex items-center gap-1.5 font-medium">
                  <span data-slot="icon" className="shrink-0">
                    <GlyphIcon d={INVALID_ICON} size={ICON_SIZE.inlineGlyph} />
                  </span>
                  {S.company.tickets.invalidFiles}
                </p>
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
            className="pointer-events-none fixed left-0 top-0 z-drag-preview"
          >
            <div className={`${cardFrame(lifted.ticket)} rotate-1 shadow-lg ring-1 ring-accent`}>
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

/** A column while the first fetch is out: the bar and header in place, two card-shaped placeholders. */
function ColumnSkeleton({ status }: { status: OrgTicketStatus }) {
  return (
    <div className={columnClass}>
      <div className={`h-1 rounded-t-md ${COLUMN_BAR[status]}`} />
      <div className="flex items-center justify-between gap-2 px-2.5 py-2">
        <span className="text-xs font-semibold text-gray-700 dark:text-gray-200">
          {S.company.tickets.columns[status] ?? status}
        </span>
        <Skeleton className="h-4 w-6 rounded-full" />
      </div>
      <div className="flex flex-col gap-2 px-2 pb-2">
        {Array.from(
          { length: status === "proposed" || status === "in_progress" ? 2 : 1 },
          (_, i) => (
            <div
              key={i}
              className="space-y-2 rounded-md border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
            >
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
      toastSuccess(S.company.tickets.created);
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
    <Dialog open onClose={requestClose}>
      <DialogContent widthClass="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{S.company.tickets.createTitle}</DialogTitle>
        </DialogHeader>
        <DialogBody>
          <div className="space-y-3">
            <Input
              size="sm"
              label={S.company.tickets.ticketTitle}
              required
              value={title}
              autoFocus
              onChange={(e) => form.patch({ title: e.target.value })}
            />
            <Input
              size="sm"
              label={S.company.tickets.slug}
              value={slug}
              info={S.company.tickets.slugHint}
              {...(slugBroken ? { error: S.company.tickets.slugInvalid } : {})}
              className="font-mono"
              onChange={(e) => form.patch({ slug: e.target.value })}
            />
            <Textarea
              size="sm"
              label={S.company.tickets.goal}
              rows={3}
              value={goal}
              info={S.company.tickets.goalHint}
              onChange={(e) => form.patch({ goal: e.target.value })}
            />
            <Textarea
              size="sm"
              label={S.company.tickets.acceptance}
              rows={3}
              value={acceptance}
              info={S.company.tickets.acceptanceHint}
              onChange={(e) => form.patch({ acceptance: e.target.value })}
            />
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Select
                size="sm"
                label={S.company.tickets.owner}
                value={owner}
                onChange={(e) => form.patch({ owner: e.target.value })}
              >
                <option value="">{S.company.tickets.ownerSelf}</option>
                {employees.map((e) => (
                  <option key={e.agentId} value={agentPrincipal(e.agentId)}>
                    {e.name}
                  </option>
                ))}
              </Select>
              <Select
                size="sm"
                label={S.company.tickets.parent}
                value={parent}
                onChange={(e) => form.patch({ parent: e.target.value })}
              >
                <option value="">{S.company.tickets.noParent}</option>
                {tickets.map((t) => (
                  <option key={t.ticketId} value={t.ticketId}>
                    {t.title}
                  </option>
                ))}
              </Select>
              <div>
                <Label>{S.company.tickets.priority}</Label>
                <Segmented
                  options={PRIORITIES.map((p) => ({ value: p, label: p }))}
                  value={priority}
                  onChange={(next) => form.patch({ priority: next })}
                  cols={3}
                />
              </div>
              <DateField
                size="sm"
                label={S.company.tickets.due}
                value={due}
                onChange={(next) => form.patch({ due: next })}
              />
            </div>
            <Input
              size="sm"
              label={S.company.tickets.notify}
              value={notify}
              hint={S.company.tickets.notifyHint}
              info={S.company.tickets.notifyInfo}
              className="font-mono"
              onChange={(e) => form.patch({ notify: e.target.value })}
            />
          </div>
        </DialogBody>
        <DialogFooter>
          <Button size="sm" onClick={requestClose} disabled={busy}>
            {S.common.cancel}
          </Button>
          <Button
            size="sm"
            variant="primary"
            disabled={busy || !valid}
            onClick={() => void submit()}
          >
            {S.common.create}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
