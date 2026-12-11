/**
 * The organization's overview, a calm dashboard: a hero naming the organization (its status
 * pill, the line of metadata and the mission folded to one line), a KPI strip — employees
 * (on desk / running / paused), the board as a segmented bar with its blocked count, today's
 * calendar, and this period's spend as the ring beside the amount with the budget bar under
 * it — and then three full-width runs, one under the other: the inbox (what names the reader,
 * what is stuck and what has landed, newest first), today's timeline with each instance's
 * outcome, and the budget alerts. Each reading is stated once: the spend lives in its KPI cell
 * alone, and nothing on this page is clickable as a whole — no card, no row, no heading. Every
 * jump is a named control: in the three lists the row's title is the link (a text button, the
 * rest of the row inert), and where there is no title to click — a KPI cell, the counts under
 * the board bar — a named corner button carries it. The controls inside a card stay clickable,
 * and the destination is read rather than guessed.
 * The overview is the one page whose rows cross into another menu — it is the dashboard, and
 * its readings are links to where each lives: today's schedule to the calendar, a budget alert
 * to finance, an inbox line to the channel it was said in. A ticket is the exception in the
 * other direction: it opens as the detail dialog, in place, like everywhere else.
 * A brand-new organization (nobody hired, empty board) gets the three-step guide in place of
 * the sections, and the header then drops its "open the CEO's desk" button: the guide's first
 * step is that same call to action, and one screen carries a control once.
 *
 * Loading discipline: the skeleton shows only until the first response or the first error;
 * a failed refresh keeps what was last read on screen under one error line with its retry.
 */
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useNavigate } from "react-router";
import type {
  OrgChartResponse,
  OrgTicketStatus,
  OrganizationDetail,
} from "@prismshadow/penguin-library-organization/types";
import {
  Badge,
  Button,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatValue,
} from "@prismshadow/penguin-kit";
import {
  CheckIcon,
  ChevronDownIcon,
  HashIcon,
  SquareKanbanIcon,
  type LucideIcon,
} from "lucide-react";
import {
  api,
  S,
  formatDateTime,
  formatMoney,
  formatRelativeShort,
  useDocumentTitle,
  type Tone,
  useLocale,
  useLiveSessionStatuses,
  useTheme,
  orgChannelPath,
  orgKey,
  orgPagePath,
  type CompanyNavKey,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { useCompany } from "./company-state";

import { OrgEmptyLine, OrgPage, OrgPageSkeleton, useOrg } from "./org-layout";
import {
  BudgetBar,
  ErrorLine,
  Hint,
  InfoHint,
  JumpButton,
  OrgStatusPill,
  PrincipalChip,
  SpendRing,
  TitleButton,
  principalLabel,
} from "./shared";
import { agentPrincipal } from "./principals";
import { liveEmployeeStates } from "./org-sessions";
import { timeLabel } from "./calendar-geom";
import {
  BOARD_SEGMENT_TONE,
  FIRST_STEPS,
  INBOX_FILTERS,
  TIMELINE_TONE,
  boardSummary,
  employeeCounts,
  firstSteps,
  inboxCounts,
  inboxMatches,
  inboxRows,
  missionClampedGuess,
  spendSummary,
  todaySummary,
  type FirstStep,
  type InboxCategory,
  type InboxFilter,
  type InboxRow,
  type InboxTarget,
  type TimelineMark,
} from "./overview-summary";

/** How many of today's instances the timeline shows before pointing at the calendar. */
const TIMELINE_ROWS = 6;

/** The mark that leads an inbox row: the channel hash for what was said, the board's glyph for a ticket. */
const INBOX_ICON: Record<InboxCategory, LucideIcon> = {
  mention: HashIcon,
  blocked: SquareKanbanIcon,
  done: SquareKanbanIcon,
};

/**
 * The app's tones as the kit's semantic fills and inks. Running is quiet (the muted ink, never a
 * hue); colour marks what waits (warning), fails (destructive) or finishes (success).
 */
const TONE_DOT: Record<Tone, string> = {
  busy: "bg-muted-foreground",
  attention: "bg-warning",
  success: "bg-success",
  link: "bg-info",
  danger: "bg-destructive",
  muted: "bg-muted-foreground/40",
};
const TONE_INK: Record<Tone, string> = {
  busy: "text-muted-foreground",
  attention: "text-warning",
  success: "text-success",
  link: "text-info",
  danger: "text-destructive",
  muted: "text-muted-foreground",
};

/**
 * A titled run of the page: the kit's Section, its title carrying the count and the "?", the
 * controls at the rule's other end.
 */
function OrgSection({
  title,
  info,
  count,
  actions,
  className,
  children,
}: {
  title: string;
  info?: string;
  count?: number;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Section {...(className !== undefined ? { className } : {})}>
      {/* A flex row that wraps rather than the header's grid: a wide action (the inbox's filter)
          drops under the title in a narrow column instead of squeezing it. */}
      <SectionHeader className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SectionTitle className="shrink-0 gap-1.5">
          {title}
          {count !== undefined && (
            <span className="text-sm font-normal tabular-nums text-muted-foreground">{count}</span>
          )}
          {info !== undefined && <InfoHint label={title}>{info}</InfoHint>}
        </SectionTitle>
        {actions !== undefined && <SectionAction>{actions}</SectionAction>}
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
  );
}

/**
 * A row of a section: full width, the content decides the rest. The row is inert — it carries
 * no click of its own and no hover wash that would imply one; where it leads somewhere, its
 * title is the only thing that goes there.
 */
const rowClass = "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-start text-sm";

/** A count under the board bar: a small text button that opens the board filtered to it. */
const COUNT_BUTTON =
  "inline-flex items-center gap-1 whitespace-nowrap rounded-sm px-1 text-xs outline-none hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** A small tone-marked count: the dot, the label, the number. */
function ToneCount({ tone, label, value }: { tone: Tone; label: string; value: number }) {
  return (
    <span className="inline-flex items-center gap-1">
      <span aria-hidden className={`block size-1.5 rounded-full ${TONE_DOT[tone]}`} />
      <span>{label}</span>
      <span className="font-semibold tabular-nums text-foreground">{value}</span>
    </span>
  );
}

/** The bar segments' fills: the ticket status badges' meanings — quiet while open, the review that waits, done finished, rejected failed. */
const BOARD_FILL: Record<OrgTicketStatus, string> = {
  proposed: "bg-muted-foreground/40",
  in_progress: "bg-muted-foreground",
  review: "bg-warning",
  done: "bg-success",
  rejected: "bg-destructive",
};

/** The label of a timeline mark: the calendar's own outcome names, plus "upcoming". */
function markLabel(mark: TimelineMark): string {
  return mark === "upcoming"
    ? S.company.overview.upcoming
    : (S.company.calendarOutcomes[mark] ?? mark);
}

/**
 * One cell of the KPI strip: the kit's Stat — its label, the corner button that opens the page
 * the cell summarizes (in the same place in every cell), the headline number, and the detail
 * line under it. The cell is a plain reading rather than a link — several cells carry their own
 * controls in the detail, which a cell-wide click would swallow, and a cell that is silently
 * clickable never says where the click lands.
 */
function KpiCell({
  label,
  value,
  detail,
  jump,
  onJump,
}: {
  label: string;
  value: ReactNode;
  detail: ReactNode;
  /** The corner button's name — where it goes, e.g. "Open the org chart". */
  jump: string;
  onJump: () => void;
}) {
  return (
    <Stat className="flex min-h-28 flex-col justify-between bg-card px-4 py-3">
      <div>
        <div className="flex items-start justify-between gap-2">
          <StatLabel>{label}</StatLabel>
          <StatAction>
            <JumpButton label={jump} onClick={onJump} />
          </StatAction>
        </div>
        <StatValue className="mt-1 tabular-nums">{value}</StatValue>
      </div>
      <StatDescription className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
        {detail}
      </StatDescription>
    </Stat>
  );
}

/**
 * The organization's mission under the hero's metadata line: a label, one clamped line, and
 * the chevron that opens it. Missions run to paragraphs, and a hero that prints one whole
 * pushes the dashboard itself below the fold. Collapsed on every visit — the mission is read
 * once, not tracked — so nothing is persisted.
 *
 * Whether the toggle is offered at all is a measurement (`scrollHeight > clientHeight` on the
 * clamped paragraph, re-taken on resize), seeded by a guess from the text so the toggle does
 * not flicker in after the first paint. The measurement only holds while collapsed: unclamped,
 * the two heights are equal and re-measuring would take the toggle away mid-read.
 */
function MissionFold({ mission }: { mission: string }) {
  const [expanded, setExpanded] = useState(false);
  const [overflows, setOverflows] = useState(() => missionClampedGuess(mission));
  const textRef = useRef<HTMLParagraphElement>(null);
  const bodyId = useId();
  useLayoutEffect(() => {
    if (expanded) return;
    const el = textRef.current;
    if (el === null) return;
    // A sub-pixel line height leaves the two heights a fraction apart on a text that fits.
    const measure = () => setOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [expanded, mission]);
  if (mission.trim() === "") return null;
  const toggle = expanded ? S.company.overview.collapse : S.company.overview.expand;
  return (
    <div className="mt-3 max-w-3xl">
      <p className="text-xs font-medium text-muted-foreground">{S.company.overview.mission}</p>
      <div className="mt-0.5 flex items-baseline gap-3">
        <p
          ref={textRef}
          id={bodyId}
          className={`min-w-0 flex-1 text-sm text-muted-foreground ${
            expanded ? "whitespace-pre-line" : "line-clamp-1"
          }`}
        >
          {mission}
        </p>
        {overflows && (
          <Button
            variant="ghost"
            size="xs"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            aria-controls={bodyId}
            className="shrink-0 text-muted-foreground"
          >
            {toggle}
            <ChevronDownIcon className={`motion-chevron ${expanded ? "rotate-180" : ""}`} />
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * An inbox row's state dot: attention while the row needs the reader, muted once it is only
 * news. Nothing here rests on the colour alone — every row wears the chip that names its
 * category beside it.
 */
function InboxDot({ row }: { row: InboxRow }) {
  return (
    <span className="flex shrink-0 items-center">
      <span aria-hidden className={`block size-1.5 rounded-full ${TONE_DOT[row.tone]}`} />
    </span>
  );
}

/** One step of the first-steps guide: its number (a check once done), title, what to do, and the button that does it. */
function StepCard({
  index,
  done,
  current,
  title,
  body,
  action,
}: {
  index: number;
  done: boolean;
  current: boolean;
  title: string;
  body: string;
  action: ReactNode;
}) {
  return (
    <li
      className={`flex flex-col gap-2 rounded-xl bg-card p-4 ring-1 ${
        current ? "ring-foreground/20" : "ring-foreground/10"
      }`}
    >
      <span className="flex items-center gap-2">
        <span
          className={`flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
            done
              ? "bg-success/15 text-success"
              : current
                ? "bg-primary text-primary-foreground"
                : "bg-muted text-muted-foreground"
          }`}
        >
          {done ? <CheckIcon className="size-3.5" /> : index}
        </span>
        <span className="text-sm font-medium">{title}</span>
      </span>
      <p className="flex-1 text-xs text-muted-foreground">{body}</p>
      {/* The action keeps the row's end, and drops below the done mark when both do not fit. */}
      <span className="flex flex-wrap items-center gap-2">
        {done && (
          <span className="text-xs text-success">{S.company.overview.stepDone}</span>
        )}
        <span className="ml-auto">{action}</span>
      </span>
    </li>
  );
}

export function OverviewPage() {
  const { projectId, orgId, org } = useOrg();
  const navigate = useNavigate();
  const company = useCompany();
  const { currency } = useTheme();
  const { locale } = useLocale();
  const liveStatuses = useLiveSessionStatuses();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.overview}` : S.nav.org.overview);
  const [detail, setDetail] = useState<OrganizationDetail | null>(null);
  const [chart, setChart] = useState<OrgChartResponse | null>(null);
  /** The whole calendar's size, read only while the organization is fresh (today's slice says nothing about next week). */
  const [calendarCount, setCalendarCount] = useState<number | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [openingDesk, setOpeningDesk] = useState(false);
  /** The inbox chip in force; local to the visit, as a filter over one section should be. */
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("all");

  // Another organization's data must not linger while this one loads.
  useEffect(() => {
    setDetail(null);
    setChart(null);
    setCalendarCount(null);
    setError(null);
  }, [projectId, orgId]);

  const load = useCallback(async () => {
    try {
      const [d, c] = await Promise.all([
        api.getOrganization(projectId, orgId),
        api.getOrgChart(projectId, orgId),
      ]);
      setDetail(d);
      setChart(c);
      setError(null);
      if (
        firstSteps({
          employeeCount: c.employees.length,
          boardTotal: boardSummary(d.board).total,
          ceoDeskOpened: d.ceoDeskSessionId !== undefined,
          calendarCount: 0,
        }).fresh
      ) {
        // Best effort: an unreadable calendar only leaves the third step unticked.
        try {
          setCalendarCount((await api.listOrgCalendar(projectId, orgId)).events.length);
        } catch {
          setCalendarCount(null);
        }
      }
    } catch (e) {
      setError(failureNode(e, { what: "an organization's overview could not be loaded" }));
    }
  }, [projectId, orgId]);

  // Every event family moves something on this page: reload on any of them.
  const { messages, tickets, runs, budget } = company.versions;
  useEffect(() => {
    void load();
  }, [load, messages, tickets, runs, budget]);

  const page = (key: CompanyNavKey, query = "") =>
    navigate(`${orgPagePath(projectId, orgId, key)}${query}`);
  /**
   * Where an inbox row leads: a ticket opens as the dialog over this page, while what was said
   * in a channel opens the channel — a conversation is a place, not a detail.
   */
  const openInboxRow = (target: InboxTarget) => {
    if (target.kind === "ticket") company.openTicket(projectId, orgId, target.ticketId);
    else navigate(orgChannelPath(projectId, orgId, target.channelId));
  };

  const openCeoDesk = async () => {
    if (chart === null || openingDesk) return;
    setOpeningDesk(true);
    try {
      const desk = await api.getOrgDesk(projectId, orgId, chart.ceoAgentId);
      navigate(`/chat/${desk.sessionId}`);
    } catch (e) {
      toastApiError(e);
    } finally {
      setOpeningDesk(false);
    }
  };

  const title = S.nav.org.overview;
  const info = S.company.overview.info;

  if (detail === null || chart === null) {
    return (
      <OrgPage title={title} info={info}>
        {error !== null ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{error}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button variant="outline" onClick={() => void load()}>
                {S.common.retry}
              </Button>
            </EmptyContent>
          </Empty>
        ) : (
          <OrgPageSkeleton />
        )}
      </OrgPage>
    );
  }

  // Who is actually working: the session list's live statuses, since the chart's own `state`
  // only moves on an organization event and a run ending publishes none.
  const counts = employeeCounts(
    chart.employees,
    liveEmployeeStates(
      chart.employees,
      company.orgSessions.get(orgKey(projectId, orgId)),
      liveStatuses,
    ),
  );
  const board = boardSummary(detail.board);
  const today = todaySummary(detail.today);
  const spend = spendSummary(detail.spend);
  const steps = firstSteps({
    employeeCount: chart.employees.length,
    boardTotal: board.total,
    ceoDeskOpened: detail.ceoDeskSessionId !== undefined,
    calendarCount: calendarCount ?? 0,
  });
  const names = new Map(chart.employees.map((e) => [e.agentId, e.name]));
  const inbox = inboxRows({
    inbox: detail.inbox,
    names: (principal) => principalLabel(principal, names),
  });
  const inboxTotals = inboxCounts(inbox);
  const visibleInbox = inbox.filter((row) => inboxMatches(row, inboxFilter));
  const ceoName = names.get(chart.ceoAgentId) ?? chart.ceoAgentId;

  const deskButton = (variant: "default" | "outline") => (
    <Hint label={`${ceoName} · ${S.company.openDesk}`}>
      <Button
        size="sm"
        variant={variant}
        disabled={openingDesk}
        onClick={() => void openCeoDesk()}
      >
        {openingDesk ? S.company.openingDesk : S.company.overview.openCeoDesk}
      </Button>
    </Hint>
  );

  const stepAction = (step: FirstStep, current: boolean) => {
    const variant = current ? "default" : "outline";
    if (step === "ceo") return deskButton(variant);
    if (step === "hire") {
      return (
        <Button size="sm" variant={variant} onClick={() => page("chart")}>
          {S.company.overview.goToChart}
        </Button>
      );
    }
    return (
      <Button size="sm" variant={variant} onClick={() => page("calendar")}>
        {S.company.overview.goToCalendar}
      </Button>
    );
  };
  const stepText: Record<FirstStep, { title: string; body: string }> = {
    ceo: { title: S.company.overview.stepCeoTitle, body: S.company.overview.stepCeoBody },
    hire: { title: S.company.overview.stepHireTitle, body: S.company.overview.stepHireBody },
    schedule: {
      title: S.company.overview.stepScheduleTitle,
      body: S.company.overview.stepScheduleBody,
    },
  };

  const spendDetail =
    spend.budget === null
      ? S.company.noBudget
      : spend.remaining !== null && spend.remaining < 0
        ? S.company.overview.overBudget(formatMoney(-spend.remaining, currency))
        : S.company.overview.budgetLeft(formatMoney(spend.remaining ?? 0, currency));

  return (
    // While the first-steps guide is on screen its step 1 IS the "open the CEO's desk"
    // button, so the header does not draw a second one.
    <OrgPage
      title={title}
      info={info}
      {...(steps.fresh ? {} : { actions: deskButton("outline") })}
    >
      {error !== null && (
        <ErrorLine
          message={S.company.overview.refreshFailed}
          detail={error}
          onRetry={() => void load()}
          className="mb-4"
        />
      )}

      {/* Hero: name and state, the metadata line, and the mission folded to one line. The
          period's spend is not repeated here — it is the last cell of the KPI strip. */}
      <header className="min-w-0 border-b border-border pb-5">
        <div className="flex flex-wrap items-center gap-2">
          {/* The organization's name on the h1 rung, one outline level under the page title. */}
          <h2 className="min-w-0 text-3xl font-semibold tracking-tight wrap-break-word">
            {detail.name}
          </h2>
          <OrgStatusPill org={detail} />
        </div>
        <p className="mt-1.5 text-xs text-muted-foreground">
          {S.company.overview.createdBy(detail.createdBy)} ·{" "}
          {S.company.overview.employeesCount(counts.total)} ·{" "}
          {S.company.overview.period(detail.spend.period)}
        </p>
        <MissionFold mission={detail.mission} />
      </header>

      {/* KPI strip: four cells ruled by hairlines, each with the button that opens its page.
          Four abreast only where the strip itself is wide enough for the board cell's count
          buttons at the reader's text size (the sidebar and the text size both take from it,
          so the viewport cannot say); two by two otherwise. */}
      <div className="@container mt-5">
        <div className="grid grid-cols-2 gap-px overflow-hidden rounded-xl bg-border ring-1 ring-foreground/10 @xl:grid-cols-4">
          <KpiCell
            label={S.company.overview.employees}
            value={counts.total}
            jump={S.company.overview.openChart}
            onJump={() => page("chart")}
            detail={
              <>
                <ToneCount tone="success" label={S.company.overview.onDesk} value={counts.onDesk} />
                <ToneCount tone="busy" label={S.company.overview.running} value={counts.running} />
                <ToneCount
                  tone="attention"
                  label={S.company.overview.paused}
                  value={counts.paused}
                />
              </>
            }
          />
          <KpiCell
            label={S.company.overview.board}
            value={board.open}
            jump={S.company.overview.openBoard}
            onJump={() => page("tickets")}
            detail={
              <span className="block w-full">
                <span
                  className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
                  role="img"
                  aria-label={`${S.company.overview.openTickets} ${board.open} · ${S.company.overview.boardTotal(board.total)}`}
                >
                  {board.segments
                    .filter((seg) => seg.count > 0)
                    .map((seg) => (
                      <Hint
                        key={seg.status}
                        label={`${S.company.tickets.columns[seg.status] ?? seg.status} ${seg.count}`}
                      >
                        <span
                          className={`block h-full ${BOARD_FILL[seg.status]}`}
                          style={{ width: `${seg.share * 100}%` }}
                        />
                      </Hint>
                    ))}
                </span>
                {/* The counts under the bar are the controls, not the bar and not the cell: each
                  is a small button that opens the board filtered to what it counts, and its
                  tooltip says so rather than leaving the reader to guess. */}
                <span className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                  {board.segments.map((seg) => (
                    <Hint
                      key={seg.status}
                      label={S.company.overview.openColumn(
                        S.company.tickets.columns[seg.status] ?? seg.status,
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => page("tickets", `?column=${seg.status}`)}
                        className={COUNT_BUTTON}
                      >
                        <span
                          className={`block size-1.5 rounded-full ${BOARD_FILL[seg.status]}`}
                          aria-hidden
                        />
                        {S.company.tickets.columns[seg.status] ?? seg.status}
                        <span className="font-semibold tabular-nums text-foreground">
                          {seg.count}
                        </span>
                      </button>
                    </Hint>
                  ))}
                  {/* The blocked count is one more label in this row, not a pill: it is read
                    beside the five column counts and has to weigh the same as they do. */}
                  <Hint label={S.company.overview.openColumn(S.company.overview.blocked)}>
                    <button
                      type="button"
                      onClick={() => page("tickets", "?blocked=1")}
                      className={COUNT_BUTTON}
                    >
                      <span
                        className={`block size-1.5 rounded-full ${
                          detail.blockedTickets > 0 ? TONE_DOT.attention : TONE_DOT.muted
                        }`}
                        aria-hidden
                      />
                      {S.company.overview.blocked}
                      <span className="font-semibold tabular-nums text-foreground">
                        {detail.blockedTickets}
                      </span>
                    </button>
                  </Hint>
                </span>
              </span>
            }
          />
          <KpiCell
            label={S.company.overview.today}
            value={today.total}
            jump={S.company.overview.openCalendar}
            onJump={() => page("calendar")}
            detail={
              today.total === 0 ? (
                <span>{S.company.overview.todayEmpty}</span>
              ) : (
                <>
                  {today.fired > 0 && (
                    <ToneCount tone="success" label={markLabel("fired")} value={today.fired} />
                  )}
                  {today.queued > 0 && (
                    <ToneCount tone="attention" label={markLabel("queued")} value={today.queued} />
                  )}
                  {today.failed > 0 && (
                    <ToneCount
                      tone="danger"
                      label={S.company.overview.failed}
                      value={today.failed}
                    />
                  )}
                  {today.paused > 0 && (
                    <ToneCount tone="muted" label={markLabel("paused")} value={today.paused} />
                  )}
                  <ToneCount
                    tone="attention"
                    label={S.company.overview.upcoming}
                    value={today.upcoming}
                  />
                </>
              )
            }
          />
          <KpiCell
            label={S.company.overview.spend}
            value={
              <span className="flex min-w-0 items-center gap-3">
                {/* Small: the cell is a quarter of the strip, and the ring is the picture of a
                  number already spelled out beside it. */}
                <SpendRing
                  size={40}
                  cost={spend.cost}
                  currency={currency}
                  {...(spend.budget !== null ? { budget: spend.budget } : {})}
                  {...(spend.ratio !== null ? { ratio: spend.ratio } : {})}
                />
                <span className="min-w-0 truncate">{formatMoney(spend.cost, currency)}</span>
              </span>
            }
            jump={S.company.overview.openFinance}
            onJump={() => page("finance")}
            detail={
              <span className="block w-full">
                <BudgetBar
                  cost={spend.cost}
                  currency={currency}
                  compact
                  {...(spend.budget !== null ? { budget: spend.budget } : {})}
                  {...(spend.ratio !== null ? { ratio: spend.ratio } : {})}
                />
                <span className="mt-1.5 block">{spendDetail}</span>
              </span>
            }
          />
        </div>
      </div>

      {steps.fresh ? (
        <OrgSection
          title={S.company.overview.firstStepsTitle}
          info={S.company.overview.firstStepsInfo}
          className="mt-8"
        >
          {/* As many cards abreast as hold a step's action whole; the others wrap below. */}
          <ol className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,12rem),1fr))] gap-4">
            {FIRST_STEPS.map((step, i) => (
              <StepCard
                key={step}
                index={i + 1}
                done={steps.done[step]}
                current={steps.next === step}
                title={stepText[step].title}
                body={stepText[step].body}
                action={stepAction(step, steps.next === step)}
              />
            ))}
          </ol>
        </OrgSection>
      ) : (
        <>
          {/* The inbox: everything that needs the reader, newest first. */}
          <OrgSection
            title={S.company.overview.inbox}
            info={S.company.overview.inboxInfo}
            count={inbox.length}
            className="mt-8"
            actions={
              <Segmented
                size="sm"
                aria-label={S.company.overview.inbox}
                value={inboxFilter}
                onValueChange={(v) => setInboxFilter(v as InboxFilter)}
              >
                {INBOX_FILTERS.map((f) => (
                  <SegmentedItem key={f} value={f}>
                    {`${S.company.overview.inboxFilters[f]} ${inboxTotals[f]}`}
                  </SegmentedItem>
                ))}
              </Segmented>
            }
          >
            {visibleInbox.length === 0 ? (
              <OrgEmptyLine>{S.company.overview.inboxEmpty}</OrgEmptyLine>
            ) : (
              <ul className="space-y-1">
                {visibleInbox.map((row) => {
                  const Icon = INBOX_ICON[row.category];
                  return (
                  <li key={row.key} className={rowClass}>
                    <span className="flex w-20 shrink-0 items-center gap-1 text-xs text-muted-foreground">
                      <Icon aria-hidden className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {S.company.overview.inboxCategories[row.category]}
                      </span>
                    </span>
                    <InboxDot row={row} />
                    <TitleButton
                      className="flex-1 truncate"
                      hint={row.title}
                      onClick={() => openInboxRow(row.target)}
                    >
                      {row.title}
                    </TitleButton>
                    {row.detail !== undefined && (
                      <span className="hidden max-w-40 shrink-0 truncate text-xs text-muted-foreground sm:inline">
                        {row.detail}
                      </span>
                    )}
                    {row.time === null ? (
                      <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                        —
                      </span>
                    ) : (
                      <Hint label={formatDateTime(row.time)}>
                        <span className="w-20 shrink-0 text-right text-xs tabular-nums text-muted-foreground">
                          {formatRelativeShort(row.time, locale)}
                        </span>
                      </Hint>
                    )}
                  </li>
                  );
                })}
              </ul>
            )}
          </OrgSection>

          {/* Today's timeline: a dot per instance on a rule, in the tone of its outcome. */}
          {/* No jump of its own: the KPI cell above carries the one button to the calendar,
              and every row's title opens it too. */}
          <OrgSection title={S.company.overview.today} count={today.total} className="mt-8">
            {today.entries.length === 0 ? (
              <OrgEmptyLine>{S.company.overview.todayEmpty}</OrgEmptyLine>
            ) : (
              <ol className="ms-1.5 border-s border-border">
                {today.entries.slice(0, TIMELINE_ROWS).map((entry) => {
                  const tone = TIMELINE_TONE[entry.mark];
                  return (
                    <li key={entry.key} className="relative ps-4">
                      <span
                        aria-hidden
                        className={`absolute -start-1 top-3 block size-1.5 rounded-full ${TONE_DOT[tone]}`}
                      />
                      <div className={`${rowClass} px-1.5`}>
                        <span className="w-11 shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                          {entry.at === null ? "—" : timeLabel(entry.at)}
                        </span>
                        <TitleButton
                          className="flex-1 truncate"
                          hint={entry.title}
                          onClick={() => page("calendar")}
                        >
                          {entry.title}
                        </TitleButton>
                        <span className="hidden shrink-0 text-xs text-muted-foreground sm:inline-flex">
                          <PrincipalChip principal={agentPrincipal(entry.agentId)} names={names} />
                        </span>
                        <span className={`shrink-0 text-xs ${TONE_INK[tone]}`}>
                          {markLabel(entry.mark)}
                        </span>
                      </div>
                    </li>
                  );
                })}
                {today.entries.length > TIMELINE_ROWS && (
                  <li className="ps-4 pt-1 text-xs text-muted-foreground">
                    {S.company.overview.timelineMore(today.entries.length - TIMELINE_ROWS)}
                  </li>
                )}
              </ol>
            )}
          </OrgSection>

          {/* Budget alerts: who, warned or paused, when. */}
          <OrgSection
            title={S.company.overview.alerts}
            count={detail.alerts.length}
            className="mt-8"
          >
            {detail.alerts.length === 0 ? (
              <OrgEmptyLine>{S.company.overview.alertsEmpty}</OrgEmptyLine>
            ) : (
              <ul className="space-y-1">
                {detail.alerts.map((a) => (
                  <li key={`${a.agentId}/${a.period}`} className={rowClass}>
                    <TitleButton className="flex-1 truncate" onClick={() => page("finance")}>
                      <PrincipalChip principal={agentPrincipal(a.agentId)} names={names} />
                    </TitleButton>
                    {a.pausedAt !== undefined ? (
                      <Badge variant="destructive">{S.company.finance.paused}</Badge>
                    ) : (
                      <Badge variant="warning">{S.company.finance.warned}</Badge>
                    )}
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {formatRelativeShort(a.pausedAt ?? a.warnedAt ?? "", locale)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </OrgSection>
        </>
      )}
    </OrgPage>
  );
}
