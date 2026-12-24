/**
 * Finance: budgets and spend for one period, laid out as the kit's dashboard block. The page
 * header carries the period switch (this period or the previous one, `?period=yyyy-mm`). Under
 * it a row of kit Stats: the period's spend against the CEO's budget, drawn as a Progress with
 * the percent beside it, the head count, and the alerts. The trend chart follows in its own Card,
 * then two Cards with kit Tables — spend by employee along the reporting line (cumulative spend
 * against budget as a Progress per row, the budget edited in place in an InputGroup, typed in
 * the reader's currency and written to the employee in USD) and spend by ticket, rolled up along
 * parent tickets and opening on the roots alone, each title opening the ticket's dialog over
 * this page. The period's warnings and pauses close the page as an ItemGroup per state.
 *
 * Colour follows the Cost and usage pattern: the bars stay quiet, and a budget near or over its
 * limit is marked by a warning or error status beside the amount, not by a coloured bar.
 *
 * Loading discipline: the skeleton stands only until the first response; a failed first fetch
 * is an error with a retry; a failed refetch keeps the last good data on screen and says so in
 * a strip above it. Two joins decorate the rows and are fetched best effort, so neither can hold
 * the page: the employees' live states come from the org chart, the ticket owners from the board.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useSearchParams } from "react-router";
import type {
  OrgBudgetAlert,
  OrgChartResponse,
  OrgFinanceResponse,
} from "@prismshadow/penguin-library-organization/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  InfoPopover,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemMedia,
  ItemTitle,
  Progress,
  Segmented,
  SegmentedItem,
  Stat,
  StatGroup,
  StatAction,
  StatDescription,
  StatLabel,
  StatValue,
  Status,
  StatusIcon,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Tooltip,
  TooltipContent,
  TooltipTrigger,
  toast,
  useFieldReturnFocus,
  type RunStatus,
} from "@prismshadow/penguin-kit";
import { CheckIcon, ChevronRightIcon, PencilIcon, XIcon } from "lucide-react";
import { guardLeave, useUnsavedChanges } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  formatDateTime,
  formatPercent,
  useDocumentTitle,
  useLiveSessionStatuses,
  orgKey,
  type Tone,
  useTheme,
  type Currency,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { TrendChart } from "@prismshadow/penguin-library-observability/web";

import { useCompany } from "./company-state";
import { liveEmployeeStates } from "./org-sessions";

import { EmployeeAvatar } from "./employee-avatar";

import { OrgPage, OrgPageSkeleton, useOrg } from "./org-layout";
import { ErrorLine, StoredUsdNote, TicketStatusBadge, TitleButton, principalLabel } from "./shared";
import {
  formatOrgMoney,
  fromStoredUsd,
  isBudgetText,
  toStoredUsd,
  unitLabel,
} from "./budget-input";
import {
  dailyBreaks,
  financeBudgetTone,
  financeKpis,
  financeSeries,
  groupAlerts,
  shiftPeriod,
  spendRowTooltip,
  spendStateMarks,
  spendTreeRows,
  ticketRowTooltip,
  ticketTreeRows,
  visibleLedgerRows,
  type BudgetTone,
  type SpendStateKey,
} from "./finance-tree";

/** The tree's indentation step per reporting depth. */
const INDENT_PX = 16;

/**
 * A state's mark, in the kit's run states: a running employee is quiet (running), one at its
 * desk idle, a warning waits on a person, a pause has failed the run.
 */
const TONE_STATUS: Record<Tone, RunStatus> = {
  busy: "running",
  muted: "idle",
  link: "pending",
  success: "idle",
  attention: "warning",
  danger: "error",
};

/** What a state mark says: an employee's live state, or what its budget has done to it. */
function stateMarkLabel(key: SpendStateKey): string {
  if (key === "paused") return S.company.finance.paused;
  if (key === "warned") return S.company.finance.warned;
  return S.company.employeeStates[key] ?? key;
}

/**
 * Spend against a budget, the Cost and usage pattern's way: a quiet Progress, and from the
 * organization's warning ratio a warning (from its pause ratio an error) beside the amount. Nothing is drawn as a percent without a
 * budget. `label` is the full statement, the bar's accessible name and its hint.
 */
function SpendBar({ ratio, label }: { ratio?: number; label: string }) {
  const value = ratio === undefined ? 0 : Math.min(100, Math.max(0, ratio * 100));
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Progress value={Math.round(value)} aria-label={label} className="w-full min-w-0" />
        }
      />
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** The mark beside an amount near or over its budget; nothing below 80%. */
function BudgetMark({ tone }: { tone: BudgetTone }) {
  if (tone === "attention") {
    return (
      <StatusIcon status="warning" aria-label={S.company.finance.warned} className="size-3.5" />
    );
  }
  if (tone === "danger") {
    return (
      <StatusIcon status="warning" aria-label={S.company.finance.paused} className="size-3.5" />
    );
  }
  return null;
}

/** A dashboard panel: a kit Card titled as an h2, with its "?" as the card's action. */
function FinanceCard({
  title,
  info,
  children,
  className,
}: {
  title: string;
  info?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <Card className={className}>
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="flex items-center gap-1.5">
          {title}
          {info !== undefined && <InfoPopover subject={title}>{info}</InfoPopover>}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/**
 * The budget column: the button's pencil ends flush with the cell's content edge (its end padding
 * is pulled out by exactly the cell's p-2, so the box ends at the cell's edge and never overflows
 * the table), and the header ends one pencil and one gap before that, over the figures. Not capped
 * at the cell's content width (the Button's max-w-full): the pull reaches into the padding, and a
 * capped button squeezes its pencil past that edge where the auto-layout column runs narrow.
 */
const BUDGET_BUTTON = "-me-2 max-w-none gap-1.5 ps-2.5 pe-2 tabular-nums [&_svg]:size-3.5";
const BUDGET_HEAD = "me-5";

/** An open budget editor's typing: what opening another row's editor asks about. */
const BUDGET_EDIT_SCOPE = "finance-budget";

/**
 * The budget cell while it is being typed: an InputGroup in the reader's own currency, the unit
 * and the save and cancel buttons inside it, and under it what empty means. Enter and the check
 * save, Escape and the cross cancel; focus leaving the box writes nothing. While the box holds a
 * value other than the stored one it counts as unsaved, so leaving the page (or opening another
 * row's editor) asks first. What goes out is USD, which is what the chart file holds, and a box
 * in another currency says so under itself. Exported for test/budget-editor.test.ts, which
 * renders it on its own.
 */
export function BudgetEditor({
  initial,
  name,
  currency,
  busy,
  onSave,
  onCancel,
}: {
  /** The stored budget in USD; undefined is unbounded. */
  initial: number | undefined;
  name: string;
  currency: Currency;
  busy: boolean;
  /** The new budget in USD, or null for unbounded. */
  onSave: (value: number | null) => void;
  onCancel: () => void;
}) {
  const stored = fromStoredUsd(initial, currency);
  const [text, setText] = useState(stored);
  useFieldReturnFocus();
  useUnsavedChanges(text.trim() !== stored.trim(), {
    scope: BUDGET_EDIT_SCOPE,
    discard: onCancel,
  });
  const commit = () => {
    if (!isBudgetText(text)) {
      toast.error(S.company.chart.budgetHint);
      return;
    }
    onSave(toStoredUsd(text, currency));
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <InputGroup className="w-56">
        <InputGroupInput
          autoFocus
          // Text with the decimal keypad, not `type="number"`: no browser spinner in the box.
          inputMode="decimal"
          value={text}
          placeholder={S.company.finance.budgetPlaceholder}
          aria-label={S.company.finance.editBudgetOf(name)}
          disabled={busy}
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          className="text-end tabular-nums"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              // The box's own Escape: it cancels the edit and goes no further.
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
        />
        <InputGroupAddon align="inline-end">
          <InputGroupText>{unitLabel(currency, S)}</InputGroupText>
          <Tooltip>
            <TooltipTrigger
              render={
                <InputGroupButton
                  size="icon-xs"
                  aria-label={S.company.finance.saveBudget}
                  disabled={busy}
                  onClick={commit}
                >
                  <CheckIcon />
                </InputGroupButton>
              }
            />
            <TooltipContent>{S.company.finance.saveBudget}</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger
              render={
                <InputGroupButton
                  size="icon-xs"
                  aria-label={S.company.finance.cancelEdit}
                  onClick={onCancel}
                >
                  <XIcon />
                </InputGroupButton>
              }
            />
            <TooltipContent>{S.company.finance.cancelEdit}</TooltipContent>
          </Tooltip>
        </InputGroupAddon>
      </InputGroup>
      <p className="text-xs text-muted-foreground">{S.company.finance.budgetEmptyHint}</p>
      <StoredUsdNote usd={toStoredUsd(text, currency)} currency={currency} />
    </div>
  );
}

/** One state's alerts, as the status-page block lists incidents: a status heading, then the employees. */
function AlertGroup({
  title,
  paused,
  alerts,
  names,
}: {
  title: string;
  /** Paused (the budget stopped the employee) or warned (past 80%): one warning hue, two words. */
  paused: boolean;
  alerts: readonly OrgBudgetAlert[];
  names: ReadonlyMap<string, string>;
}) {
  if (alerts.length === 0) return null;
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="flex items-center gap-2 text-sm font-medium">
        <Status status="warning" variant="dot">
          {title}
        </Status>
        <Badge variant="secondary" className="tabular-nums">
          {alerts.length}
        </Badge>
      </h3>
      <ItemGroup>
        {alerts.map((a) => {
          const at = paused ? a.pausedAt : a.warnedAt;
          const when = at === undefined ? "" : formatDateTime(at);
          return (
            <Item key={`${a.agentId}/${a.period}`} size="sm" className="px-0">
              <ItemMedia>
                <EmployeeAvatar id={a.agentId} size={24} className="rounded-md" />
              </ItemMedia>
              <ItemContent>
                <ItemTitle>{names.get(a.agentId) ?? a.agentId}</ItemTitle>
                <ItemDescription>
                  {paused ? S.company.finance.pausedAt(when) : S.company.finance.warnedAt(when)}
                </ItemDescription>
              </ItemContent>
            </Item>
          );
        })}
      </ItemGroup>
    </section>
  );
}

export function FinancePage() {
  const { projectId, orgId, org } = useOrg();
  const company = useCompany();
  const { currency } = useTheme();
  const [params, setParams] = useSearchParams();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.finance}` : S.nav.org.finance);
  const [data, setData] = useState<OrgFinanceResponse | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  /** Ticket owners, joined from the board (best effort: the finance rows carry none). */
  const [owners, setOwners] = useState<ReadonlyMap<string, string>>(new Map());
  /** The org chart's employees (best effort, for the state column). */
  const [chartEmployees, setChartEmployees] = useState<OrgChartResponse["employees"]>([]);
  /**
   * Live employee states: the chart's snapshot corrected by the desk and ticket sessions' live
   * statuses, the same join the org chart and the overview draw (a run ending moves no snapshot).
   */
  const liveStatuses = useLiveSessionStatuses();
  const states = useMemo(
    () =>
      liveEmployeeStates(
        chartEmployees,
        company.orgSessions.get(orgKey(projectId, orgId)),
        liveStatuses,
      ),
    [chartEmployees, company.orgSessions, projectId, orgId, liveStatuses],
  );
  /** The employee whose budget is being typed. */
  const [editingId, setEditingId] = useState<string | null>(null);
  /**
   * The ticket ledger's opened parents. Deliberately not persisted and not a URL parameter: a
   * fold is how the reader is looking at the table right now, and a ledger that reopened
   * yesterday's branches would hide today's roots behind them.
   */
  const [expandedTickets, setExpandedTickets] = useState<ReadonlySet<string>>(() => new Set());
  const [busy, setBusy] = useState(false);
  const requested = params.get("period");
  /** Sequence of the newest request: a slower, older response must not overwrite a newer one. */
  const seq = useRef(0);

  const load = useCallback(async () => {
    const my = ++seq.current;
    void api
      .listOrgTickets(projectId, orgId)
      .then((res) => {
        if (my !== seq.current) return;
        const map = new Map<string, string>();
        for (const column of Object.values(res.columns)) {
          for (const t of column) if (t.owner !== undefined) map.set(t.ticketId, t.owner);
        }
        setOwners(map);
      })
      .catch(() => undefined);
    void api
      .getOrgChart(projectId, orgId)
      .then((res) => {
        if (my !== seq.current) return;
        setChartEmployees(res.employees);
      })
      .catch(() => undefined);
    try {
      const res = await api.getOrgFinance(projectId, orgId, requested ?? undefined);
      if (my !== seq.current) return;
      setData(res);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      setError(failureNode(e, { what: "an organization's finances could not be loaded" }));
    }
  }, [projectId, orgId, requested]);
  const { budget: budgetVersion, runs } = company.versions;
  useEffect(() => {
    void load();
  }, [load, budgetVersion, runs]);

  const names = new Map((data?.employees ?? []).map((e) => [e.agentId, e.name]));
  // The current period is the organization's (its summary is computed in its timezone); the
  // response's period only stands in before the summary is known.
  const currentPeriod = org?.spend.period ?? (requested === null ? (data?.period ?? "") : "");
  const previous = currentPeriod === "" ? null : shiftPeriod(currentPeriod, -1);
  const target = requested ?? currentPeriod;
  const setPeriod = (p: string) => {
    const next = new URLSearchParams(params);
    if (p === currentPeriod) next.delete("period");
    else next.set("period", p);
    setParams(next, { replace: true });
  };

  const saveBudget = async (agentId: string, value: number | null) => {
    const row = data?.employees.find((e) => e.agentId === agentId);
    if (row !== undefined && (row.budget ?? null) === value) {
      setEditingId(null);
      return;
    }
    setBusy(true);
    try {
      await api.patchOrgEmployee(projectId, orgId, agentId, { budget: value });
      toast.success(S.company.finance.budgetSaved);
      setEditingId(null);
      void load();
      void company.reloadOrganizations();
    } catch (e) {
      toastApiError(e);
    } finally {
      setBusy(false);
    }
  };

  const periodSwitch =
    previous !== null ? (
      <Segmented
        size="sm"
        aria-label={S.nav.org.finance}
        value={target === previous ? previous : currentPeriod}
        onValueChange={setPeriod}
      >
        {[
          { value: previous, label: `${S.company.finance.prevPeriod} ${previous}` },
          { value: currentPeriod, label: `${S.company.finance.thisPeriod} ${currentPeriod}` },
        ].map((option) => (
          // Where the header is short of room the option shows its month alone; the full wording
          // stays its name.
          <SegmentedItem key={option.value} value={option.value} aria-label={option.label}>
            <span aria-hidden className="hidden @max-lg/page-frame:inline">
              {option.value}
            </span>
            <span aria-hidden className="@max-lg/page-frame:hidden">
              {option.label}
            </span>
          </SegmentedItem>
        ))}
      </Segmented>
    ) : undefined;

  if (data === null) {
    return (
      <OrgPage title={S.nav.org.finance} info={S.company.finance.info} actions={periodSwitch}>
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

  const kpis = financeKpis(data);
  // The total is the CEO's spend against the CEO's budget, so it wears the CEO's marks: the
  // warned and paused states the server set against the organization's own ratios.
  const root = data.employees.find((e) => e.reportsTo === null) ?? data.employees[0];
  const ratioTone = root ? financeBudgetTone(kpis.ratio, root) : "muted";
  /** Spend against a budget as one sentence — what every bar carries as its name. */
  const spendLabel = (
    cost: number,
    budget: number | undefined,
    ratio: number | undefined,
  ): string =>
    budget === undefined
      ? `${formatOrgMoney(cost, currency)}, ${S.company.noBudget}`
      : `${S.company.spendOfBudget(formatOrgMoney(cost, currency), formatOrgMoney(budget, currency))}, ${formatPercent(ratio)}`;
  const rows = spendTreeRows(data.employees);
  const ticketRows = visibleLedgerRows(ticketTreeRows(data.tickets), expandedTickets);
  const anyChildren = ticketRows.some((row) => row.children > 0);
  const toggleTicket = (ticketId: string) =>
    setExpandedTickets((prev) => {
      const next = new Set(prev);
      if (!next.delete(ticketId)) next.add(ticketId);
      return next;
    });
  const series = financeSeries(data.daily);
  const alerts = groupAlerts(data.alerts);
  // A period switch keeps the last data on screen, dimmed, until the new one lands.
  const stale = target !== "" && data.period !== target;
  const openTicket = (ticketId: string) => company.openTicket(projectId, orgId, ticketId);
  const alertsStatus: RunStatus | null = kpis.paused > 0 || kpis.warned > 0 ? "warning" : null;

  return (
    <OrgPage title={S.nav.org.finance} info={S.company.finance.info} actions={periodSwitch}>
      {error !== null && (
        <ErrorLine
          message={S.company.finance.refreshFailed}
          detail={error}
          onRetry={() => void load()}
          className="mb-4"
        />
      )}
      <div
        aria-busy={stale || undefined}
        className={`@container/main flex flex-col gap-4 transition-opacity md:gap-6 ${stale ? "opacity-60" : ""}`}
      >
        <StatGroup columns={3}>
          {/* The total carries a bar and two lines: in a narrow column it takes the whole row and
              the two counts share the next one. */}
          <Stat variant="outline" className="@max-xl/main:col-span-full">
            <StatLabel>{S.company.finance.kpiTotal}</StatLabel>
            <StatValue className="tabular-nums">
              {formatOrgMoney(kpis.total, currency, { compact: true })}
            </StatValue>
            {kpis.budget !== undefined && (
              <StatAction>
                <Badge
                  variant={
                    ratioTone === "danger" || ratioTone === "attention" ? "warning" : "outline"
                  }
                  className="tabular-nums"
                >
                  {formatPercent(kpis.ratio)}
                </Badge>
              </StatAction>
            )}
            <StatDescription className="flex flex-col gap-2">
              {kpis.budget !== undefined && (
                <SpendBar
                  label={spendLabel(kpis.total, kpis.budget, kpis.ratio)}
                  {...(kpis.ratio !== undefined ? { ratio: kpis.ratio } : {})}
                />
              )}
              <span>
                {`${S.company.finance.orgBudget}: ${
                  kpis.budget === undefined
                    ? S.company.noBudget
                    : formatOrgMoney(kpis.budget, currency)
                }`}
              </span>
              {/* The organization's own warning and pause ratios, which every mark here follows. */}
              <span>
                {S.company.finance.thresholds(
                  formatPercent(data.budgetWarnRatio),
                  formatPercent(data.budgetPauseRatio),
                )}
              </span>
            </StatDescription>
          </Stat>
          <Stat variant="outline">
            <StatLabel>{S.company.finance.kpiEmployees}</StatLabel>
            <StatValue className="tabular-nums">{kpis.employees}</StatValue>
            <StatDescription>{S.company.finance.budgetsSet(kpis.budgeted)}</StatDescription>
          </Stat>
          <Stat variant="outline">
            <StatLabel>{S.company.finance.kpiAlerts}</StatLabel>
            <StatValue className="tabular-nums">{data.alerts.length}</StatValue>
            {alertsStatus !== null && (
              <StatAction>
                <StatusIcon status={alertsStatus} />
              </StatAction>
            )}
            <StatDescription>
              {S.company.finance.alertsSummary(kpis.warned, kpis.paused)}
            </StatDescription>
          </Stat>
        </StatGroup>
        {data.unpriced && (
          <p className="text-xs text-muted-foreground">{S.company.finance.unpriced}</p>
        )}

        <Card>
          <CardHeader>
            <CardTitle role="heading" aria-level={2} className="flex items-center gap-1.5">
              {S.company.finance.trend}
              <InfoPopover subject={S.company.finance.trend}>
                {S.company.finance.trendInfo}
              </InfoPopover>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {series.length === 0 ? (
              <CardDescription>{S.company.finance.trendEmpty}</CardDescription>
            ) : (
              <TrendChart
                label={S.company.finance.trend}
                series={series}
                granularity="day"
                currency={currency}
                breaks={dailyBreaks(data.daily)}
                money={(usd) => formatOrgMoney(usd, currency)}
              />
            )}
          </CardContent>
        </Card>

        {/* Side by side only on a wide main column: the spend table with its bars needs about
            560px, and below that the two stack rather than scroll sideways. */}
        <div className="grid grid-cols-1 gap-4 md:gap-6 @6xl/main:grid-cols-2">
          {/* In a narrow card the Status and Cumulative columns fold under each employee's name,
              so every figure stays on screen without a sideways scroll. */}
          <FinanceCard title={S.company.finance.spendTree}>
            <Table className="@max-xl/main:table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead>{S.company.overview.employees}</TableHead>
                  <TableHead className="@max-xl/main:hidden">{S.company.status}</TableHead>
                  <TableHead className="@max-xl/main:hidden">
                    <span className="inline-flex items-center gap-1">
                      {S.company.finance.cumulativeBudget}
                      <InfoPopover subject={S.company.finance.cumulativeBudget}>
                        {S.company.finance.cumulativeInfo}
                      </InfoPopover>
                    </span>
                  </TableHead>
                  <TableHead className="text-end @max-xl/main:w-28">
                    {/* Ends where the figures under it end: before the pencil's slot. */}
                    <span className={BUDGET_HEAD}>{S.company.finance.budget}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ employee, depth }) => {
                  const editing = editingId === employee.agentId;
                  const marks = spendStateMarks(employee, states.get(employee.agentId));
                  const tone = financeBudgetTone(employee.ratio, employee);
                  // Own spend and the budget's full statement ride in the name's hint: columns
                  // the table cannot afford beside the bar.
                  const rowHint = spendRowTooltip(
                    employee,
                    {
                      own: S.company.finance.own,
                      cumulative: S.company.finance.cumulative,
                      budget: S.company.finance.budget,
                      noBudget: S.company.noBudget,
                    },
                    (value) => formatOrgMoney(value, currency),
                  );
                  const spendCell = (
                    // Three fixed tracks, the same in every row: the bar, the figure (end-aligned,
                    // tabular) and the warning's own slot, which is kept when it is empty. So the
                    // bars are one length and the figures one column, with or without a warning.
                    // In the phone fold the figure's track is its own width (an 8ch track left a
                    // narrow, indented bar ~33px short of its figure), so the bar ends one gap
                    // before the figure; figures of one length still end every bar at one x.
                    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_minmax(8ch,auto)_--spacing(3.5)] items-center gap-2 @max-xl/main:grid-cols-[minmax(0,1fr)_auto_--spacing(3.5)] @xl/main:min-w-40">
                      <SpendBar
                        label={spendLabel(employee.cumulative, employee.budget, employee.ratio)}
                        {...(employee.ratio !== undefined ? { ratio: employee.ratio } : {})}
                      />
                      <span className="text-end font-medium tabular-nums">
                        {formatOrgMoney(employee.cumulative, currency)}
                      </span>
                      <span className="flex size-3.5 items-center justify-center">
                        <BudgetMark tone={tone} />
                      </span>
                    </div>
                  );
                  return (
                    <TableRow key={employee.agentId}>
                      <TableCell>
                        <div
                          className={`flex min-w-0 items-center gap-2${
                            depth * INDENT_PX > 32 ? " @max-xl/main:ps-8!" : ""
                          }`}
                          style={{ paddingInlineStart: depth * INDENT_PX }}
                        >
                          <EmployeeAvatar
                            id={employee.agentId}
                            size={24}
                            className="shrink-0 rounded-md"
                          />
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <div
                                  data-tooltip-owned=""
                                  className="flex min-w-0 max-w-56 flex-col"
                                >
                                  <span className="flex min-w-0 items-center gap-1.5 font-medium">
                                    <span className="min-w-0 truncate">{employee.name}</span>
                                    {employee.reportsTo === null &&
                                      employee.title.trim().toLowerCase() !== "ceo" && (
                                        <Badge variant="secondary" className="shrink-0">
                                          {S.company.ceo}
                                        </Badge>
                                      )}
                                  </span>
                                  <span className="truncate text-xs text-muted-foreground">
                                    {employee.title}
                                  </span>
                                </div>
                              }
                            />
                            <TooltipContent className="max-w-[min(20rem,calc(100vw-1rem))] wrap-anywhere">
                              {[employee.name, rowHint].filter(Boolean).join(" · ")}
                            </TooltipContent>
                          </Tooltip>
                        </div>
                        <div
                          className={`mt-1.5 flex min-w-0 flex-col gap-1.5 @xl/main:hidden${
                            depth * INDENT_PX > 32 ? " @max-xl/main:ps-8!" : ""
                          }`}
                          style={{ paddingInlineStart: depth * INDENT_PX }}
                        >
                          {marks.map((mark) => (
                            <Status key={mark.key} status={TONE_STATUS[mark.tone]} variant="dot">
                              {stateMarkLabel(mark.key)}
                            </Status>
                          ))}
                          {spendCell}
                        </div>
                      </TableCell>
                      {/* How the employee stands: what it is doing right now, and what its
                          budget has done to it. Empty while the chart join is in flight and
                          nothing has crossed a threshold. */}
                      <TableCell className="@max-xl/main:hidden">
                        <div className="flex flex-col gap-1">
                          {marks.map((mark) => (
                            <Status key={mark.key} status={TONE_STATUS[mark.tone]} variant="dot">
                              {stateMarkLabel(mark.key)}
                            </Status>
                          ))}
                        </div>
                      </TableCell>
                      <TableCell className="@max-xl/main:hidden">{spendCell}</TableCell>
                      <TableCell className="text-end">
                        {editing ? (
                          <BudgetEditor
                            initial={employee.budget}
                            name={employee.name}
                            currency={currency}
                            busy={busy}
                            onSave={(value) => void saveBudget(employee.agentId, value)}
                            onCancel={() => setEditingId(null)}
                          />
                        ) : (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  aria-label={S.company.finance.editBudgetOf(employee.name)}
                                  onClick={() =>
                                    void guardLeave(
                                      () => setEditingId(employee.agentId),
                                      BUDGET_EDIT_SCOPE,
                                    )
                                  }
                                  className={BUDGET_BUTTON}
                                >
                                  <span
                                    className={
                                      employee.budget === undefined ? "text-muted-foreground" : ""
                                    }
                                  >
                                    {employee.budget === undefined
                                      ? S.company.noBudget
                                      : formatOrgMoney(employee.budget, currency)}
                                  </span>
                                  <PencilIcon className="text-muted-foreground" />
                                </Button>
                              }
                            />
                            <TooltipContent>{S.company.finance.editBudget}</TooltipContent>
                          </Tooltip>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </FinanceCard>

          <FinanceCard title={S.company.finance.ticketsTable} info={S.company.finance.ticketsInfo}>
            {ticketRows.length === 0 ? (
              <CardDescription>{S.company.finance.ticketsEmpty}</CardDescription>
            ) : (
              <Table className="@max-xl/main:table-fixed">
                <TableHeader>
                  <TableRow>
                    <TableHead>{S.nav.org.tickets}</TableHead>
                    <TableHead className="@max-xl/main:hidden">{S.company.status}</TableHead>
                    <TableHead className="text-end @max-xl/main:w-32">
                      <span className="inline-flex items-center gap-1">
                        {S.company.finance.rolledUp}
                        <InfoPopover subject={S.company.finance.rolledUp}>
                          {S.company.finance.rolledUpInfo}
                        </InfoPopover>
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ticketRows.map(({ ticket, depth, children }) => {
                    const owner = owners.get(ticket.ticketId);
                    const open = expandedTickets.has(ticket.ticketId);
                    // The id, the owner and the ticket's own cost ride in the title's hint:
                    // three columns the table cannot afford beside the spend table.
                    const rowHint = ticketRowTooltip(
                      ticket,
                      owner === undefined ? undefined : principalLabel(owner, names),
                      {
                        owner: S.company.tickets.owner,
                        noOwner: S.company.tickets.noOwner,
                        cost: S.company.tickets.cost,
                        rolledUp: S.company.finance.rolledUp,
                      },
                      (value) => formatOrgMoney(value, currency),
                    );
                    return (
                      <TableRow key={ticket.ticketId}>
                        <TableCell>
                          <div
                            className={`flex min-w-0 items-center gap-1${
                              depth * INDENT_PX > 32 ? " @max-xl/main:ps-8!" : ""
                            }`}
                            style={{ paddingInlineStart: depth * INDENT_PX }}
                          >
                            {children > 0 ? (
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                aria-expanded={open}
                                aria-label={`${
                                  open
                                    ? S.company.finance.collapseChildren
                                    : S.company.finance.expandChildren
                                }: ${ticket.title}`}
                                onClick={() => toggleTicket(ticket.ticketId)}
                                className="shrink-0 text-muted-foreground"
                              >
                                <ChevronRightIcon
                                  className={`motion-chevron ${open ? "rotate-90" : ""}`}
                                />
                              </Button>
                            ) : (
                              // Room for a chevron only where some row has one: a flat list starts at the edge.
                              anyChildren && <span aria-hidden className="size-6 shrink-0" />
                            )}
                            {/* The title is the link; the rest of the row reads. */}
                            <TitleButton
                              className="min-w-0 max-w-72 shrink truncate font-medium"
                              hint={[ticket.title, rowHint].filter(Boolean).join(" · ")}
                              onClick={() => openTicket(ticket.ticketId)}
                            >
                              <span className="block min-w-0 truncate">{ticket.title}</span>
                            </TitleButton>
                            {children > 0 && !open && (
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {S.company.finance.childCount(children)}
                              </span>
                            )}
                          </div>
                          <div className="mt-1 @xl/main:hidden">
                            <TicketStatusBadge status={ticket.status} />
                          </div>
                        </TableCell>
                        <TableCell className="@max-xl/main:hidden">
                          <TicketStatusBadge status={ticket.status} />
                        </TableCell>
                        <TableCell className="text-end font-medium tabular-nums">
                          {formatOrgMoney(ticket.rolledUp, currency)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </FinanceCard>
        </div>

        <FinanceCard title={S.company.finance.alerts} info={S.company.finance.alertsInfo}>
          {data.alerts.length === 0 ? (
            <CardDescription>{S.company.finance.alertsEmpty}</CardDescription>
          ) : (
            // Side by side only when both groups have alerts and the card's own width holds two
            // columns: an empty group renders nothing, and a viewport step split a 400px card.
            <div className="@container/alerts">
              <div
                className={`grid gap-6 ${
                  alerts.paused.length > 0 && alerts.warned.length > 0
                    ? "@xl/alerts:grid-cols-2"
                    : ""
                }`}
              >
                <AlertGroup
                  title={S.company.finance.pausedGroup}
                  paused
                  alerts={alerts.paused}
                  names={names}
                />
                <AlertGroup
                  title={S.company.finance.warnedGroup}
                  paused={false}
                  alerts={alerts.warned}
                  names={names}
                />
              </div>
            </div>
          )}
          <p className="mt-4 text-xs text-muted-foreground">{S.company.finance.alertsHint}</p>
        </FinanceCard>
      </div>
    </OrgPage>
  );
}
