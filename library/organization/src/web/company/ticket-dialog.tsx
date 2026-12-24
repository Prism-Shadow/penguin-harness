/**
 * A ticket's detail, as the sheet every company surface opens beside itself — the board, the
 * finance ledger, the overview's inbox and a channel's ticket reference all put the same panel
 * on screen with the page still in view, instead of carrying the reader to another page
 * (Surfaces: a sheet edits one row with the list beside it). The shell state says which
 * ticket is open (company-state.tsx) and `TicketDialogHost`, mounted once by the organization
 * layout, is what renders it.
 *
 * The header names the ticket, its status, priority and blocked badges, and its facts line (the
 * id with a copy button, this ticket's cost and the total); it carries the back control while a
 * parent or a child has been followed from inside the sheet. The body holds, in reading order,
 * the blocked callout saying why and on whom it waits, the header fields (the one owner,
 * parent, notify, due, created), the goal, the acceptance criteria, the progress prose with its
 * one-line append, the result, and under them three folds closed on every visit: the child
 * tickets with the total cost, the ticket's own sessions, and the operation history as a
 * timeline, newest first. Each editable section edits in place with its own save / cancel; so
 * does marking the ticket blocked (a reason and on whom it waits), opened from the footer,
 * which also holds unblock and the move. A section's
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
import {
  DialogPresence,
  type DialogPresenceProps,
} from "@prismshadow/penguin-library-workspace/web/dialog-presence";
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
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
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Combobox,
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxItem,
  ComboboxList,
  ComboboxValue,
  CopyButton,
  DatePicker,
  DescriptionList,
  DescriptionListDetails,
  DescriptionListItem,
  DescriptionListTerm,
  EscapeStep,
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  Input,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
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
  Sheet,
  SheetContent,
  SheetBody,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  Skeleton,
  Spinner,
  Textarea,
  Timeline,
  TimelineContent,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineTime,
  TimelineTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  cn,
  toast,
  useComboboxAnchor,
} from "@prismshadow/penguin-kit";
import {
  ArrowLeftIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  PencilIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { guardLeave, useGuardedClose, useUnsavedChanges } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  formatDateTime,
  useAuth,
  useProject,
  useTheme,
  toastApiError,
  focusFirstInvalid,
  inOpenDialog,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";

import { formatOrgMoney } from "./budget-input";
import { useCompany } from "./company-state";

import { PathMarkdown, PathText } from "./path-capsule";
import { EmployeeAvatar } from "./employee-avatar";
import {
  BlockedBadge,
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

/**
 * The sheet's section heads, all one shape whether or not a head has an action or folds: the
 * title sits in a row as tall as the head's `sm` button, so it is centred on that button and a
 * head without one is no shorter; the action keeps the title's row on a phone too (the sheet is
 * the full width there, and the titles are one or two words).
 */
const SECTION_HEAD = "max-sm:has-data-[slot=section-action]:grid-cols-[minmax(0,1fr)_auto]";
const SECTION_TITLE = "min-h-7";
const SECTION_ACTION =
  "row-span-1 flex-nowrap max-sm:col-start-2 max-sm:row-start-1 max-sm:mt-0 max-sm:justify-self-end";

/** The sections that edit in place; one at a time, so a save always names what it rewrites. */
type Section = "summary" | "goal" | "acceptance" | "result";
/** What may be open for editing: one section, or the block form. */
type Editing = Section | "block";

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
  // The sheet stays mounted through its exit, on the ticket it showed (DialogPresence).
  return (
    <DialogPresence when={company.ticketDialog}>
      {(target, presence) => (
        <TicketDialog
          {...presence}
          projectId={target.projectId}
          orgId={target.orgId}
          ticketId={target.ticketId}
          canGoBack={company.ticketBackDepth > 0}
          onBack={company.backTicket}
          onClose={company.closeTicket}
          onOpenTicket={(ticketId) => company.openTicket(target.projectId, target.orgId, ticketId)}
          onChanged={company.ticketsChanged}
        />
      )}
    </DialogPresence>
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
  open,
  onOpenChangeComplete,
}: Required<DialogPresenceProps> & {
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
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  /** The organization's board and roster: the parent picker, the child titles, the owner options. */
  const [tickets, setTickets] = useState<readonly OrgTicketItem[]>([]);
  const [employees, setEmployees] = useState<readonly OrgEmployeeItem[]>([]);
  /**
   * The organization whose board and roster are on hand, set once that fetch settles — resolved
   * or failed. Settled rather than succeeded: when it fails the ids are all this dialog has, and
   * waiting for names that are never coming would hold the skeleton open forever.
   */
  const [contextOrg, setContextOrg] = useState<string | null>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [summaryDraft, setSummaryDraft] = useState<SummaryDraft | null>(null);
  const [textDraft, setTextDraft] = useState("");
  const [confirmUnblock, setConfirmUnblock] = useState(false);
  /** The block form's fields while it is open: why, and on whom the ticket waits. */
  const [blockDraft, setBlockDraft] = useState({ reason: "", by: "" });
  const [progressText, setProgressText] = useState("");
  const [moveTarget, setMoveTarget] = useState("");
  const [pendingMove, setPendingMove] = useState<OrgTicketStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const memberIds = useProjectMemberIds(projectId);
  const names = new Map(employees.map((e) => [e.agentId, e.name]));
  const titles = new Map(tickets.map((t) => [t.ticketId, t.title]));
  /** Whether the board and roster on hand are this organization's, so the fields can read names. */
  const contextReady = contextOrg === `${projectId}/${orgId}`;
  const { tickets: ticketsVersion, runs: runsVersion } = company.versions;
  /** What stands in the open section, so that a save can tell whether more was typed since. */
  const typed = useRef<SummaryDraft | string | null>(null);
  typed.current = editing === "summary" ? summaryDraft : textDraft;
  /** The open section's update: what Save would send; empty while nothing changed. */
  const pendingUpdate =
    detail === null || editing === null || editing === "block"
      ? {}
      : sectionUpdate(detail, editing, summaryDraft, textDraft);
  /**
   * The open section holds an edit; an emptied title is one too, though it holds Save. The
   * block form holds one once anything is typed in it.
   */
  const sectionDirty =
    detail !== null &&
    editing !== null &&
    (editing === "block"
      ? blockDraft.reason.trim() !== "" || blockDraft.by.trim() !== ""
      : Object.keys(pendingUpdate).length > 0 ||
        (editing === "summary" && summaryDraft !== null && summaryDraft.title.trim() === ""));
  const sectionValid = !(editing === "summary" && summaryDraft?.title.trim() === "");
  // The open section's Save (or Block) checks it when pressed (the kit's Forms pattern); a new
  // section starts unchecked.
  const [sectionTried, setSectionTried] = useState(false);
  useEffect(() => setSectionTried(false), [editing]);
  const titleError =
    sectionTried && editing === "summary" && summaryDraft?.title.trim() === ""
      ? S.company.tickets.titleMissing
      : undefined;
  const blockReasonError =
    sectionTried && editing === "block" && blockDraft.reason.trim() === ""
      ? S.company.tickets.blockReasonMissing
      : undefined;
  // The sheet's own scope: its close, a section's Cancel and a swap of the ticket ask about the
  // open section, and nothing on the page beneath.
  const scope = `ticket-dialog:${projectId}/${orgId}`;
  useUnsavedChanges(sectionDirty, { scope, discard: () => setEditing(null) });
  const requestClose = useGuardedClose(onClose, scope, { locked: busy });
  /** A step that would drop the open section's edits: asks first while there are any. */
  const leaveSection = (go: () => void) => void guardLeave(go, scope);

  const load = useCallback(async () => {
    try {
      setDetail(await api.getOrgTicket(projectId, orgId, ticketId));
      setFailed(null);
    } catch (e) {
      setFailed({ cause: e });
    }
  }, [projectId, orgId, ticketId]);
  // Another ticket: start blank. A version bump on the same ticket refetches in place, so a
  // board event under an open dialog never flashes the skeleton or drops an edit in progress.
  useEffect(() => {
    setDetail(null);
    setFailed(null);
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

  /**
   * Writes what the open section changed; the section closes once it landed, unless more was typed
   * meanwhile: that stays in it, unsaved.
   */
  const save = () => {
    if (detail === null || !sectionDirty) return;
    if (!sectionValid) {
      setSectionTried(true);
      focusFirstInvalid();
      return;
    }
    const body = pendingUpdate;
    const sent = typed.current;
    void run(async () => {
      await api.updateOrgTicket(projectId, orgId, detail.ticketId, body);
      if (typed.current === sent) setEditing(null);
    }, S.company.tickets.saved);
  };

  /** Opens the block form, empty, in place of the footer's Mark blocked. */
  const startBlock = () => {
    setBlockDraft({ reason: "", by: "" });
    setEditing("block");
  };

  /** Marks the ticket blocked with what the form says; the form closes once it landed. */
  const submitBlock = () => {
    if (detail === null || busy) return;
    if (blockDraft.reason.trim() === "") {
      setSectionTried(true);
      focusFirstInvalid();
      return;
    }
    const by = blockDraft.by.trim();
    void run(async () => {
      await api.blockOrgTicket(projectId, orgId, detail.ticketId, {
        reason: blockDraft.reason.trim(),
        ...(by !== "" ? { by } : {}),
      });
      setEditing(null);
    });
  };

  const addProgress = () => {
    if (detail === null || !progressText.trim() || busy) return;
    void run(async () => {
      await api.progressOrgTicket(projectId, orgId, detail.ticketId, {
        text: progressText.trim(),
      });
      // Emptied only of what was sent: more may have been typed while it was on its way.
      setProgressText((text) => (text === progressText ? "" : text));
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
        <Button size="sm" disabled={busy || !sectionDirty} onClick={save}>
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
        <PencilIcon />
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
      <PathMarkdown text={text} scope={{ projectId }} />
    );

  /**
   * Opens a ticket session: the one way out of the sheet. The conversation opens as its full
   * page, and the chat lifecycle lists it in the company sidebar's Temporary group (the one
   * writer for that list — see main-chat-lifecycle.tsx). The current Agent follows it, as a
   * desk row's does.
   */
  const openSession = (session: { sessionId: string; agentId: string; title?: string }) => {
    if (session.agentId !== "") setCurrentAgentId(session.agentId);
    onClose();
    navigate(chatPath(session.sessionId));
  };
  /** Swaps the sheet's ticket for another, asking first while a section holds edits. */
  const openTicket = (ticketId: string) => leaveSection(() => onOpenTicket(ticketId));

  /** One field of the summary list. */
  const row = (label: string, value: ReactNode) => (
    <DescriptionListItem>
      <DescriptionListTerm>{label}</DescriptionListTerm>
      <DescriptionListDetails>{value}</DescriptionListDetails>
    </DescriptionListItem>
  );

  /** A section of the body: its title, its edit controls, what it holds. */
  const section = (title: string, actions: ReactNode, body: ReactNode) => (
    <Section>
      <SectionHeader className={SECTION_HEAD}>
        <SectionTitle render={<h3 />} className={SECTION_TITLE}>
          {title}
        </SectionTitle>
        {actions !== null && <SectionAction className={SECTION_ACTION}>{actions}</SectionAction>}
      </SectionHeader>
      <SectionContent>{body}</SectionContent>
    </Section>
  );

  const overdue =
    detail?.due !== undefined &&
    isOverdue(detail.due, todayKey) &&
    detail.status !== "done" &&
    detail.status !== "rejected";
  const moveItems = TICKET_COLUMNS.filter((s) => s !== detail?.status).map((s) => ({
    value: s,
    label: S.company.tickets.columns[s] ?? s,
  }));

  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) requestClose();
      }}
      onOpenChangeComplete={onOpenChangeComplete}
    >
      {/* The body scrolls on its own between the pinned header and footer, so the sheet's own
          scroll hint stands down. */}
      <SheetContent className="gap-0 overflow-hidden after:hidden data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <SheetHeader className="gap-1.5">
          {canGoBack && (
            <Button
              size="sm"
              variant="ghost"
              className="-ms-2 self-start"
              onClick={() => leaveSection(onBack)}
            >
              <ArrowLeftIcon />
              {S.company.tickets.back}
            </Button>
          )}
          <SheetTitle>{detail?.title ?? S.company.tickets.detail}</SheetTitle>
          {detail !== null && (
            <>
              <div className="flex flex-wrap items-center gap-1.5">
                <TicketStatusBadge status={detail.status} />
                <PriorityBadge priority={detail.priority} />
                {blocked && (
                  <BlockedBadge
                    reason={detail.blocked ?? ""}
                    {...(detail.blockedBy !== undefined ? { by: detail.blockedBy } : {})}
                  />
                )}
              </div>
              <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground">
                {detail.ticketId}
                <CopyButton
                  value={detail.ticketId}
                  size="icon-xs"
                  aria-label={S.company.tickets.copyId}
                />
              </span>
              <MetaLine className="text-xs text-muted-foreground">
                <MetaLineItem className="tabular-nums">
                  {`${S.company.tickets.cost} ${formatOrgMoney(detail.cost, currency)}`}
                </MetaLineItem>
                <MetaLineItem className="tabular-nums">
                  {`${S.company.tickets.rolledUpCost} ${formatOrgMoney(detail.rolledUpCost, currency)}`}
                </MetaLineItem>
              </MetaLine>
            </>
          )}
        </SheetHeader>

        {editing !== null && (
          <EscapeStep
            onEscape={() => {
              if (!busy) leaveSection(() => setEditing(null));
            }}
          />
        )}
        <SheetBody className="flex flex-col gap-6 pt-2 pb-4">
          {failed !== null && detail === null ? (
            <ReadFailed
              title={S.readFailed.orgTicket}
              cause={failed.cause}
              context={{ what: "a ticket could not be loaded" }}
              onRetry={load}
            />
          ) : detail === null || !contextReady ? (
            <div className="flex flex-col gap-6" aria-busy="true">
              <Skeleton className="h-5 w-40" />
              <Skeleton className="h-28" />
              <Skeleton className="h-20" />
              <Skeleton className="h-20" />
            </div>
          ) : (
            <>
              {detail.invalid !== undefined && (
                <Alert variant="destructive">
                  <CircleAlertIcon />
                  <AlertDescription>{detail.invalid}</AlertDescription>
                </Alert>
              )}
              {blocked && (
                <Alert variant="warning">
                  <TriangleAlertIcon />
                  <AlertDescription>
                    <DescriptionList size="sm">
                      {row(
                        S.company.tickets.blockedReason,
                        <PathText text={detail.blocked ?? ""} scope={{ projectId }} />,
                      )}
                      {detail.blockedBy !== undefined &&
                        row(
                          S.company.tickets.blockedBy,
                          <PrincipalChip principal={detail.blockedBy} names={names} />,
                        )}
                    </DescriptionList>
                  </AlertDescription>
                </Alert>
              )}

              {/* Marking it blocked: one more section editing in place, opened from the
                  footer, with its own cancel and verb. */}
              {editing === "block" &&
                section(
                  S.company.tickets.blockTitle,
                  <>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busy}
                      onClick={() => leaveSection(() => setEditing(null))}
                    >
                      {S.common.cancel}
                    </Button>
                    <Button size="sm" disabled={busy} onClick={submitBlock}>
                      {S.company.tickets.block}
                    </Button>
                  </>,
                  <FieldGroup className="gap-4">
                    <TicketTextField
                      label={S.company.tickets.blockedReason}
                      required
                      {...(blockReasonError !== undefined ? { error: blockReasonError } : {})}
                      value={blockDraft.reason}
                      info={S.company.tickets.blockReasonHint}
                      autoFocus
                      onChange={(reason) => setBlockDraft({ ...blockDraft, reason })}
                    />
                    <TicketTextField
                      label={S.company.tickets.blockedBy}
                      value={blockDraft.by}
                      info={S.company.tickets.blockByHint}
                      mono
                      onChange={(by) => setBlockDraft({ ...blockDraft, by })}
                    />
                  </FieldGroup>,
                )}

              {/* Summary: the header fields as a description list, a form while editing. */}
              {section(
                S.company.tickets.summary,
                sectionActions("summary"),
                editing === "summary" && summaryDraft !== null ? (
                  <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <TicketTextField
                        label={S.company.tickets.ticketTitle}
                        required
                        {...(titleError !== undefined ? { error: titleError } : {})}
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
                    <div className="sm:col-span-2">
                      <NotifyField
                        value={summaryDraft.notify}
                        employees={employees}
                        members={memberIds}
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
                        <span className="text-muted-foreground">{S.company.tickets.noneValue}</span>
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
                        <span className="inline-flex flex-wrap items-center gap-1.5">
                          <span className="font-mono tabular-nums">{detail.due}</span>
                          {overdue && (
                            <Badge variant="destructive">{S.company.tickets.overdue}</Badge>
                          )}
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
                textSection(
                  "acceptance",
                  detail.acceptanceCriteria,
                  S.company.tickets.noAcceptance,
                ),
              )}

              {/* Progress: the sentences as written, oldest first, plus the one-line append.
                  Who wrote one and when is a history entry, not a chip on the sentence. */}
              {section(
                S.company.tickets.progress,
                null,
                <div className="flex flex-col gap-3">
                  {detail.progress.length === 0 ? (
                    <QuietLine>{S.company.tickets.progressEmpty}</QuietLine>
                  ) : (
                    // The Markdown body's own list metrics (indent, marker, item inset): one list style.
                    <ul className="ms-6 flex list-disc flex-col gap-1 marker:text-muted-foreground *:ps-1">
                      {detail.progress.map((p, i) => (
                        <li key={`${i}-${p}`}>
                          <PathMarkdown text={p} scope={{ projectId }} />
                        </li>
                      ))}
                    </ul>
                  )}
                  <form
                    className="flex items-center gap-2"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addProgress();
                    }}
                  >
                    <Input
                      className="min-w-0 flex-1"
                      aria-label={S.company.tickets.addProgress}
                      placeholder={S.company.tickets.progressPlaceholder}
                      value={progressText}
                      onChange={(e) => setProgressText(e.target.value)}
                    />
                    <Button type="submit" variant="outline" disabled={busy || !progressText.trim()}>
                      {S.company.tickets.addProgress}
                    </Button>
                  </form>
                </div>,
              )}

              {section(
                S.company.tickets.result,
                sectionActions("result"),
                textSection("result", detail.result, S.company.tickets.noResult),
              )}

              {/* What hangs off the ticket, folded on every visit: each fold's label says how
                  much is inside, so a reader decides from the closed row whether to open it. */}
              <>
                <TicketFold
                  title={S.company.tickets.children}
                  summary={
                    counts === null || counts.childrenEmpty
                      ? S.company.tickets.noneValue
                      : `${counts.children}, ${S.company.tickets.rolledUpCost} ${formatOrgMoney(detail.rolledUpCost, currency)}`
                  }
                >
                  {children.length === 0 ? (
                    <QuietLine>{S.company.tickets.childrenEmpty}</QuietLine>
                  ) : (
                    <ItemGroup>
                      {children.map((c) => (
                        <Item key={c.ticketId} size="sm" variant="outline">
                          <ItemContent>
                            <ItemTitle>
                              <TitleButton
                                hint={titledHint(c.title, c.ticketId)}
                                className="truncate"
                                onClick={() => openTicket(c.ticketId)}
                              >
                                {c.title}
                              </TitleButton>
                            </ItemTitle>
                            {"owner" in c && (
                              <ItemDescription>
                                <PrincipalChip principal={c.owner} names={names} />
                              </ItemDescription>
                            )}
                          </ItemContent>
                          <ItemActions>
                            {"status" in c && <TicketStatusBadge status={c.status} />}
                            {"cost" in c && (
                              <Tooltip>
                                <TooltipTrigger
                                  render={
                                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                                      {formatOrgMoney(c.cost, currency)}
                                    </span>
                                  }
                                />
                                <TooltipContent>{S.company.tickets.cost}</TooltipContent>
                              </Tooltip>
                            )}
                          </ItemActions>
                        </Item>
                      ))}
                    </ItemGroup>
                  )}
                </TicketFold>

                {/* The sessions this ticket was worked in, each opened by clicking its title.
                    They are opened from here and nowhere else: starting one and attaching one
                    belong to the owner's desk and to the CLI, not to a reader of the board. */}
                <TicketFold
                  title={S.company.tickets.sessions}
                  summary={
                    counts === null || counts.sessionsEmpty
                      ? S.company.tickets.noneValue
                      : S.company.tickets.sessionsCount(counts.sessions)
                  }
                >
                  {detail.sessionItems.length === 0 ? (
                    <QuietLine>{S.company.tickets.noneValue}</QuietLine>
                  ) : (
                    <ItemGroup>
                      {detail.sessionItems.map((s) => (
                        <Item key={s.sessionId} size="sm" variant="outline">
                          <ItemMedia>
                            <EmployeeAvatar id={s.agentId} size={24} className="rounded-md" />
                          </ItemMedia>
                          <ItemContent>
                            <ItemTitle>
                              {s.agentId === "" ? (
                                // The ticket still names a session whose row is gone (its Agent
                                // was deleted, say): the server answers it with no Agent, and
                                // there is nothing to open, so it is plain text and never
                                // becomes a Temporary entry.
                                <Tooltip>
                                  <TooltipTrigger
                                    render={
                                      <span className="truncate text-muted-foreground">
                                        {s.title ?? s.sessionId}
                                      </span>
                                    }
                                  />
                                  <TooltipContent>
                                    {titledHint(s.title, s.sessionId)}
                                  </TooltipContent>
                                </Tooltip>
                              ) : (
                                <TitleButton
                                  hint={titledHint(s.title, s.sessionId)}
                                  className="truncate"
                                  onClick={() => leaveSection(() => openSession(s))}
                                >
                                  {s.title ?? s.sessionId}
                                </TitleButton>
                              )}
                            </ItemTitle>
                            <ItemDescription>
                              {principalLabel(agentPrincipal(s.agentId), names)}
                            </ItemDescription>
                          </ItemContent>
                          {s.lastActiveAt !== undefined && (
                            <ItemActions>
                              <time
                                dateTime={s.lastActiveAt}
                                className="font-mono text-xs text-muted-foreground tabular-nums"
                              >
                                {formatDateTime(s.lastActiveAt)}
                              </time>
                            </ItemActions>
                          )}
                        </Item>
                      ))}
                    </ItemGroup>
                  )}
                </TicketFold>

                {/* Every write the ticket file recorded, newest first. */}
                <TicketFold
                  title={S.company.tickets.history}
                  summary={history.length === 0 ? S.company.tickets.noneValue : `${history.length}`}
                >
                  {history.length === 0 ? (
                    <QuietLine>{S.company.tickets.historyEmpty}</QuietLine>
                  ) : (
                    <Timeline>
                      {history.map((h) => (
                        <TimelineItem key={h.key}>
                          <TimelineIndicator />
                          <TimelineContent>
                            <TimelineHeader>
                              <TimelineTitle>
                                <span className="font-medium">{historyPrincipal(h.by)}</span>{" "}
                                {/* A move names the column it went to and an assignment its
                                    owner; an entry without that object takes the verb form
                                    that needs none, so no line ends on "moved to". */}
                                {h.action === "moved" && h.to !== null ? (
                                  <>
                                    <span className="text-muted-foreground">
                                      {S.company.tickets.historyActions.moved}
                                    </span>{" "}
                                    <TicketStatusBadge status={h.to} />
                                  </>
                                ) : h.action === "assigned" && h.owner !== null ? (
                                  <>
                                    <span className="text-muted-foreground">
                                      {S.company.tickets.historyActions.assigned}
                                    </span>{" "}
                                    <span className="font-medium">{historyPrincipal(h.owner)}</span>
                                  </>
                                ) : (
                                  <span className="text-muted-foreground">
                                    {(h.action === "moved" || h.action === "assigned"
                                      ? S.company.tickets.historyActionsBare[h.action]
                                      : S.company.tickets.historyActions[h.action]) ?? h.action}
                                  </span>
                                )}
                              </TimelineTitle>
                              {/* A ticket converted from the format that predates the history
                                  has no time on its first entry. */}
                              {h.at !== "" && (
                                <TimelineTime dateTime={h.at}>{formatDateTime(h.at)}</TimelineTime>
                              )}
                            </TimelineHeader>
                          </TimelineContent>
                        </TimelineItem>
                      ))}
                    </Timeline>
                  )}
                </TicketFold>
              </>
            </>
          )}
        </SheetBody>

        {/* Footer: block / unblock at the start, the move at the end. */}
        {detail !== null && (
          <SheetFooter className="flex-row flex-wrap items-center gap-2">
            {blocked ? (
              <Button variant="outline" disabled={busy} onClick={() => setConfirmUnblock(true)}>
                {S.company.tickets.unblock}
              </Button>
            ) : (
              <Button variant="outline" disabled={busy || editing !== null} onClick={startBlock}>
                {S.company.tickets.block}
              </Button>
            )}
            <div className="ms-auto flex items-center gap-2">
              <Select
                items={moveItems}
                value={moveTarget === "" ? null : moveTarget}
                onValueChange={(v) => setMoveTarget(typeof v === "string" ? v : "")}
              >
                <SelectTrigger className="w-36" aria-label={S.company.tickets.moveTitle}>
                  <SelectValue placeholder={S.company.tickets.moveTo} />
                </SelectTrigger>
                <SelectContent>
                  {moveItems.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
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
          </SheetFooter>
        )}

        <MoveTicketConfirm
          move={
            detail === null || pendingMove === null
              ? null
              : { title: detail.title, to: pendingMove }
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
                {S.company.tickets.unblock}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </SheetContent>
    </Sheet>
  );
}

/**
 * A ticket form's text box: its label (with the "?" when there is more to say), the box, the
 * line under it, and the error that replaces that line as it is typed. Exported for the board's
 * create form, which asks the same questions.
 */
export function TicketTextField({
  id: givenId,
  label,
  value,
  onChange,
  info,
  required = false,
  optional = false,
  description,
  error,
  mono = false,
  rows,
  autoFocus = false,
}: {
  /** The control's id, for a form that focuses its first problem; generated otherwise. */
  id?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  info?: ReactNode;
  /** The native required attribute (the kit's Forms pattern marks the optional fields, not these). */
  required?: boolean;
  /** Says "(optional)" after the title. */
  optional?: boolean;
  description?: ReactNode;
  error?: string;
  mono?: boolean;
  /** A multi-line box of this many rows. */
  rows?: number;
  autoFocus?: boolean;
}) {
  const ownId = useId();
  const id = givenId ?? ownId;
  const noteId = `${id}-note`;
  const invalid = error !== undefined;
  const control = {
    id,
    value,
    required,
    autoFocus,
    "aria-invalid": invalid || undefined,
    ...(invalid || description !== undefined ? { "aria-describedby": noteId } : {}),
    className: cn(mono && "font-mono"),
  };
  return (
    <Field data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id} {...(info !== undefined ? { info } : {})} optional={optional}>
        {label}
      </FieldLabel>
      {rows !== undefined ? (
        <Textarea {...control} rows={rows} onChange={(e) => onChange(e.target.value)} />
      ) : (
        <Input {...control} autoComplete="off" onChange={(e) => onChange(e.target.value)} />
      )}
      {invalid ? (
        <FieldError id={noteId}>{error}</FieldError>
      ) : (
        description !== undefined && <FieldDescription id={noteId}>{description}</FieldDescription>
      )}
    </Field>
  );
}

/** The "" choice of a pick-one list, as the Select holds it. */
const NO_VALUE = "\u0000none";

/** Who can be told about a ticket: the organization's employees, then the Project's members. */
interface NotifyOption {
  value: string;
  label: string;
}

/** The Project's members' user ids, for the pickers that name people; empty until read (or refused). */
export function useProjectMemberIds(projectId: string): readonly string[] {
  const [ids, setIds] = useState<readonly string[]>([]);
  useEffect(() => {
    let cancelled = false;
    setIds([]);
    api
      .listMembers(projectId)
      .then((res) => {
        if (!cancelled) setIds(res.members.map((m) => m.userId));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [projectId]);
  return ids;
}

/**
 * Who hears about the ticket: a multi-select of employees and members (the kit's Combobox with
 * chips), each drawn as on the rest of the board. The form keeps the comma-separated list the
 * ticket file stores; a principal already on the ticket that is neither an employee nor a
 * member stays on the list, so opening the form never drops it.
 */
export function NotifyField({
  value,
  onChange,
  employees,
  members,
}: {
  value: string;
  onChange: (value: string) => void;
  employees: ReadonlyArray<{ agentId: string; name: string }>;
  members: readonly string[];
}) {
  const id = useId();
  const anchor = useComboboxAnchor();
  const names = new Map(employees.map((e) => [e.agentId, e.name]));
  const picked = splitPrincipalList(value);
  const known: NotifyOption[] = [
    ...employees.map((e) => ({ value: agentPrincipal(e.agentId), label: e.name })),
    ...members.map((m) => ({ value: `user:${m}`, label: m })),
  ];
  const options: NotifyOption[] = [
    ...known,
    ...picked
      .filter((p) => !known.some((o) => o.value === p))
      .map((p) => ({ value: p, label: principalLabel(p, names) })),
  ];
  return (
    <Field>
      <FieldLabel htmlFor={id} info={S.company.tickets.notifyInfo} optional>
        {S.company.tickets.notify}
      </FieldLabel>
      <Combobox
        multiple
        autoHighlight
        items={options}
        value={options.filter((o) => picked.includes(o.value))}
        onValueChange={(next: NotifyOption[]) => onChange(next.map((o) => o.value).join(", "))}
        isItemEqualToValue={(a: NotifyOption, b: NotifyOption) => a.value === b.value}
        itemToStringLabel={(o: NotifyOption) => o.label}
      >
        <ComboboxChips ref={anchor} className="w-full">
          <ComboboxValue>
            {(values: NotifyOption[]) => (
              <>
                {values.map((o) => (
                  <ComboboxChip key={o.value}>{o.label}</ComboboxChip>
                ))}
                <ComboboxChipsInput
                  id={id}
                  placeholder={values.length === 0 ? S.company.tickets.notifySearch : ""}
                />
              </>
            )}
          </ComboboxValue>
        </ComboboxChips>
        <ComboboxContent anchor={anchor}>
          <ComboboxEmpty>{S.company.tickets.notifyNoMatch}</ComboboxEmpty>
          <ComboboxList>
            {(o: NotifyOption) => (
              <ComboboxItem key={o.value} value={o}>
                <PrincipalChip principal={o.value} names={names} size={16} />
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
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
  // "" is a choice like the others ("Yourself", "None"), so it is held as a value of its own:
  // the kit's Select draws null, "nothing chosen", in the placeholder's colour.
  const options = items.map((i) => ({
    value: i.value === "" ? NO_VALUE : i.value,
    label: i.label,
  }));
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Select
        items={options}
        value={value === "" ? NO_VALUE : value}
        onValueChange={(v) => onChange(typeof v === "string" && v !== NO_VALUE ? v : "")}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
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
      <FieldLabel id={id}>{S.company.tickets.priority}</FieldLabel>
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
export function DueField({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <Field>
      <FieldLabel htmlFor={id} optional>
        {S.company.tickets.due}
      </FieldLabel>
      <DatePicker id={id} className="w-full" value={value} onValueChange={onChange} />
    </Field>
  );
}

/**
 * The confirmation every move goes through, wherever the move was asked for — a card dragged
 * on the board and the sheet's footer — so a card dropped in a column and a ticket moved from
 * its detail ask the same question. Moving into rejected also asks for the one-line reason that
 * is recorded under the ticket's result; the box empties whenever a new move is proposed, so
 * yesterday's wording cannot ride along.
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
  /** Move was pressed without the reason it needs; cleared with the box. */
  const [tried, setTried] = useState(false);
  useEffect(() => {
    setReason("");
    setTried(false);
  }, [movedTitle, movedTo]);
  const needsReason = move !== null && moveNeedsReason(move.to);
  const reasonError =
    tried && needsReason && reason.trim() === ""
      ? S.company.tickets.rejectReasonMissing
      : undefined;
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
            {...(reasonError !== undefined ? { error: reasonError } : {})}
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
            disabled={busy}
            onClick={() => {
              // Checked on the press (the kit's Forms pattern): the missing reason is said
              // under its box, and the caret goes there.
              if (needsReason && reason.trim() === "") {
                setTried(true);
                requestAnimationFrame(() => inOpenDialog("textarea, input")?.focus());
                return;
              }
              onConfirm(reason);
            }}
          >
            {busy && <Spinner />}
            {S.company.tickets.move}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * What hangs off the ticket, folded on every visit: a section like the ones above it (the same
 * title style, rule and left edge) whose title is the fold's button, carrying how much is
 * inside. Nothing is persisted: what hangs off a ticket is looked up, not tracked.
 */
function TicketFold({
  title,
  summary,
  children,
}: {
  title: string;
  /** What the closed row reports: the counts, or "none" when there is nothing inside. */
  summary: string;
  children: ReactNode;
}) {
  return (
    <Collapsible render={<Section />} className="group/fold not-data-open:gap-0">
      <SectionHeader>
        <SectionTitle render={<h3 />} className={SECTION_TITLE}>
          <CollapsibleTrigger className="-mx-1 flex min-h-7 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md px-1 text-start outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {title}
            <span className="min-w-0 truncate text-sm font-normal text-muted-foreground">
              {summary}
            </span>
            <ChevronDownIcon
              aria-hidden
              className="ms-auto size-4 shrink-0 text-muted-foreground motion-chevron group-data-open/fold:rotate-180"
            />
          </CollapsibleTrigger>
        </SectionTitle>
      </SectionHeader>
      <CollapsibleContent>
        <SectionContent>{children}</SectionContent>
      </CollapsibleContent>
    </Collapsible>
  );
}
