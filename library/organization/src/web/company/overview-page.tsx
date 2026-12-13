/**
 * The organization's overview, the kit's dashboard block: a PageHeader naming the organization
 * (its status badge and "?", a MetaLine of who made it, how many work there and the period, the
 * CEO's desk as the page action), the mission in a Card with ClampedText, a row of four Stat
 * readings — employees, the board (a UsageBar of its columns, each column a count that opens
 * the board filtered to it), today's schedule, and the period's spend against its budget (a Stat
 * with a Progress, a warning mark from 80%) — then the inbox (an ItemGroup whose rows open the
 * ticket or the channel they name, filtered with a ToggleGroup), today's Timeline and the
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
import { useCallback, useEffect, useState, type ReactNode } from "react";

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
  InfoPopover,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  MetaLine,
  MetaLineItem,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderTitle,
  Progress,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatUnit,
  StatValue,
  Status,
  StatusDot,
  StatusIcon,
  StatusLabel,
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  Timeline,
  TimelineContent,
  TimelineDescription,
  TimelineHeader,
  TimelineIndicator,
  TimelineItem,
  TimelineTime,
  TimelineTitle,
  ToggleGroup,
  ToggleGroupItem,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  UsageBar,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { HashIcon, SquareKanbanIcon, type LucideIcon } from "lucide-react";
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

import { OrgPage, OrgPageSkeleton, PageFrame, OrgEmptyLine, useOrg } from "./org-layout";
import {
  ErrorLine,
  JumpButton,
  OrgStatusPill,
  PrincipalChip,
  principalLabel,
  spendLabel,
} from "./shared";
import { EmployeeAvatar, FACE_PX } from "./employee-avatar";
import { budgetTone } from "./finance-tree";
import { agentPrincipal } from "./principals";
import { liveEmployeeStates } from "./org-sessions";
import { timeLabel } from "./calendar-geom";
import {
  FIRST_STEPS,
  INBOX_FILTERS,
  TIMELINE_TONE,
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

/** The app's tones as the kit's run states: the kit's Status draws each mark and its colour. */
const TONE_STATUS: Record<Tone, RunStatus> = {
  busy: "running",
  attention: "warning",
  success: "success",
  link: "running",
  danger: "error",
  muted: "idle",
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

/** A board column as a run state, for its dot and its share of the board's bar. */
const COLUMN_STATUS: Record<OrgTicketStatus, RunStatus> = {
  proposed: "idle",
  in_progress: "running",
  review: "pending",
  done: "success",
  rejected: "error",
};

/** The same states as the UsageBar's part colours (the kit's StatusDot fills). */
const STATUS_COLOR: Record<RunStatus, string> = {
  idle: "var(--muted-foreground)",
  stopped: "var(--muted-foreground)",
  running: "var(--info)",
  pending: "var(--warning)",
  warning: "var(--warning)",
  success: "var(--success)",
  error: "var(--destructive)",
};

/** The label of a timeline mark: the calendar's own outcome names, plus "upcoming". */
function markLabel(mark: TimelineMark): string {
  return mark === "upcoming"
    ? S.company.overview.upcoming
    : (S.company.calendarOutcomes[mark] ?? mark);
}

/** A count on a Stat's detail line: the state's dot, its word and the number. */
function StatusCount({
  status,
  label,
  value,
}: {
  status: RunStatus;
  label: string;
  value: number;
}) {
  return (
    <Status variant="dot" status={status}>
      <StatusDot />
      <StatusLabel>
        {label} <span className="font-medium tabular-nums text-foreground">{value}</span>
      </StatusLabel>
    </Status>
  );
}

/** A section of the page: its title with the count and the "?", and a control at the rule's end. */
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

  const info = S.company.overview.info;

  if (detail === null || chart === null) {
    return (
      <OrgPage title={org?.name ?? S.nav.org.overview} info={info}>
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
  const columnName = (status: OrgTicketStatus) => S.company.tickets.columns[status] ?? status;

  const deskButton = (variant: "default" | "outline") => (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant={variant} disabled={openingDesk} onClick={() => void openCeoDesk()}>
            {openingDesk ? S.company.openingDesk : S.company.overview.openCeoDesk}
          </Button>
        }
      />
      <TooltipContent>{`${ceoName} · ${S.company.openDesk}`}</TooltipContent>
    </Tooltip>
  );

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

  const spendTone = budgetTone(spend.ratio ?? undefined);
  const spendDetail =
    spend.budget === null
      ? S.company.noBudget
      : spend.remaining !== null && spend.remaining < 0
        ? S.company.overview.overBudget(formatMoney(-spend.remaining, currency))
        : S.company.overview.budgetLeft(formatMoney(spend.remaining ?? 0, currency));
  const spendStatement = spendLabel(
    spend.cost,
    currency,
    spend.budget ?? undefined,
    spend.ratio ?? undefined,
  );
  const boardSegments = board.segments.filter((seg) => seg.count > 0);

  return (
    <PageFrame>
      {/* The organization is what this page is about: its name is the page's title, with its
          state and its "?"; the facts under it are one MetaLine. */}
      <PageHeader className="mb-6 gap-3">
        <PageHeaderContent>
          <PageHeaderTitle className="gap-2">
            {detail.name}
            <InfoPopover subject={S.nav.org.overview}>{info}</InfoPopover>
            <OrgStatusPill org={detail} />
          </PageHeaderTitle>
          {/* The MetaLine is a block of its own, so it sits under the title directly: inside
              PageHeaderDescription (a <p>) it would be a <div> in a <p>. */}
          <MetaLine className="mt-1">
            <MetaLineItem>{S.company.overview.createdBy(detail.createdBy)}</MetaLineItem>
            <MetaLineItem>{S.company.overview.employeesCount(counts.total)}</MetaLineItem>
            <MetaLineItem>{S.company.overview.period(detail.spend.period)}</MetaLineItem>
          </MetaLine>
        </PageHeaderContent>
        {/* While the first steps are on screen their step 1 IS this button. */}
        {!steps.fresh && <PageHeaderActions>{deskButton("outline")}</PageHeaderActions>}
      </PageHeader>

      <div className="@container flex flex-col gap-6">
        {error !== null && (
          <ErrorLine
            message={S.company.overview.refreshFailed}
            detail={error}
            onRetry={() => void load()}
          />
        )}

        {detail.mission.trim() !== "" && (
          <Card size="sm">
            <CardHeader>
              <CardTitle>{S.company.overview.mission}</CardTitle>
            </CardHeader>
            <CardContent>
              <ClampedText lines={2}>
                <ClampedTextContent className="whitespace-pre-line text-muted-foreground">
                  {detail.mission}
                </ClampedTextContent>
                <ClampedTextTrigger />
              </ClampedText>
            </CardContent>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-4 @xl:grid-cols-2 @5xl:grid-cols-4">
          <Stat variant="outline">
            <StatLabel>{S.company.overview.employees}</StatLabel>
            <StatAction>
              <JumpButton label={S.company.overview.openChart} onClick={() => page("chart")} />
            </StatAction>
            <StatValue className="tabular-nums">{counts.total}</StatValue>
            <StatDescription className="flex flex-wrap gap-x-3 gap-y-1">
              <StatusCount
                status="success"
                label={S.company.overview.onDesk}
                value={counts.onDesk}
              />
              <StatusCount
                status="running"
                label={S.company.overview.running}
                value={counts.running}
              />
              <StatusCount
                status="warning"
                label={S.company.overview.paused}
                value={counts.paused}
              />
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
            <StatDescription className="flex flex-col gap-2">
              {boardSegments.length > 0 && (
                <UsageBar
                  size="sm"
                  label={`${S.company.overview.openTickets} ${board.open}`}
                  items={boardSegments.map((seg) => ({
                    key: seg.status,
                    label: columnName(seg.status),
                    value: seg.count,
                    color: STATUS_COLOR[COLUMN_STATUS[seg.status]],
                  }))}
                />
              )}
              {/* Each count opens the board filtered to what it counts. */}
              <span className="-ms-2 flex flex-wrap">
                {board.segments.map((seg) => (
                  <Tooltip key={seg.status}>
                    <TooltipTrigger
                      render={
                        <Button
                          variant="ghost"
                          size="xs"
                          onClick={() => page("tickets", `?column=${seg.status}`)}
                        >
                          <StatusCount
                            status={COLUMN_STATUS[seg.status]}
                            label={columnName(seg.status)}
                            value={seg.count}
                          />
                        </Button>
                      }
                    />
                    <TooltipContent>
                      {S.company.overview.openColumn(columnName(seg.status))}
                    </TooltipContent>
                  </Tooltip>
                ))}
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        variant="ghost"
                        size="xs"
                        onClick={() => page("tickets", "?blocked=1")}
                      >
                        <StatusCount
                          status={detail.blockedTickets > 0 ? "warning" : "idle"}
                          label={S.company.overview.blocked}
                          value={detail.blockedTickets}
                        />
                      </Button>
                    }
                  />
                  <TooltipContent>
                    {S.company.overview.openColumn(S.company.overview.blocked)}
                  </TooltipContent>
                </Tooltip>
              </span>
            </StatDescription>
          </Stat>

          <Stat variant="outline">
            <StatLabel>{S.company.overview.today}</StatLabel>
            <StatAction>
              <JumpButton
                label={S.company.overview.openCalendar}
                onClick={() => page("calendar")}
              />
            </StatAction>
            <StatValue className="tabular-nums">{today.total}</StatValue>
            <StatDescription className="flex flex-wrap gap-x-3 gap-y-1">
              {today.total === 0 ? (
                S.company.overview.todayEmpty
              ) : (
                <>
                  {today.fired > 0 && (
                    <StatusCount status="success" label={markLabel("fired")} value={today.fired} />
                  )}
                  {today.queued > 0 && (
                    <StatusCount
                      status="pending"
                      label={markLabel("queued")}
                      value={today.queued}
                    />
                  )}
                  {today.failed > 0 && (
                    <StatusCount
                      status="error"
                      label={S.company.overview.failed}
                      value={today.failed}
                    />
                  )}
                  {today.paused > 0 && (
                    <StatusCount
                      status="stopped"
                      label={markLabel("paused")}
                      value={today.paused}
                    />
                  )}
                  <StatusCount
                    status="idle"
                    label={S.company.overview.upcoming}
                    value={today.upcoming}
                  />
                </>
              )}
            </StatDescription>
          </Stat>

          {/* Spend against the budget: the amount, a Progress of the budget used, and what is
              left — marked as a warning from 80% and an error past the budget. */}
          <Stat variant="outline">
            <StatLabel>{S.company.overview.spend}</StatLabel>
            <StatAction>
              <JumpButton label={S.company.overview.openFinance} onClick={() => page("finance")} />
            </StatAction>
            <StatValue className="tabular-nums">
              {formatMoney(spend.cost, currency)}
              {spend.budget !== null && (
                <StatUnit>/ {formatMoney(spend.budget, currency)}</StatUnit>
              )}
            </StatValue>
            <StatDescription className="flex flex-col gap-2">
              {spend.budget !== null && (
                <Progress
                  value={Math.round(Math.min(1, Math.max(0, spend.ratio ?? 0)) * 100)}
                  aria-label={spendStatement}
                />
              )}
              {spendTone === "danger" || spendTone === "attention" ? (
                <Status status={spendTone === "danger" ? "error" : "warning"}>{spendDetail}</Status>
              ) : (
                <span>{spendDetail}</span>
              )}
            </StatDescription>
          </Stat>
        </div>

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
                <ToggleGroup
                  variant="outline"
                  size="sm"
                  spacing={0}
                  aria-label={S.company.overview.inbox}
                  value={[inboxFilter]}
                  onValueChange={(v: unknown[]) => {
                    const next = v[0];
                    if (typeof next === "string") setInboxFilter(next as InboxFilter);
                  }}
                >
                  {INBOX_FILTERS.map((f) => (
                    <ToggleGroupItem key={f} value={f}>
                      {S.company.overview.inboxFilters[f]}
                      <span className="tabular-nums text-muted-foreground">{inboxTotals[f]}</span>
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              }
            >
              {visibleInbox.length === 0 ? (
                <OrgEmptyLine>{S.company.overview.inboxEmpty}</OrgEmptyLine>
              ) : (
                <ItemGroup className="gap-1">
                  {visibleInbox.map((row) => {
                    const Icon = INBOX_ICON[row.category];
                    return (
                      <Item
                        key={row.key}
                        size="sm"
                        // kit-native: an Item renders as its row's button, the kit's link row
                        render={<button type="button" onClick={() => openInboxRow(row.target)} />}
                      >
                        <ItemMedia variant="icon">
                          <Icon />
                        </ItemMedia>
                        <ItemContent>
                          <ItemTitle className="w-full">
                            <StatusDot status={TONE_STATUS[row.tone]} />
                            <span className="min-w-0 truncate">{row.title}</span>
                          </ItemTitle>
                          <MetaLine className="text-xs text-muted-foreground">
                            <MetaLineItem>
                              {S.company.overview.inboxCategories[row.category]}
                            </MetaLineItem>
                            {row.detail !== undefined && <MetaLineItem>{row.detail}</MetaLineItem>}
                          </MetaLine>
                        </ItemContent>
                        <ItemActions className="text-xs tabular-nums text-muted-foreground">
                          {row.time === null ? (
                            "—"
                          ) : (
                            <Tooltip>
                              <TooltipTrigger
                                render={
                                  <time dateTime={new Date(row.time).toISOString()}>
                                    {formatRelativeShort(row.time, locale)}
                                  </time>
                                }
                              />
                              <TooltipContent>{formatDateTime(row.time)}</TooltipContent>
                            </Tooltip>
                          )}
                        </ItemActions>
                      </Item>
                    );
                  })}
                </ItemGroup>
              )}
            </OrgSection>

            <div className="grid grid-cols-1 gap-6 @3xl:grid-cols-2">
              {/* Today's schedule, each instance marked with its outcome's state. */}
              <OrgSection title={S.company.overview.today} count={today.total}>
                {today.entries.length === 0 ? (
                  <OrgEmptyLine>{S.company.overview.todayEmpty}</OrgEmptyLine>
                ) : (
                  <div className="flex flex-col items-start gap-2">
                    <Timeline className="w-full">
                      {today.entries.slice(0, TIMELINE_ROWS).map((entry) => (
                        <TimelineItem key={entry.key}>
                          <TimelineIndicator>
                            <StatusIcon status={MARK_STATUS[entry.mark]} />
                          </TimelineIndicator>
                          <TimelineContent>
                            <TimelineHeader>
                              <TimelineTitle className="min-w-0 truncate">
                                {entry.title}
                              </TimelineTitle>
                              {entry.at !== null && (
                                <TimelineTime dateTime={new Date(entry.at).toISOString()}>
                                  {timeLabel(entry.at)}
                                </TimelineTime>
                              )}
                            </TimelineHeader>
                            <TimelineDescription className="flex flex-wrap items-center gap-x-3 gap-y-1">
                              <PrincipalChip
                                principal={agentPrincipal(entry.agentId)}
                                names={names}
                              />
                              <Status status={TONE_STATUS[TIMELINE_TONE[entry.mark]]} variant="dot">
                                {markLabel(entry.mark)}
                              </Status>
                            </TimelineDescription>
                          </TimelineContent>
                        </TimelineItem>
                      ))}
                    </Timeline>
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
                      <Item key={`${a.agentId}/${a.period}`} size="sm">
                        <ItemMedia>
                          <EmployeeAvatar id={a.agentId} size={FACE_PX.row} />
                        </ItemMedia>
                        <ItemContent>
                          <ItemTitle>{principalLabel(agentPrincipal(a.agentId), names)}</ItemTitle>
                          <ItemDescription>
                            {formatRelativeShort(a.pausedAt ?? a.warnedAt ?? "", locale)}
                          </ItemDescription>
                        </ItemContent>
                        <ItemActions>
                          {a.pausedAt !== undefined ? (
                            <Badge variant="destructive">{S.company.finance.paused}</Badge>
                          ) : (
                            <Badge variant="warning">{S.company.finance.warned}</Badge>
                          )}
                        </ItemActions>
                      </Item>
                    ))}
                  </ItemGroup>
                )}
              </OrgSection>
            </div>
          </>
        )}
      </div>
    </PageFrame>
  );
}
