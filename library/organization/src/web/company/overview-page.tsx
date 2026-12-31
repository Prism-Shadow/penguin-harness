/**
 * The organization's overview: under the page's title the mission as a quiet line, who created the
 * organization and the period the figures count; one line of figures that each open the page they
 * count, a budget that is near its end or used up, then what waits for the reader (what names them,
 * what is stuck), today's schedule and what was finished this period. What there is nothing of is
 * left out.
 *
 * A ticket opens as the detail dialog over this page; what was said in a channel opens the
 * channel.
 * A brand-new organization (nobody hired, empty board) gets the three first steps as a Stepper
 * in place of figures and sections, and the header then drops its "open the CEO's desk" button: the
 * first step is that same call to action, and one screen carries a control once.
 *
 * Loading discipline: the skeleton shows only until the first response or the first error;
 * a failed refresh keeps what was last read on screen under one error Alert with its retry.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { Link as RouterLink, useNavigate } from "react-router";
import type {
  OrgChartResponse,
  OrgTicketStatus,
  OrganizationDetail,
} from "@prismshadow/penguin-library-organization/types";
import {
  Button,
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
  ItemButton,
  ItemContent,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Link,
  MetaLine,
  MetaLineItem,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Skeleton,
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
import { ErrorLine, OrgStatusPill, PrincipalChip, principalLabel } from "./shared";
import { BudgetAlert } from "./budget-alert";
import { groupAlerts } from "./finance-tree";
import { agentPrincipal } from "./principals";
import { liveEmployeeStates } from "./org-sessions";
import { timeLabel } from "./calendar-geom";
import {
  FIRST_STEPS,
  boardSummary,
  employeeCounts,
  firstSteps,
  inboxRows,
  todayEntries,
  type FirstStep,
  type InboxCategory,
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
 * The one row the overview's three lists share (what waits, today's schedule, what is finished): a
 * mark, the title with its time at the line's end, and a quiet MetaLine under it. A row that opens
 * something is an ItemButton and sits in a GlideHighlight, which gives it the hover fill.
 */
function OverviewRow({
  media,
  title,
  at,
  timeLabel: label,
  meta,
  onClick,
}: {
  media: ReactNode;
  title: string;
  at: string | null;
  timeLabel: (iso: string) => string;
  meta: ReactNode;
  onClick?: () => void;
}) {
  const row = (
    <>
      <ItemMedia variant="icon">{media}</ItemMedia>
      <ItemContent>
        <ItemTitle className="w-full">
          {title}
          <RowTime at={at} label={label} />
        </ItemTitle>
        <MetaLine className="text-xs text-muted-foreground">{meta}</MetaLine>
      </ItemContent>
    </>
  );
  return onClick === undefined ? (
    <Item size="sm">{row}</Item>
  ) : (
    <ItemButton size="sm" onClick={onClick}>
      {row}
    </ItemButton>
  );
}

function OrgSection({
  title,
  info,
  children,
}: {
  title: string;
  info?: string;
  children: ReactNode;
}) {
  return (
    <Section>
      <SectionHeader>
        <SectionTitle>
          {title}
          {info !== undefined && <InfoPopover subject={title}>{info}</InfoPopover>}
        </SectionTitle>
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
  );
}

/** One figure of the line under the mission: a link to the page it counts, which its hint names. */
function Figure({
  to,
  page,
  children,
}: {
  to: string;
  /** The page's name, as the sidebar writes it. */
  page: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            variant="standalone"
            className="text-muted-foreground tabular-nums hover:text-foreground"
            render={<RouterLink to={to} />}
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{S.company.overview.opens(page)}</TooltipContent>
    </Tooltip>
  );
}

/** The figures' line. It wraps between two of them. */
function Figures({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">{children}</div>;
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
    <ClampedText lines={2}>
      <ClampedTextContent className="whitespace-pre-line text-pretty text-muted-foreground">
        {known.mission}
      </ClampedTextContent>
      <ClampedTextTrigger />
    </ClampedText>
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
      <div ref={box} tabIndex={-1} className="flex flex-col gap-6 outline-none">
        {above}
        {known !== null && (
          <div className="flex flex-col gap-2">
            {mission}
            <MetaLine className="text-xs text-muted-foreground">
              <MetaLineItem>{S.company.overview.createdBy(known.createdBy)}</MetaLineItem>
              <MetaLineItem>{S.company.overview.period(known.spend.period)}</MetaLineItem>
            </MetaLine>
          </div>
        )}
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
              <Skeleton className="w-fit">
                <Figures>
                  <span>{S.company.overview.employeesCount(known.employeeCount)}</span>
                  <span>{S.company.overview.ticketsCount(known.openTickets)}</span>
                  <span>{S.company.overview.todayCount(0)}</span>
                </Figures>
              </Skeleton>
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
  const today = todayEntries(detail.today);
  const { spend } = detail;
  // A budget of nothing is none.
  const spendLimit = spend.budget === 0 ? undefined : spend.budget;
  const left = spendLimit === undefined ? undefined : spendLimit - spend.cost;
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
  const waiting = inbox.filter((row) => row.category !== "done");
  const finished = inbox.filter((row) => row.category === "done");
  const relative = (iso: string) => formatRelativeShort(iso, locale);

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

  const alerts = groupAlerts(detail.alerts);
  const rowsOf = (rows: readonly InboxRow[]) => (
    <GlideHighlight render={<ItemGroup flush className="gap-1" />}>
      {rows.map((row) => {
        const Icon = INBOX_ICON[row.category];
        return (
          <OverviewRow
            key={row.key}
            onClick={() => openInboxRow(row.target)}
            media={<Icon />}
            title={row.title}
            at={row.time}
            timeLabel={relative}
            meta={
              <>
                {row.category !== "done" && (
                  <MetaLineItem>{S.company.overview.inboxCategories[row.category]}</MetaLineItem>
                )}
                {row.detail !== undefined && <MetaLineItem>{row.detail}</MetaLineItem>}
              </>
            }
          />
        );
      })}
    </GlideHighlight>
  );

  return frame(
    <>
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
          <Figures>
            <Figure to={orgPagePath(projectId, orgId, "chart")} page={S.nav.org.chart}>
              {S.company.overview.employeesCount(counts.total, counts.running)}
            </Figure>
            <Figure to={orgPagePath(projectId, orgId, "tickets")} page={S.nav.org.tickets}>
              {S.company.overview.ticketsCount(board.open)}
            </Figure>
            <Figure to={orgPagePath(projectId, orgId, "calendar")} page={S.nav.org.calendar}>
              {S.company.overview.todayCount(today.length)}
            </Figure>
            {(spend.cost > 0 || left !== undefined) && (
              <Figure to={orgPagePath(projectId, orgId, "finance")} page={S.nav.org.finance}>
                {S.company.overview.spent(
                  formatOrgMoney(spend.cost, currency),
                  spendLimit === undefined ? undefined : formatOrgMoney(spendLimit, currency),
                )}
                {left !== undefined &&
                  ` · ${(left < 0 ? S.company.overview.overBudget : S.company.overview.budgetLeft)(
                    formatOrgMoney(Math.abs(left), currency),
                  )}`}
              </Figure>
            )}
          </Figures>
          <BudgetAlert paused alerts={alerts.paused} names={names} />
          <BudgetAlert alerts={alerts.warned} names={names} />

          <OrgSection title={S.company.overview.inbox} info={S.company.overview.inboxInfo}>
            {waiting.length === 0 ? (
              <OrgEmptyLine>{S.company.overview.inboxEmpty}</OrgEmptyLine>
            ) : (
              rowsOf(waiting)
            )}
          </OrgSection>

          {today.length > 0 && (
            <OrgSection title={S.company.overview.today}>
              <div className="flex flex-col items-start gap-2">
                <ItemGroup flush className="gap-1">
                  {today.slice(0, TIMELINE_ROWS).map((entry) => (
                    <OverviewRow
                      key={entry.key}
                      media={
                        <StatusIcon
                          status={MARK_STATUS[entry.mark]}
                          aria-label={markLabel(entry.mark)}
                        />
                      }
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
                          {/* What is still to come says so by its time. */}
                          {entry.mark !== "upcoming" && (
                            <MetaLineItem>{markLabel(entry.mark)}</MetaLineItem>
                          )}
                        </>
                      }
                    />
                  ))}
                </ItemGroup>
                {today.length > TIMELINE_ROWS && (
                  <Button variant="link" size="xs" onClick={() => page("calendar")}>
                    {S.company.overview.timelineMore(today.length - TIMELINE_ROWS)}
                  </Button>
                )}
              </div>
            </OrgSection>
          )}

          {finished.length > 0 && (
            <OrgSection title={S.company.overview.finished}>{rowsOf(finished)}</OrgSection>
          )}
        </>
      )}
    </>,
    error !== null && (
      <ErrorLine message={S.readFailed.stale} detail={error} onRetry={() => void load()} />
    ),
    // While the first steps are on screen their step 1 IS this button.
    !steps.fresh,
  );
}
