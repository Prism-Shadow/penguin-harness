/**
 * A ticket's detail, as the dialog every company surface opens in place — the board, the
 * finance ledger, the overview's inbox and a channel's ticket reference all put the same
 * window on screen instead of carrying the reader to another page. The shell state says which
 * ticket is open (company-state.tsx) and `TicketDialogHost`, mounted once by the organization
 * layout, is what renders it.
 *
 * The header names the ticket with its priority chip on the same line, and carries the back
 * control while a parent or a child has been followed from inside the dialog. The body holds,
 * in reading order, the identity line (status, the blocked mark, the id with a copy button,
 * this ticket's cost and the total), the blocked strip saying why and on whom it waits, the
 * header fields (the one owner, parent, notify, due, created), the goal, the acceptance
 * criteria, the progress prose with its one-line append, the result, and under them three
 * disclosures folded on every visit: the child tickets with the total cost, the ticket's own
 * sessions, and the operation history, newest first. Each editable section edits in place with
 * its own save / cancel; the footer holds the block / unblock and move actions. A section's
 * Save writes at once and is live only while the section differs from the ticket and its title
 * is not empty; leaving a section with unsaved edits — its Cancel, the dialog's close, a parent
 * or child followed, Back, a session opened — asks first. The move and the unblock still
 * confirm: they are actions on the ticket, not a form's Save.
 *
 * The parent, a child and a ticket session are each opened by clicking their title — a text
 * button that underlines on hover and names its destination in its tooltip — while the rest of
 * their row stays inert, so the controls and marks beside a title are never a click target.
 * A parent or a child swaps the dialog's own ticket. Only a session leaves the page, since a
 * conversation has no in-place form: it opens as the full conversation page and joins the
 * company sidebar's Temporary group (temp-session.ts).
 * A session's live status is not drawn: a ticket reports its own work, not what a session is
 * doing this second.
 */
import { Fragment, useCallback, useEffect, useId, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import type {
  OrgEmployeeItem,
  OrgTicketDetail,
  OrgTicketItem,
  OrgTicketPriority,
  OrgTicketStatus,
  OrgTicketUpdateRequest,
} from "@prismshadow/penguin-library-organization/types";

import {
  Alert,
  AlertDescription,
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  CopyButton,
  DatePicker,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  Spinner,
  Textarea,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  TriangleAlertIcon,
  XIcon,
} from "lucide-react";
import {
  guardLeave,
  useFormDraft,
  useGuardedClose,
  useUnsavedChanges,
} from "@prismshadow/penguin-ui";
import {
  api,
  S,
  formatDateTime,
  formatMoney,
  useAuth,
  useProject,
  useTheme,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";

import { PathMarkdown, PathText } from "./path-capsule";
import {
  BlockedBadge,
  ErrorLine,
  Hint,
  InfoFieldLabel,
  PrincipalChip,
  PriorityBadge,
  QuietLine,
  TicketStatusBadge,
  TitleButton,
  principalLabel,
  titledHint,
} from "./shared";
import { agentPrincipal, splitPrincipalList } from "./principals";
import {
  TICKET_COLUMNS,
  allTickets,
  isBlocked,
  isOverdue,
  moveNeedsReason,
  ticketCreatedDate,
} from "./ticket-board";
import { ticketHistoryRows, ticketSummaryCounts } from "./ticket-history";
import { dayKey } from "./calendar-geom";
import { chatPath } from "./temp-session";

const PRIORITIES: readonly OrgTicketPriority[] = ["P0", "P1", "P2"];

/** The sections that edit in place; one at a time, so a save always names what it rewrites. */
type Section = "summary" | "goal" | "acceptance" | "result";

interface SummaryDraft {
  title: string;
  owner: string;
  parent: string;
  notify: string;
  priority: OrgTicketPriority;
  due: string;
}

/** The summary section's fields as the ticket opens them. */
function summaryOf(detail: OrgTicketDetail): SummaryDraft {
  return {
    title: detail.title,
    owner: detail.owner,
    parent: detail.parent ?? "",
    notify: detail.notify.join(", "),
    priority: detail.priority,
    due: detail.due ?? "",
  };
}

/** A text section's stored body. */
function textOf(detail: OrgTicketDetail, section: Exclude<Section, "summary">): string {
  return section === "goal"
    ? detail.goal
    : section === "acceptance"
      ? detail.acceptanceCriteria
      : detail.result;
}

/**
 * What the open section changed, as the update body: empty when nothing did. A ticket always
 * has an owner and a title, so an emptied one is not sent (and holds Save, see the dialog).
 */
function sectionUpdate(
  detail: OrgTicketDetail,
  editing: Section,
  summary: SummaryDraft | null,
  text: string,
): OrgTicketUpdateRequest {
  const body: OrgTicketUpdateRequest = {};
  if (editing === "summary") {
    if (summary === null) return body;
    const d = summary;
    if (d.title.trim() && d.title.trim() !== detail.title) body.title = d.title.trim();
    if (d.owner !== "" && d.owner !== detail.owner) body.owner = d.owner;
    if (d.parent !== (detail.parent ?? "")) body.parent = d.parent === "" ? null : d.parent;
    const notify = splitPrincipalList(d.notify);
    if (notify.join(",") !== detail.notify.join(",")) body.notify = notify;
    if (d.priority !== detail.priority) body.priority = d.priority;
    if (d.due !== (detail.due ?? "")) body.due = d.due === "" ? null : d.due;
  } else if (text !== textOf(detail, editing)) {
    if (editing === "goal") body.goal = text;
    else if (editing === "acceptance") body.acceptanceCriteria = text;
    else body.result = text;
  }
  return body;
}

/**
 * The one mount of the ticket dialog, rendered by the organization layout beside the routed
 * page. Every surface opens a ticket by naming it in the shell state and this follows, so a
 * detail is read where the reader already is — no page switch, and the dialog survives one.
 */
export function TicketDialogHost() {
  const company = useCompany();
  const target = company.ticketDialog;
  if (target === null) return null;
  return (
    <TicketDialog
      projectId={target.projectId}
      orgId={target.orgId}
      ticketId={target.ticketId}
      canGoBack={company.ticketBackDepth > 0}
      onBack={company.backTicket}
      onClose={company.closeTicket}
      onOpenTicket={(ticketId) => company.openTicket(target.projectId, target.orgId, ticketId)}
      onChanged={company.ticketsChanged}
    />
  );
}

function TicketDialog({
  projectId,
  orgId,
  ticketId,
  canGoBack,
  onBack,
  onClose,
  onChanged,
  onOpenTicket,
}: {
  projectId: string;
  orgId: string;
  ticketId: string;
  /** A parent or a child was followed to get here, so the header offers the way back. */
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  /** A write landed: the surfaces listing tickets refetch off the shell's version. */
  onChanged: () => void;
  /** Swap the dialog's ticket for another (a child, the parent). */
  onOpenTicket: (ticketId: string) => void;
}) {
  const navigate = useNavigate();
  const company = useCompany();
  const { setCurrentAgentId } = useProject();
  const { currency } = useTheme();
  const { user } = useAuth();
  const me = user?.userId ?? null;
  const [detail, setDetail] = useState<OrgTicketDetail | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  /** The organization's board and roster: the parent picker, the child titles, the owner options. */
  const [tickets, setTickets] = useState<readonly OrgTicketItem[]>([]);
  const [employees, setEmployees] = useState<readonly OrgEmployeeItem[]>([]);
  /**
   * The organization whose board and roster are on hand, set once that fetch settles — resolved
   * or failed. Settled rather than succeeded: when it fails the ids are all this dialog has, and
   * waiting for names that are never coming would hold the skeleton open forever.
   */
  const [contextOrg, setContextOrg] = useState<string | null>(null);
  const [editing, setEditing] = useState<Section | null>(null);
  const [summaryDraft, setSummaryDraft] = useState<SummaryDraft | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [confirmUnblock, setConfirmUnblock] = useState(false);
  const [blockOpen, setBlockOpen] = useState(false);
  const [progressText, setProgressText] = useState("");
  const [moveTarget, setMoveTarget] = useState("");
  const [pendingMove, setPendingMove] = useState<OrgTicketStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const names = new Map(employees.map((e) => [e.agentId, e.name]));
  const titles = new Map(tickets.map((t) => [t.ticketId, t.title]));
  /** Whether the board and roster on hand are this organization's, so the fields can read names. */
  const contextReady = contextOrg === `${projectId}/${orgId}`;
  const { tickets: ticketsVersion, runs: runsVersion } = company.versions;
  /** The open section's update: what Save would send; empty while nothing changed. */
  const pendingUpdate =
    detail === null || editing === null
      ? {}
      : sectionUpdate(detail, editing, summaryDraft, textDraft);
  /** The open section holds an edit; an emptied title is one too, though it holds Save. */
  const sectionDirty =
    detail !== null &&
    editing !== null &&
    (Object.keys(pendingUpdate).length > 0 ||
      (editing === "summary" && summaryDraft !== null && summaryDraft.title.trim() === ""));
  const sectionValid = !(editing === "summary" && summaryDraft?.title.trim() === "");
  // The dialog's own scope: its close, a section's Cancel and a swap of the ticket ask about the
  // open section, and nothing on the page beneath.
  const scope = `ticket-dialog:${projectId}/${orgId}`;
  useUnsavedChanges(sectionDirty, { scope, discard: () => setEditing(null) });
  const requestClose = useGuardedClose(onClose, scope, { locked: busy });
  /** A step that would drop the open section's edits: asks first while there are any. */
  const leaveSection = (go: () => void) => void guardLeave(go, scope);

  const load = useCallback(async () => {
    try {
      setDetail(await api.getOrgTicket(projectId, orgId, ticketId));
      setError(null);
    } catch (e) {
      setError(failureNode(e, { what: "a ticket could not be loaded" }));
    }
  }, [projectId, orgId, ticketId]);
  // Another ticket: start blank. A version bump on the same ticket refetches in place, so a
  // board event under an open dialog never flashes the skeleton or drops an edit in progress.
  useEffect(() => {
    setDetail(null);
    setError(null);
    setEditing(null);
    setMoveTarget("");
  }, [ticketId]);
  useEffect(() => {
    void load();
  }, [load, ticketsVersion, runsVersion]);

  // The board and the roster the fields read against. Still best effort — a failure opens the
  // dialog anyway, on the ids — but the first reveal waits for it: the owner, the parent, the
  // children and every history line read an id until it lands and a name afterwards, and the
  // two are different lengths, so showing the detail first reflows the whole panel under the
  // reader. A later version bump refetches in place and never re-hides what is on screen.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [board, chart] = await Promise.all([
          api.listOrgTickets(projectId, orgId),
          api.getOrgChart(projectId, orgId),
        ]);
        if (cancelled) return;
        setTickets(allTickets(board));
        setEmployees(chart.employees);
      } catch {
        // The detail itself is what the dialog is for; it carries its own error strip.
      } finally {
        if (!cancelled) setContextOrg(`${projectId}/${orgId}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [projectId, orgId, ticketsVersion]);

  const run = async (work: () => Promise<void>, done?: string) => {
    setBusy(true);
    try {
      await work();
      if (done !== undefined) toast.success(done);
      await load();
      onChanged();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const startEdit = (section: Section) => {
    if (detail === null) return;
    if (section === "summary") setSummaryDraft(summaryOf(detail));
    else setTextDraft(textOf(detail, section));
    setEditing(section);
  };

  /** Writes what the open section changed; the section closes once it landed. */
  const save = () => {
    if (detail === null || !sectionDirty || !sectionValid) return;
    const body = pendingUpdate;
    void run(async () => {
      await api.updateOrgTicket(projectId, orgId, detail.ticketId, body);
      setEditing(null);
    }, S.company.tickets.saved);
  };

  const addProgress = () => {
    if (detail === null || !progressText.trim() || busy) return;
    void run(async () => {
      await api.progressOrgTicket(projectId, orgId, detail.ticketId, {
        text: progressText.trim(),
      });
      setProgressText("");
    });
  };

  /** The move the footer asked for, once its confirmation (a reason, when rejecting) is answered. */
  const commitMove = (reason: string) => {
    if (detail === null || pendingMove === null) return;
    const to = pendingMove;
    setPendingMove(null);
    void run(async () => {
      await api.moveOrgTicket(projectId, orgId, detail.ticketId, {
        status: to,
        ...(moveNeedsReason(to) ? { reason: reason.trim() } : {}),
      });
      setMoveTarget("");
    }, S.company.tickets.moved);
  };

  const children = (detail?.children ?? []).map(
    (id) => tickets.find((t) => t.ticketId === id) ?? { ticketId: id, title: id },
  );
  const blocked = detail !== null && isBlocked(detail);
  const todayKey = dayKey(Date.now());
  const created = detail === null ? null : ticketCreatedDate(detail.ticketId);
  const counts = detail === null ? null : ticketSummaryCounts(detail);
  const history = detail === null ? [] : ticketHistoryRows(detail.history);
  /** A history line's principal: the employee's name, "you" for the reader, else the user id. */
  const historyPrincipal = (principal: string) =>
    me !== null && principal === `user:${me}`
      ? S.company.channels.you
      : principalLabel(principal, names);
  /**
   * The owner picker's options. Employees first; a ticket owned by a person keeps that owner
   * on the list, so opening the form does not silently reassign it to the first employee.
   */
  const ownerOptions = [
    ...employees.map((e) => ({ value: agentPrincipal(e.agentId), label: e.name })),
    ...(detail !== null && !employees.some((e) => agentPrincipal(e.agentId) === detail.owner)
      ? [{ value: detail.owner, label: principalLabel(detail.owner, names) }]
      : []),
  ];


  /** A section's trailing controls: an edit button at rest, cancel / save while it is open. */
  const sectionActions = (section: Section) =>
    editing === section ? (
      <>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy}
          onClick={() => leaveSection(() => setEditing(null))}
        >
          {S.common.cancel}
        </Button>
        <Button size="sm" disabled={busy || !sectionDirty || !sectionValid} onClick={save}>
          {S.common.save}
        </Button>
      </>
    ) : (
      <Button
        size="sm"
        variant="ghost"
        disabled={busy || editing !== null}
        onClick={() => startEdit(section)}
      >
        {S.common.edit}
      </Button>
    );

  /** A Markdown body, or its "nothing here yet" line; a textarea while the section is open. */
  const textSection = (section: Exclude<Section, "summary">, text: string, empty: string) =>
    editing === section ? (
      <Textarea
        rows={6}
        aria-label={S.company.tickets[section]}
        value={textDraft}
        autoFocus
        onChange={(e) => setTextDraft(e.target.value)}
      />
    ) : text.trim() === "" ? (
      <QuietLine>{empty}</QuietLine>
    ) : (
      <div className="md-body text-sm leading-relaxed text-foreground">
        <PathMarkdown text={text} scope={{ projectId }} />
      </div>
    );

  /**
   * Opens a ticket session: the one way out of the dialog. The conversation opens as its full
   * page, and the chat lifecycle lists it in the company sidebar's Temporary group (the one
   * writer for that list — see main-chat-lifecycle.tsx). The current Agent follows it, as a
   * desk row's does.
   */
  const openSession = (session: { sessionId: string; agentId: string; title?: string }) => {
    if (session.agentId !== "") setCurrentAgentId(session.agentId);
    onClose();
    navigate(chatPath(session.sessionId));
  };
  /** Swaps the dialog's ticket for another, asking first while a section holds edits. */
  const openTicket = (ticketId: string) => leaveSection(() => onOpenTicket(ticketId));

  /** One field of the summary list: every row is one line tall, so labels and values line up down the column. */
  const row = (label: string, value: ReactNode) => (
    <DescriptionListItem>
      <DescriptionListTerm>{label}</DescriptionListTerm>
      <DescriptionListDetails>
        <span className="flex min-w-0 items-center gap-1.5">{value}</span>
      </DescriptionListDetails>
    </DescriptionListItem>
  );

  /** A ruled section of the body: its title, its edit controls, what it holds. */
  const section = (title: string, actions: ReactNode, body: ReactNode) => (
    <Section>
      <SectionHeader>
        <SectionTitle render={<h3 />}>{title}</SectionTitle>
        {actions !== null && <SectionAction>{actions}</SectionAction>}
      </SectionHeader>
      <SectionContent>{body}</SectionContent>
    </Section>
  );

  const overdue =
    detail?.due !== undefined &&
    isOverdue(detail.due, todayKey) &&
    detail.status !== "done" &&
    detail.status !== "rejected";

  return (
    // The header carries the back control and the priority chip beside the title, and the body
    // owns its own scroller so the footer stays on screen.
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        // The body scrolls on its own, so the dialog's own scroll hint stands down.
        className="gap-0 overflow-hidden p-0 after:hidden sm:max-w-3xl"
        aria-describedby={undefined}
      >
        <div className="flex shrink-0 items-center gap-2 border-b px-4 py-3">
          {canGoBack && (
            <Button size="sm" variant="ghost" onClick={() => leaveSection(onBack)}>
              <ArrowLeftIcon />
              {S.company.tickets.back}
            </Button>
          )}
          {/* The priority sits on the title's line, one size under it: it is read with the
              title, and a chip of its own line would push the ticket's first words down. */}
          <DialogTitle className="flex min-w-0 flex-1 items-center gap-2 text-base leading-snug font-semibold">
            <span className="min-w-0 truncate">{detail?.title ?? S.company.tickets.detail}</span>
            {detail !== null && <PriorityBadge priority={detail.priority} />}
          </DialogTitle>
          <DialogClose
            render={<Button variant="ghost" size="icon-sm" aria-label={S.common.close} />}
          >
            <XIcon />
          </DialogClose>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-4 sm:px-6">
          {error !== null && detail === null ? (
            <ErrorLine message={error} onRetry={() => void load()} />
          ) : detail === null || !contextReady ? (
            <div className="space-y-6" aria-busy="true">
              <div className="flex gap-2">
                <Skeleton className="h-5 w-14 rounded-full" />
                <Skeleton className="h-5 w-10 rounded-full" />
                <Skeleton className="h-5 w-40" />
              </div>
              <Skeleton className="h-28" />
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ) : (
            <>
              {/* Identity line: status, the blocked mark, the id with its copy, the cost. */}
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <TicketStatusBadge status={detail.status} />
                {blocked && (
                  <BlockedBadge
                    reason={detail.blocked ?? ""}
                    {...(detail.blockedBy !== undefined ? { by: detail.blockedBy } : {})}
                  />
                )}
                <span className="inline-flex items-center gap-1 font-mono">
                  {detail.ticketId}
                  <CopyButton
                    value={detail.ticketId}
                    size="icon-xs"
                    aria-label={S.company.tickets.copyId}
                    className="shrink-0"
                  />
                </span>
                <span className="ms-auto tabular-nums">
                  {S.company.tickets.cost}{" "}
                  <span className="font-medium text-foreground">
                    {formatMoney(detail.cost, currency)}
                  </span>
                  {" · "}
                  {S.company.tickets.rolledUpCost}{" "}
                  <span className="font-medium text-foreground">
                    {formatMoney(detail.rolledUpCost, currency)}
                  </span>
                </span>
              </div>
              {detail.invalid !== undefined && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertDescription>{detail.invalid}</AlertDescription>
                </Alert>
              )}
              {blocked && (
                <Alert variant="warning">
                  <TriangleAlertIcon />
                  <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-foreground">
                    <span>
                      <span className="font-medium">{S.company.tickets.blockedReason}:</span>{" "}
                      <PathText text={detail.blocked ?? ""} scope={{ projectId }} />
                    </span>
                    {detail.blockedBy !== undefined && (
                      <span className="inline-flex items-center gap-1.5">
                        <span>{S.company.tickets.blockedBy}:</span>
                        <PrincipalChip principal={detail.blockedBy} names={names} />
                      </span>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {/* Summary: the header fields as a definition list, a form while editing. */}
              {section(
                S.company.tickets.summary,
                sectionActions("summary"),
                editing === "summary" && summaryDraft !== null ? (
                  <FieldGroup className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    <div className="md:col-span-2">
                      <TicketTextField
                        label={S.company.tickets.ticketTitle}
                        required
                        value={summaryDraft.title}
                        onChange={(title) => setSummaryDraft({ ...summaryDraft, title })}
                      />
                    </div>
                    <TicketSelectField
                      label={S.company.tickets.owner}
                      value={summaryDraft.owner}
                      items={ownerOptions}
                      onChange={(owner) => setSummaryDraft({ ...summaryDraft, owner })}
                    />
                    <TicketSelectField
                      label={S.company.tickets.parent}
                      value={summaryDraft.parent}
                      items={[
                        { value: "", label: S.company.tickets.noParent },
                        ...tickets
                          .filter((t) => t.ticketId !== detail.ticketId)
                          .map((t) => ({ value: t.ticketId, label: t.title })),
                      ]}
                      onChange={(parent) => setSummaryDraft({ ...summaryDraft, parent })}
                    />
                    <PriorityField
                      value={summaryDraft.priority}
                      onChange={(priority) => setSummaryDraft({ ...summaryDraft, priority })}
                    />
                    <DueField
                      value={summaryDraft.due}
                      onChange={(due) => setSummaryDraft({ ...summaryDraft, due })}
                    />
                    <div className="md:col-span-2">
                      <TicketTextField
                        label={S.company.tickets.notify}
                        value={summaryDraft.notify}
                        description={S.company.tickets.notifyHint}
                        info={S.company.tickets.notifyInfo}
                        mono
                        onChange={(notify) => setSummaryDraft({ ...summaryDraft, notify })}
                      />
                    </div>
                  </FieldGroup>
                ) : (
                  <DescriptionList>
                    {row(
                      S.company.tickets.owner,
                      <PrincipalChip principal={detail.owner} names={names} />,
                    )}
                    {row(
                      S.company.tickets.parent,
                      detail.parent !== undefined ? (
                        <TitleButton
                          hint={titledHint(titles.get(detail.parent), detail.parent)}
                          className="truncate"
                          onClick={() => openTicket(detail.parent!)}
                        >
                          {titles.get(detail.parent) ?? detail.parent}
                        </TitleButton>
                      ) : (
                        <span className="text-muted-foreground">{S.company.tickets.noParent}</span>
                      ),
                    )}
                    {row(
                      S.company.tickets.notify,
                      detail.notify.length === 0 ? (
                        <span className="text-muted-foreground">{S.common.none}</span>
                      ) : (
                        <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                          {detail.notify.map((p) => (
                            <PrincipalChip key={p} principal={p} names={names} />
                          ))}
                        </span>
                      ),
                    )}
                    {row(
                      S.company.tickets.due,
                      detail.due !== undefined ? (
                        <span
                          className={cn("font-mono tabular-nums", overdue && "text-destructive")}
                        >
                          {detail.due}
                          {overdue && ` · ${S.company.tickets.overdue}`}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">{S.company.tickets.noDue}</span>
                      ),
                    )}
                    {created !== null &&
                      row(
                        S.common.created,
                        <span className="font-mono tabular-nums">{created}</span>,
                      )}
                  </DescriptionList>
                ),
              )}

              {section(
                S.company.tickets.goal,
                sectionActions("goal"),
                textSection("goal", detail.goal, S.company.tickets.noGoal),
              )}

              {section(
                S.company.tickets.acceptance,
                sectionActions("acceptance"),
                textSection("acceptance", detail.acceptanceCriteria, S.company.tickets.noAcceptance),
              )}

              {/* Progress: the sentences as written, oldest first, plus the one-line append.
                  Who wrote one and when is a history entry, not a chip on the sentence; the
                  bullets are md-compact so a one-line note reads as a line, not a paragraph. */}
              {section(
                S.company.tickets.progress,
                null,
                <>
                  {detail.progress.length === 0 ? (
                    <QuietLine>{S.company.tickets.progressEmpty}</QuietLine>
                  ) : (
                    <ul className="md-body md-compact list-disc ps-5 text-sm text-foreground marker:text-muted-foreground">
                      {detail.progress.map((p, i) => (
                        <li key={`${i}-${p}`}>
                          <PathMarkdown text={p} scope={{ projectId }} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="mt-3 flex items-center gap-2">
                    <Input
                      className="min-w-0 flex-1"
                      aria-label={S.company.tickets.addProgress}
                      placeholder={S.company.tickets.progressPlaceholder}
                      value={progressText}
                      onChange={(e) => setProgressText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.nativeEvent.isComposing) addProgress();
                      }}
                    />
                    <Button
                      variant="outline"
                      disabled={busy || !progressText.trim()}
                      onClick={addProgress}
                    >
                      {S.company.tickets.addProgress}
                    </Button>
                  </div>
                </>,
              )}

              {section(
                S.company.tickets.result,
                sectionActions("result"),
                textSection("result", detail.result, S.company.tickets.noResult),
              )}

              {/* The child tickets, folded: a plain list, each opened by clicking its title. */}
              <Fold
                title={S.company.tickets.children}
                summary={
                  counts === null || counts.childrenEmpty
                    ? S.common.none
                    : `${counts.children} · ${S.company.tickets.rolledUpCost} ${formatMoney(detail.rolledUpCost, currency)}`
                }
              >
                {children.length === 0 ? (
                  <QuietLine>{S.company.tickets.childrenEmpty}</QuietLine>
                ) : (
                  <ul className="space-y-1">
                    {children.map((c) => (
                      <li key={c.ticketId} className="flex items-center gap-2 px-2 py-1.5 text-sm">
                        <span className="flex min-w-0 flex-1">
                          <TitleButton
                            hint={titledHint(c.title, c.ticketId)}
                            className="truncate"
                            onClick={() => openTicket(c.ticketId)}
                          >
                            {c.title}
                          </TitleButton>
                        </span>
                        {"status" in c && <TicketStatusBadge status={c.status} />}
                        {"owner" in c && (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            <PrincipalChip principal={c.owner} names={names} />
                          </span>
                        )}
                        {"cost" in c && (
                          <Hint label={S.company.tickets.cost}>
                            <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                              {formatMoney(c.cost, currency)}
                            </span>
                          </Hint>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Fold>

              {/* The sessions this ticket was worked in, folded, each opened by clicking its
                  title. They are opened from here and nowhere else: starting one and attaching
                  one belong to the owner's desk and to the CLI, not to a reader of the board. */}
              <Fold
                title={S.company.tickets.sessions}
                summary={
                  counts === null || counts.sessionsEmpty
                    ? S.common.none
                    : S.company.tickets.sessionsCount(counts.sessions)
                }
              >
                {detail.sessionItems.length === 0 ? (
                  <QuietLine>{S.common.none}</QuietLine>
                ) : (
                  <ul className="space-y-1">
                    {detail.sessionItems.map((s) => (
                      <li key={s.sessionId} className="flex items-center gap-2 px-2 py-1.5 text-sm">
                        <PrincipalChip principal={agentPrincipal(s.agentId)} names={names} />
                        <span className="flex min-w-0 flex-1">
                          {s.agentId === "" ? (
                            // The ticket still names a session whose row is gone (its Agent
                            // was deleted, say): the server answers it with no Agent, and
                            // there is nothing to open, so it is plain text and never
                            // becomes a Temporary entry.
                            <Hint label={titledHint(s.title, s.sessionId)}>
                              <span className="truncate text-muted-foreground">
                                {s.title ?? s.sessionId}
                              </span>
                            </Hint>
                          ) : (
                            <TitleButton
                              hint={titledHint(s.title, s.sessionId)}
                              className="truncate text-muted-foreground hover:text-foreground"
                              onClick={() => leaveSection(() => openSession(s))}
                            >
                              {s.title ?? s.sessionId}
                            </TitleButton>
                          )}
                        </span>
                        {s.lastActiveAt !== undefined && (
                          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                            {formatDateTime(s.lastActiveAt)}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </Fold>

              {/* Every write the ticket file recorded, newest first. */}
              <Fold
                title={S.company.tickets.history}
                summary={history.length === 0 ? S.common.none : `${history.length}`}
              >
                {history.length === 0 ? (
                  <QuietLine>{S.company.tickets.historyEmpty}</QuietLine>
                ) : (
                  <ol className="space-y-1.5 text-xs">
                    {history.map((h) => {
                      const parts: ReactNode[] = [
                        // A ticket converted from the format that predates the history has no
                        // time on its first entry; the line then starts with who did it.
                        ...(h.at === ""
                          ? []
                          : [
                              <Hint key="at" label={h.at}>
                                <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                                  {formatDateTime(h.at)}
                                </span>
                              </Hint>,
                            ]),
                        <span key="by" className="text-foreground">
                          {historyPrincipal(h.by)}
                        </span>,
                        <span key="action" className="text-muted-foreground">
                          {S.company.tickets.historyActions[h.action] ?? h.action}
                        </span>,
                      ];
                      return (
                        <li
                          key={h.key}
                          className="flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-muted-foreground"
                        >
                          {parts.map((part, i) => (
                            <Fragment key={i}>
                              {i > 0 && (
                                <span aria-hidden className="text-muted-foreground/60">
                                  ·
                                </span>
                              )}
                              {part}
                            </Fragment>
                          ))}
                        </li>
                      );
                    })}
                  </ol>
                )}
              </Fold>
            </>
          )}
        </div>

        {/* Footer: block / unblock on the left, the move on the right. */}
        {detail !== null && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-t bg-muted/50 px-4 py-3">
            {blocked ? (
              <Button variant="outline" disabled={busy} onClick={() => setConfirmUnblock(true)}>
                {S.company.tickets.unblock}
              </Button>
            ) : (
              <Button variant="outline" disabled={busy} onClick={() => setBlockOpen(true)}>
                {S.company.tickets.block}
              </Button>
            )}
            <div className="ms-auto flex items-center gap-2">
              <Select
                items={TICKET_COLUMNS.filter((s) => s !== detail.status).map((s) => ({
                  value: s,
                  label: S.company.tickets.columns[s] ?? s,
                }))}
                value={moveTarget === "" ? null : moveTarget}
                onValueChange={(v) => setMoveTarget(typeof v === "string" ? v : "")}
              >
                <SelectTrigger className="w-36" aria-label={S.company.tickets.moveTitle}>
                  <SelectValue placeholder={S.company.tickets.moveTo} />
                </SelectTrigger>
                <SelectContent>
                  {TICKET_COLUMNS.filter((s) => s !== detail.status).map((s) => (
                    <SelectItem key={s} value={s}>
                      {S.company.tickets.columns[s] ?? s}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                disabled={busy || moveTarget === ""}
                onClick={() => {
                  const to = TICKET_COLUMNS.find((s) => s === moveTarget);
                  if (to !== undefined) setPendingMove(to);
                }}
              >
                {S.company.tickets.move}
              </Button>
            </div>
          </div>
        )}

        <MoveTicketConfirm
          move={
            detail === null || pendingMove === null ? null : { title: detail.title, to: pendingMove }
          }
          busy={busy}
          onClose={() => (busy ? undefined : setPendingMove(null))}
          onConfirm={commitMove}
        />
        <AlertDialog
          open={confirmUnblock}
          onOpenChange={(open) => {
            if (!open && !busy) setConfirmUnblock(false);
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{S.company.tickets.unblock}</AlertDialogTitle>
              <AlertDialogDescription>
                {S.company.tickets.unblockConfirm(detail?.title ?? "")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
              <AlertDialogAction
                disabled={busy}
                onClick={() => {
                  if (detail === null) return;
                  setConfirmUnblock(false);
                  void run(async () => {
                    await api.unblockOrgTicket(projectId, orgId, detail.ticketId);
                  });
                }}
              >
                {S.common.confirm}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
        {blockOpen && detail !== null && (
          <BlockTicketDialog
            busy={busy}
            onClose={() => setBlockOpen(false)}
            onBlock={(body) => {
              setBlockOpen(false);
              void run(async () => {
                await api.blockOrgTicket(projectId, orgId, detail.ticketId, body);
              });
            }}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * A ticket form's text box: its label (with the "?" beside it when there is more to say), the
 * box, the line under it, and the error that replaces that line as it is typed. Exported for the
 * board's create form, which asks the same questions.
 */
export function TicketTextField({
  label,
  value,
  onChange,
  required = false,
  info,
  description,
  error,
  mono = false,
  rows,
  autoFocus = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  info?: ReactNode;
  description?: ReactNode;
  error?: string;
  mono?: boolean;
  /** A multi-line box of this many rows. */
  rows?: number;
  autoFocus?: boolean;
}) {
  const id = useId();
  const noteId = `${id}-note`;
  const invalid = error !== undefined;
  const control = {
    id,
    value,
    autoFocus,
    required,
    "aria-invalid": invalid || undefined,
    ...(invalid || description !== undefined ? { "aria-describedby": noteId } : {}),
    className: cn(mono && "font-mono"),
  };
  return (
    <Field data-invalid={invalid || undefined}>
      {info !== undefined ? (
        <InfoFieldLabel label={label} info={info} required={required} htmlFor={id} />
      ) : (
        <FieldLabel htmlFor={id}>
          {label}
          {required && (
            <span aria-hidden className="text-destructive">
              *
            </span>
          )}
        </FieldLabel>
      )}
      {rows !== undefined ? (
        <Textarea {...control} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input {...control} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      )}
      {invalid ? (
        <FieldError id={noteId}>{error}</FieldError>
      ) : (
        description !== undefined && (
          <FieldDescription id={noteId}>{description}</FieldDescription>
        )
      )}
    </Field>
  );
}

/** A ticket form's pick-one list (owner, parent). "" is a real choice here: yourself, no parent. */
export function TicketSelectField({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: ReadonlyArray<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  const id = useId();
  // The kit's Select holds null for "nothing chosen"; "" is mapped to it and back.
  const options = items.map((i) => ({ value: i.value === "" ? null : i.value, label: i.label }));
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={options}
        value={value === "" ? null : value}
        onValueChange={(v) => onChange(typeof v === "string" ? v : "")}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value ?? ""} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  );
}

/** The priority, P0 to P2, as one three-way control. */
export function PriorityField({
  value,
  onChange,
}: {
  value: OrgTicketPriority;
  onChange: (value: OrgTicketPriority) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel id={id}>
        {S.company.tickets.priority}
      </FieldLabel>
      <Segmented
        aria-labelledby={id}
        className="w-full"
        value={value}
        onValueChange={(next) => {
          const p = PRIORITIES.find((x) => x === next);
          if (p !== undefined) onChange(p);
        }}
      >
        {PRIORITIES.map((p) => (
          <SegmentedItem key={p} value={p}>
            {p}
          </SegmentedItem>
        ))}
      </Segmented>
    </Field>
  );
}

/** The due date, `YYYY-MM-DD` or "" for none, on the kit's date picker. */
export function DueField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id}>{S.company.tickets.due}</FieldLabel>
      <DatePicker id={id} className="w-full" value={value} onValueChange={onChange} />
    </Field>
  );
}

/**
 * Marking the ticket blocked: why (required) and on whom it waits. The two fields are typed, so
 * closing the dialog with them filled asks first; the block itself is the dialog's verb.
 */
function BlockTicketDialog({
  busy,
  onClose,
  onBlock,
}: {
  busy: boolean;
  onClose: () => void;
  onBlock: (body: { reason: string; by?: string }) => void;
}) {
  const form = useFormDraft({ reason: "", by: "" });
  const { reason, by } = form.draft;
  const requestClose = useGuardedClose(onClose, form.scope, { locked: busy });
  const valid = reason.trim() !== "";
  const submit = () => {
    if (busy || !valid) return;
    onBlock({ reason: reason.trim(), ...(by.trim() ? { by: by.trim() } : {}) });
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) requestClose();
      }}
    >
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{S.company.tickets.blockTitle}</DialogTitle>
        </DialogHeader>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <FieldGroup className="gap-4">
            <TicketTextField
              label={S.company.tickets.blockedReason}
              required
              value={reason}
              info={S.company.tickets.blockReasonHint}
              autoFocus
              onChange={(v) => form.patch({ reason: v })}
            />
            <TicketTextField
              label={S.company.tickets.blockedBy}
              value={by}
              info={S.company.tickets.blockByHint}
              mono
              onChange={(v) => form.patch({ by: v })}
            />
          </FieldGroup>
          <DialogFooter className="mt-6">
            <Button type="button" variant="outline" onClick={requestClose} disabled={busy}>
              {S.common.cancel}
            </Button>
            <Button type="submit" disabled={busy || !valid}>
              {busy && <Spinner />}
              {S.company.tickets.block}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/**
 * The confirmation every move goes through, wherever the move was asked for — a card dragged
 * on the board and the dialog's footer — so a card dropped in a column and a ticket moved
 * from its detail ask the same question. Moving into rejected also asks for the one-line
 * reason that is recorded under the ticket's result; the box empties whenever a new move is
 * proposed, so yesterday's wording cannot ride along.
 */
export function MoveTicketConfirm({
  move,
  busy,
  onClose,
  onConfirm,
}: {
  /** The move waiting for an answer, or null when none is. */
  move: { title: string; to: OrgTicketStatus } | null;
  busy: boolean;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  // Emptied on the move itself, never on the object carrying it: the callers build that inline,
  // so a dependency on its identity would clear the box on every keystroke's render.
  const movedTitle = move?.title ?? null;
  const movedTo = move?.to ?? null;
  useEffect(() => {
    setReason("");
  }, [movedTitle, movedTo]);
  const needsReason = move !== null && moveNeedsReason(move.to);
  return (
    <AlertDialog
      open={move !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{S.company.tickets.moveTitle}</AlertDialogTitle>
          <AlertDialogDescription>
            {move !== null
              ? S.company.tickets.moveConfirm(
                  move.title,
                  S.company.tickets.columns[move.to] ?? move.to,
                )
              : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {needsReason && (
          <TicketTextField
            label={S.company.tickets.rejectReason}
            required
            value={reason}
            info={S.company.tickets.rejectReasonHint}
            autoFocus
            onChange={setReason}
          />
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{S.common.cancel}</AlertDialogCancel>
          <AlertDialogAction
            variant={move?.to === "rejected" ? "destructive" : "default"}
            disabled={busy || (needsReason && reason.trim() === "")}
            onClick={() => onConfirm(reason)}
          >
            {busy && <Spinner />}
            {S.common.confirm}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * A section of the dialog that is folded on every visit: a ruled header with the collapse
 * chevron in front of it, and what it holds after it — a count, a count and a cost — so a
 * reader decides from the closed row whether to open it. Nothing is persisted: what hangs off a
 * ticket is looked up, not tracked.
 */
function Fold({
  title,
  summary,
  children,
}: {
  title: string;
  /** What the closed row reports: the counts, or "none" when there is nothing inside. */
  summary: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} render={<section className="min-w-0" />}>
      <CollapsibleTrigger className="group/fold flex w-full items-center gap-1.5 border-b pb-2 text-start text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
        <ChevronRightIcon
          aria-hidden
          className={cn("size-3.5 shrink-0 motion-chevron", open && "rotate-90")}
        />
        <span className="min-w-0 truncate text-sm font-semibold text-foreground">{title}</span>
        <span className="min-w-0 truncate">{summary}</span>
      </CollapsibleTrigger>
      <CollapsibleContent className="mt-3 space-y-4">{children}</CollapsibleContent>
    </Collapsible>
  );
}
