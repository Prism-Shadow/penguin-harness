/**
 * The organization's overview, the kit's dashboard block: a PageHeader naming the organization
 * (its status badge, the period under it, the CEO's desk as the page action), the mission in a
 * Card with ClampedText, a row of four Stat readings, each a value and one line — employees,
 * the open tickets (what is blocked opens the board filtered to it), today's schedule, and the
 * period's spend against its budget (a warning word from 80%) — then the inbox (an ItemGroup whose rows open the
 * ticket or the channel they name, filtered with a Segmented), today's Timeline and the
 * budget alerts.
 *
 * Every Stat carries the one named button to the page it summarizes, in its StatAction. A
 * ticket opens as the detail dialog over this page; what was said in a channel opens the
 * channel.
 * A brand-new organization (nobody hired, empty board) gets the three first steps as a Stepper
 * in place of the sections, and the header then drops its "open the CEO's desk" button: the
 * first step is that same call to action, and one screen carries a control once.
 *
 * Loading discipline: the skeleton shows only until the first response or the first error;
 * a failed refresh keeps what was last read on screen under one error Alert with its retry.
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentProps,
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
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  ClampedText,
  ClampedTextContent,
  ClampedTextTrigger,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  GlideHighlight,
  InfoPopover,
  Item,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  Section,
  Segmented,
  SegmentedItem,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
  Stat,
  StatGroup,
  StatAction,
  StatDescription,
  StatLabel,
  StatUnit,
  StatValue,
  Status,
  StatusIcon,
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  useSwapAnimation,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { HashIcon, SquareKanbanIcon, type LucideIcon } from "lucide-react";
import {
  api,
  S,
  formatDateTime,
  formatRelativeShort,
  useDocumentTitle,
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

import { formatOrgMoney } from "./budget-input";
import { useCompany } from "./company-state";

import { useSwapFade } from "@prismshadow/penguin-library-workspace/web/motion";
import { OrgPage, OrgEmptyLine, useOrg } from "./org-layout";
import { ErrorLine, JumpButton, OrgStatusPill, PrincipalChip, principalLabel } from "./shared";
import { EmployeeAvatar } from "./employee-avatar";
import { budgetTone } from "./finance-tree";
import { agentPrincipal } from "./principals";
import { liveEmployeeStates } from "./org-sessions";
import { timeLabel } from "./calendar-geom";
import {
  FIRST_STEPS,
  INBOX_FILTERS,
  boardSummary,
  employeeCounts,
  firstSteps,
  inboxCounts,
  inboxMatches,
  inboxRows,
  spendSummary,
  todaySummary,
  type FirstStep,
  type InboxCategory,
  type InboxFilter,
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

/** A timeline mark as a run state: its own shape on the rail. */
const MARK_STATUS: Record<TimelineMark, RunStatus> = {
  fired: "success",
  queued: "pending",
  paused: "stopped",
  missed: "error",
  error: "error",
  upcoming: "idle",
};

/** The label of a timeline mark: the calendar's own outcome names, plus "upcoming". */
function markLabel(mark: TimelineMark): string {
  return mark === "upcoming"
    ? S.company.overview.upcoming
    : (S.company.calendarOutcomes[mark] ?? mark);
}

/**
 * When a row's fact happened, on the title line's end: 12px tabular, the full date and time on
 * hover. A row with no time shows nothing there (no placeholder dash).
 */
function RowTime({ at, label }: { at: string | null; label: (iso: string) => string }) {
  if (at === null) return null;
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <time
            dateTime={at}
            className="ms-auto shrink-0 text-xs font-normal tabular-nums text-muted-foreground"
          >
            {label(at)}
          </time>
        }
      />
      <TooltipContent>{formatDateTime(at)}</TooltipContent>
    </Tooltip>
  );
}

/**
 * The one row the overview's three lists share (inbox, today's schedule, alerts): a 16px mark
 * or face, the title with its time at the line's end, and a 12px muted MetaLine under it. The
 * same media column in all three puts every title at the same x. A row that opens something is
 * rendered as its button and sits in a GlideHighlight, which gives it the hover fill.
 */
function OverviewRow({
  media,
  title,
  at,
  timeLabel: label,
  meta,
  render,
}: {
  media: ReactNode;
  title: string;
  at: string | null;
  timeLabel: (iso: string) => string;
  meta: ReactNode;
  render?: ComponentProps<typeof Item>["render"];
}) {
  return (
    <Item size="sm" render={render} className={render !== undefined ? "text-start" : undefined}>
      <ItemMedia variant="icon" className="size-4 [&>*]:size-4">
        {media}
      </ItemMedia>
      <ItemContent>
        <ItemTitle className="w-full">
          {title}
          <RowTime at={at} label={label} />
        </ItemTitle>
        <MetaLine className="text-xs text-muted-foreground">{meta}</MetaLine>
      </ItemContent>
    </Item>
  );
}

/**
 * A warning caption in a stat tile: the tile's own caption size, not a status row's. It is never
 * cut: where the tile is too narrow for it (two across on a phone) the words wrap onto a second
 * line, the icon staying on the first line's centre.
 */
const CAPTION =
  "text-sm items-start [&_[data-slot=status-label]]:whitespace-normal [&_[data-slot=status-icon]]:h-[1lh]";
/**
 * The caption's row: at least one line, the same whether it holds words or a warning with its icon,
 * so the four share a baseline; a wrapped warning grows it rather than being cut.
 */
const CAPTION_ROW = "flex min-h-5 items-center";

function OrgSection({
  title,
  info,
  count,
  action,
  children,
}: {
  title: string;
  info?: string;
  count?: number;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Section>
      {/* Wrapping rather than the header's grid: a wide action (the inbox's filter) drops under
          the title in a narrow column instead of squeezing it. */}
      <SectionHeader className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <SectionTitle className="shrink-0 gap-1.5">
          {title}
          {count !== undefined && <Badge variant="secondary">{count}</Badge>}
          {info !== undefined && <InfoPopover subject={title}>{info}</InfoPopover>}
        </SectionTitle>
        {action !== undefined && <SectionAction>{action}</SectionAction>}
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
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
  /** The inbox filter in force; local to the visit, as a filter over one section should be. */
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("all");
  // A filter swaps the inbox's rows at once: the box fades the new ones in and glides from the
  // old list's height to the new one's instead of jumping (DESIGN.md §Motion, swap presence).
  const inboxBox = useRef<HTMLDivElement>(null);
  useSwapAnimation(inboxBox, inboxFilter, { height: true });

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
    if (openingDesk) return;
    setOpeningDesk(true);
    try {
      const { ceoAgentId } = chart ?? (await api.getOrgChart(projectId, orgId));
      const desk = await api.getOrgDesk(projectId, orgId, ceoAgentId);
      navigate(`/chat/${desk.sessionId}`);
    } catch (e) {
      toastApiError(e);
    } finally {
      setOpeningDesk(false);
    }
  };

  // The shell's list knows the organization before its details come: its name, state and mission are
  // there from the first frame.
  const known = detail ?? org;
  const mission = known !== null && known.mission.trim() !== "" && (
    <Card size="sm">
      <CardHeader>
        <CardTitle>{S.company.overview.mission}</CardTitle>
      </CardHeader>
      <CardContent>
        <ClampedText lines={2}>
          <ClampedTextContent className="whitespace-pre-line text-pretty text-muted-foreground">
            {known.mission}
          </ClampedTextContent>
          <ClampedTextTrigger />
        </ClampedText>
      </CardContent>
    </Card>
  );
  const ceo =
    chart?.employees.find((e) => e.agentId === chart.ceoAgentId)?.name ?? chart?.ceoAgentId;
  const deskButton = (variant: "default" | "outline", size?: "sm") => (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant={variant}
            size={size}
            disabled={openingDesk}
            onClick={() => void openCeoDesk()}
          >
            {openingDesk ? S.company.openingDesk : S.company.overview.openCeoDesk}
          </Button>
        }
      />
      <TooltipContent>
        {ceo === undefined ? S.company.openDesk : `${ceo} · ${S.company.openDesk}`}
      </TooltipContent>
    </Tooltip>
  );

  // An organization past its first steps has the way to the CEO's desk in its header: the list says as
  // much before the details come, so the header is as tall from the start.
  const atWork =
    org === null ||
    !firstSteps({
      employeeCount: org.employeeCount,
      boardTotal: org.ticketCount ?? org.openTickets,
      ceoDeskOpened: false,
      calendarCount: 0,
    }).fresh;
  const state = detail !== null && chart !== null ? "ready" : error !== null ? "error" : "loading";
  // Only what the data replaces fades: the mission stands there from the first frame.
  const box = useRef<HTMLDivElement>(null);
  const rest = useRef<HTMLDivElement>(null);
  useSwapFade(rest, state);
  // The Retry button goes with the answer it asked for: the focus it leaves on nothing goes to the page.
  const retried = useRef(false);
  useLayoutEffect(() => {
    if (state !== "ready") return;
    if (retried.current && document.activeElement === document.body)
      box.current?.focus({ preventScroll: true });
    retried.current = false;
  }, [state]);
  // Neither the list nor the details say whose page it is. Beside a failure nothing is grey: the
  // places stay, unseen, for the list that may still come.
  const unknown = known === null && (state === "error" ? "failed" : "loading");
  // One frame, whatever stands in it.
  const frame = (content: ReactNode, above?: ReactNode, desk = atWork) => (
    <OrgPage
      unknown={unknown}
      title={known?.name ?? S.nav.org.overview}
      {...(known !== null
        ? {
            mark: <OrgStatusPill org={known} />,
            description: S.company.overview.period(known.spend.period),
          }
        : {})}
      actions={
        unknown === "loading" ? (
          <Skeleton className="rounded-md">{deskButton("outline", "sm")}</Skeleton>
        ) : unknown === "failed" ? (
          <div className="invisible">{deskButton("outline", "sm")}</div>
        ) : known !== null && desk ? (
          deskButton("outline", "sm")
        ) : undefined
      }
    >
      <div ref={box} tabIndex={-1} className="@container flex flex-col gap-6 outline-none">
        {above}
        {mission}
        <div
          ref={rest}
          className="flex min-w-0 flex-col gap-6"
          aria-busy={state === "loading" || undefined}
        >
          {content}
        </div>
      </div>
    </OrgPage>
  );

  if (detail === null || chart === null) {
    return error !== null
      ? frame(
          <Empty>
            <EmptyHeader>
              <EmptyTitle>{error}</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button
                variant="outline"
                onClick={() => {
                  retried.current = true;
                  void load();
                }}
              >
                {S.common.retry}
              </Button>
            </EmptyContent>
          </Empty>,
        )
      : known === null
        ? // How tall the mission is isn't known: one place for all of it, so nothing under it moves later.
          frame(<Skeleton className="h-64 rounded-xl" />)
        : frame(
            <>
              <StatGroup columns={4}>
                {[
                  // With the captions of an organization that just started, for the lines they take.
                  [
                    S.company.overview.employees,
                    S.company.overview.employeesLine(known.employeeCount, 0),
                  ],
                  [S.company.overview.board, S.company.overview.reviewCount(0)],
                  [S.company.overview.today, S.company.overview.todayEmpty],
                  [S.company.overview.spend, S.company.overview.budgetLeft("$100.00")],
                ].map(([label, caption]) => (
                  <Skeleton key={label} className="rounded-xl">
                    <Stat variant="outline">
                      <StatLabel>{label}</StatLabel>
                      <StatAction>
                        <JumpButton label={label ?? ""} onClick={() => undefined} />
                      </StatAction>
                      <StatValue className="tabular-nums">0</StatValue>
                      <StatDescription className={CAPTION_ROW}>{caption}</StatDescription>
                    </Stat>
                  </Skeleton>
                ))}
              </StatGroup>
              <Skeleton className="h-64 rounded-xl" />
            </>,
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
    employeeNames: names,
  });
  const inboxTotals = inboxCounts(inbox);
  const visibleInbox = inbox.filter((row) => inboxMatches(row, inboxFilter));
  const relative = (iso: string) => formatRelativeShort(iso, locale);
  const columnName = (status: OrgTicketStatus) => S.company.tickets.columns[status] ?? status;

  const stepAction = (step: FirstStep, current: boolean) => {
    const variant = current ? "default" : "outline";
    if (step === "ceo") return deskButton(variant);
    if (step === "hire") {
      return (
        <Button variant={variant} onClick={() => page("chart")}>
          {S.company.overview.goToChart}
        </Button>
      );
    }
    return (
      <Button variant={variant} onClick={() => page("calendar")}>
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

  // The organization's own warning and pause ratios, not fixed ones.
  const spendTone = budgetTone(
    spend.ratio ?? undefined,
    detail.settings.budgetWarnRatio,
    detail.settings.budgetPauseRatio,
  );
  const spendDetail =
    spend.budget === null
      ? S.company.noBudget
      : spend.remaining !== null && spend.remaining < 0
        ? S.company.overview.overBudget(formatOrgMoney(-spend.remaining, currency))
        : S.company.overview.budgetLeft(formatOrgMoney(spend.remaining ?? 0, currency));
  const reviewCount = board.segments.find((seg) => seg.status === "review")?.count ?? 0;

  return frame(
    <>
      {/* The dashboard block's stat row: each tile is its value and ONE caption line, the same
            size and on the same baseline in all four, quiet unless something waits on the
            reader (a paused budget, a blocked ticket, a run that did not fire on time, a budget
            near or past its cap), which is a warning word. The kit's StatGroup shares the row:
            four across, two by two where a column would get too narrow (a phone). */}
      <StatGroup columns={4}>
        <Stat variant="outline">
          <StatLabel>{S.company.overview.employees}</StatLabel>
          <StatAction>
            <JumpButton label={S.company.overview.openChart} onClick={() => page("chart")} />
          </StatAction>
          <StatValue className="tabular-nums">{counts.total}</StatValue>
          <StatDescription className={CAPTION_ROW}>
            {counts.paused > 0 ? (
              <Status status="warning" className={CAPTION}>
                {S.company.overview.pausedCount(counts.paused)}
              </Status>
            ) : (
              S.company.overview.employeesLine(counts.onDesk, counts.running)
            )}
          </StatDescription>
        </Stat>

        <Stat variant="outline">
          <StatLabel>{S.company.overview.board}</StatLabel>
          <StatAction>
            <JumpButton label={S.company.overview.openBoard} onClick={() => page("tickets")} />
          </StatAction>
          <StatValue className="tabular-nums">
            {board.open}
            <StatUnit>{S.company.overview.boardTotal(board.total)}</StatUnit>
          </StatValue>
          <StatDescription className={CAPTION_ROW}>
            {/* What is stuck opens the board filtered to it; otherwise what waits for review. */}
            {detail.blockedTickets > 0 ? (
              <Button
                variant="link"
                size="xs"
                className="flex h-auto min-h-0 w-fit p-0 font-normal"
                onClick={() => page("tickets", "?blocked=1")}
              >
                <Status status="warning" className={CAPTION}>
                  {S.company.overview.blockedCount(detail.blockedTickets)}
                </Status>
              </Button>
            ) : (
              S.company.overview.reviewCount(reviewCount)
            )}
          </StatDescription>
        </Stat>

        <Stat variant="outline">
          <StatLabel>{S.company.overview.today}</StatLabel>
          <StatAction>
            <JumpButton label={S.company.overview.openCalendar} onClick={() => page("calendar")} />
          </StatAction>
          <StatValue className="tabular-nums">{today.total}</StatValue>
          <StatDescription className={CAPTION_ROW}>
            {today.total === 0 ? (
              S.company.overview.todayEmpty
            ) : today.failed > 0 ? (
              <Status status="warning" className={CAPTION}>
                {S.company.overview.failedCount(today.failed)}
              </Status>
            ) : (
              S.company.overview.upcomingCount(today.upcoming)
            )}
          </StatDescription>
        </Stat>

        {/* Spend against the budget: the amount over the budget, and what is left, a warning
              word from 80% (at 100% the budget pauses its employees). */}
        <Stat variant="outline">
          <StatLabel>{S.company.overview.spend}</StatLabel>
          <StatAction>
            <JumpButton label={S.company.overview.openFinance} onClick={() => page("finance")} />
          </StatAction>
          <StatValue className="tabular-nums">
            {formatOrgMoney(spend.cost, currency, { compact: true })}
            {spend.budget !== null && (
              // In a narrow tile (two across on a phone) the budget would wrap the value onto
              // a second line; the caption's "left" carries it there.
              <StatUnit className="@max-[12.5rem]/stat:hidden">
                / {formatOrgMoney(spend.budget, currency, { compact: true })}
              </StatUnit>
            )}
          </StatValue>
          {/* One line like its neighbours': what is left. The bar of the budget used is the
                finance page's (one click away through the tile's arrow). */}
          <StatDescription className={CAPTION_ROW}>
            {spendTone === "danger" || spendTone === "attention" ? (
              <Status status="warning" className={CAPTION}>
                {spendDetail}
              </Status>
            ) : (
              spendDetail
            )}
          </StatDescription>
        </Stat>
      </StatGroup>

      {steps.fresh ? (
        <OrgSection
          title={S.company.overview.firstStepsTitle}
          info={S.company.overview.firstStepsInfo}
        >
          <Stepper orientation="vertical" value={FIRST_STEPS.indexOf(steps.next ?? "ceo")}>
            {FIRST_STEPS.map((step) => {
              const current = steps.next === step;
              return (
                <StepperItem
                  key={step}
                  status={steps.done[step] ? "complete" : current ? "current" : "upcoming"}
                >
                  <StepperIndicator />
                  <StepperContent className="items-start gap-2 pb-6">
                    <StepperTitle>{stepText[step].title}</StepperTitle>
                    <StepperDescription>{stepText[step].body}</StepperDescription>
                    {stepAction(step, current)}
                  </StepperContent>
                </StepperItem>
              );
            })}
          </Stepper>
        </OrgSection>
      ) : (
        <>
          {/* The inbox: everything that needs the reader, newest first. Each row opens the
                ticket or the channel it names. */}
          <OrgSection
            title={S.company.overview.inbox}
            info={S.company.overview.inboxInfo}
            count={inbox.length}
            action={
              <Segmented
                aria-label={S.company.overview.inbox}
                value={inboxFilter}
                onValueChange={(next) => setInboxFilter(next as InboxFilter)}
              >
                {INBOX_FILTERS.map((f) => (
                  <SegmentedItem key={f} value={f}>
                    {S.company.overview.inboxFilters[f]}
                    <span className="tabular-nums text-muted-foreground">{inboxTotals[f]}</span>
                  </SegmentedItem>
                ))}
              </Segmented>
            }
          >
            <div ref={inboxBox}>
              {visibleInbox.length === 0 ? (
                <OrgEmptyLine>{S.company.overview.inboxEmpty}</OrgEmptyLine>
              ) : (
                // The kit's hover fill for a list of rows that open something (a button-rendered
                // Item has none of its own).
                <GlideHighlight render={<ItemGroup className="gap-1" />}>
                  {visibleInbox.map((row) => {
                    const Icon = INBOX_ICON[row.category];
                    return (
                      <OverviewRow
                        key={row.key}
                        render={<button type="button" onClick={() => openInboxRow(row.target)} />}
                        media={<Icon />}
                        title={row.title}
                        at={row.time}
                        timeLabel={relative}
                        meta={
                          <>
                            <MetaLineItem>
                              {S.company.overview.inboxCategories[row.category]}
                            </MetaLineItem>
                            {row.detail !== undefined && <MetaLineItem>{row.detail}</MetaLineItem>}
                          </>
                        }
                      />
                    );
                  })}
                </GlideHighlight>
              )}
            </div>
          </OrgSection>

          <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-2">
            {/* Today's schedule, each instance marked with its outcome's state. */}
            <OrgSection title={S.company.overview.today} count={today.total}>
              {today.entries.length === 0 ? (
                <OrgEmptyLine>{S.company.overview.todayEmpty}</OrgEmptyLine>
              ) : (
                <div className="flex flex-col items-start gap-2">
                  <ItemGroup className="gap-1">
                    {today.entries.slice(0, TIMELINE_ROWS).map((entry) => (
                      <OverviewRow
                        key={entry.key}
                        media={<StatusIcon status={MARK_STATUS[entry.mark]} />}
                        title={entry.title}
                        at={entry.at === null ? null : new Date(entry.at).toISOString()}
                        timeLabel={(iso) => timeLabel(Date.parse(iso))}
                        meta={
                          <>
                            <MetaLineItem>
                              <PrincipalChip
                                principal={agentPrincipal(entry.agentId)}
                                names={names}
                                size={14}
                              />
                            </MetaLineItem>
                            <MetaLineItem>{markLabel(entry.mark)}</MetaLineItem>
                          </>
                        }
                      />
                    ))}
                  </ItemGroup>
                  {today.entries.length > TIMELINE_ROWS && (
                    <Button variant="link" size="xs" onClick={() => page("calendar")}>
                      {S.company.overview.timelineMore(today.entries.length - TIMELINE_ROWS)}
                    </Button>
                  )}
                </div>
              )}
            </OrgSection>

            {/* Budget alerts: who was warned or paused, and when. */}
            <OrgSection title={S.company.overview.alerts} count={detail.alerts.length}>
              {detail.alerts.length === 0 ? (
                <OrgEmptyLine>{S.company.overview.alertsEmpty}</OrgEmptyLine>
              ) : (
                <ItemGroup className="gap-1">
                  {detail.alerts.map((a) => (
                    <OverviewRow
                      key={`${a.agentId}/${a.period}`}
                      media={<EmployeeAvatar id={a.agentId} size={16} className="rounded" />}
                      title={principalLabel(agentPrincipal(a.agentId), names)}
                      at={a.pausedAt ?? a.warnedAt ?? null}
                      timeLabel={relative}
                      meta={
                        // The tone is the mark's ink; the word keeps the line's muted ink
                        // (the warning tone is a fill, not a text colour, on a light page).
                        // flex: an inline Status sits on the line's baseline and grows the
                        // meta line by its strut (16 -> 18.8px).
                        <MetaLineItem>
                          <Status status="warning" className="flex text-xs">
                            {a.pausedAt !== undefined
                              ? S.company.finance.paused
                              : S.company.finance.warned}
                          </Status>
                        </MetaLineItem>
                      }
                    />
                  ))}
                </ItemGroup>
              )}
            </OrgSection>
          </div>
        </>
      )}
    </>,
    error !== null && (
      <ErrorLine
        message={S.company.overview.refreshFailed}
        detail={error}
        onRetry={() => void load()}
      />
    ),
    // While the first steps are on screen their step 1 IS this button.
    !steps.fresh,
  );
}
