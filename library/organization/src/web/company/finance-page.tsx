/**
 * Finance: budgets and spend for one period, as a grid of kit Cards. The top row reads
 * the period — the KPI panel, four kit Stat tiles two by two (the total against the CEO's budget with
 * the ring riding in it, the ratio in its threshold tone, the head count and the alert count),
 * beside the trend chart the daily costs draw. The middle row says where the spend sat, in two
 * tables that stand side by side on a wide screen and stack on a narrow one, each cut to the
 * columns a reader needs at a glance with the rest in the hint on the row's name: the spend tree walks
 * the reporting line in three columns — who they are, how they stand, and cumulative against
 * budget as one meter carrying its own percent with the amounts after it and the budget edited
 * in place (typed in the reader's currency, written to the employee in USD) — and the ticket
 * ledger rolls costs up along parent tickets, opening on its roots alone with each parent's
 * children behind a chevron that says how many it hides, and every title a text button that
 * opens the ticket's detail dialog over this page (the rest of the row reads; nothing here
 * carries the reader to another page). The period's warnings and
 * pauses close the page full width, listed by state with how a pause is lifted. `?period=yyyy-mm`
 * switches between this period and the previous one.
 *
 * Every panel here is a card and not a ruled section: the KPI tiles are bordered, and a rule
 * standing among them reads as a different kind of thing rather than as the same thing without
 * a border.
 *
 * Loading discipline: the skeleton stands only until the first response; a failed first
 * fetch is an error with a retry; a failed refetch keeps the last good data on screen and
 * says so in a strip above it. Two joins decorate the rows and are fetched best effort, so
 * neither can hold the page: the employees' live states come from the org chart, the ticket
 * owners from the board.
 */
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";

import { useSearchParams } from "react-router";
import type {
  OrgBudgetAlert,
  OrgEmployeeState,
  OrgFinanceResponse,
} from "@prismshadow/penguin-library-organization/types";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Empty,
  EmptyContent,
  EmptyHeader,
  EmptyTitle,
  Input,
  Segmented,
  SegmentedItem,
  Stat,
  StatAction,
  StatDescription,
  StatLabel,
  StatValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  cn,
  toast,
} from "@prismshadow/penguin-kit";
import {
  CheckIcon,
  ChevronRightIcon,
  CircleDollarSignIcon,
  NetworkIcon,
  PencilIcon,
  PercentIcon,
  XIcon,
} from "lucide-react";
import { guardLeave, useUnsavedChanges } from "@prismshadow/penguin-ui";
import {
  api,
  S,
  formatDateTime,
  formatMoney,
  formatPercent,
  useDocumentTitle,
  type Tone,
  useTheme,
  type Currency,
  toastApiError,
  failureNode,
} from "@prismshadow/penguin-web/internal";

import { TrendChart } from "@prismshadow/penguin-library-observability/web";

import { useCompany } from "./company-state";

import { EmployeeAvatar } from "./employee-avatar";

import { OrgPage, OrgPageSkeleton, useOrg } from "./org-layout";
import {
  BUDGET_INK,
  ErrorLine,
  Hint,
  InfoHint,
  InvalidIcon,
  MoneyPerMonthUnit,
  PrincipalChip,
  StoredUsdNote,
  TicketStatusBadge,
  TitleButton,
  principalLabel,
} from "./shared";
import { fromStoredUsd, isBudgetText, toStoredUsd } from "./budget-input";
import { FinanceGauge, SpendMeter } from "./finance-gauge";
import {
  budgetTone,
  dailyBreaks,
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
  type SpendStateKey,
} from "./finance-tree";

import { agentPrincipal } from "./principals";

/** The tree's indentation step per reporting depth, and the elbow that joins a child to the row above. */
const INDENT_PX = 20;

/**
 * The ledger's fold toggle, and the box a childless row leaves in its place so every title in
 * the column starts on the same x whether or not its row can open.
 */
const FOLD_BOX = "size-5 shrink-0";

function TreeElbow() {
  return (
    <span
      aria-hidden
      className="mt-0.5 h-2.5 w-2.5 shrink-0 self-start rounded-bl-sm border-b border-l border-border"
    />
  );
}

/**
 * A state's ink and dot. Running is quiet (the muted ink); colour marks what waits (a warning),
 * fails (a pause) or finishes.
 */
const TONE_INK: Record<Tone, string> = {
  busy: "text-muted-foreground",
  muted: "text-muted-foreground",
  link: "text-info",
  success: "text-success",
  attention: "text-warning",
  danger: "text-destructive",
};
const TONE_DOT: Record<Tone, string> = {
  busy: "bg-muted-foreground",
  muted: "bg-muted-foreground/50",
  link: "bg-info",
  success: "bg-success",
  attention: "bg-warning",
  danger: "bg-destructive",
};

/** A tone dot with its meaning beside it: the marks in the spend tree's state column. */
function StateMark({ tone, children }: { tone: Tone; children: string }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-xs", TONE_INK[tone])}>
      <span className={cn("block size-1.5 rounded-full", TONE_DOT[tone])} />
      {children}
    </span>
  );
}

/** What a state mark says: an employee's live state, or what its budget has done to it. */
function stateMarkLabel(key: SpendStateKey): string {
  if (key === "paused") return S.company.finance.paused;
  if (key === "warned") return S.company.finance.warned;
  return S.company.employeeStates[key] ?? key;
}

/**
 * One panel of the finance page: a kit Card with its title inside it and the "?" beside that
 * title — the shape the KPI tiles share. The period switch is the page's, not a panel's, so a
 * card carries no controls of its own. The title sits under the page's own, so it is an h2.
 */
function FinanceCard({
  title,
  info,
  children,
  className = "",
}: {
  title: string;
  info?: string;
  children: ReactNode;
  className?: string;
}) {
  const titleId = useId();
  return (
    <Card size="sm" role="region" aria-labelledby={titleId} className={cn("min-w-0", className)}>
      <CardHeader>
        <CardTitle id={titleId} role="heading" aria-level={2} className="flex items-center gap-1.5">
          {title}
          {info !== undefined && <InfoHint label={title}>{info}</InfoHint>}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

/** An open budget editor's typing: what opening another row's editor asks about. */
const BUDGET_EDIT_SCOPE = "finance-budget";

/**
 * The budget cell while it is being typed: a number box in the reader's own currency with the
 * unit after it (empty = unbounded, said beneath it while typing), save and cancel. Enter and
 * the check save, Escape and the cross cancel; focus leaving the box writes nothing. While the
 * box holds a value other than the stored one it counts as unsaved, so leaving the page (or
 * opening another row's editor) asks first. What goes out is USD, which is what the chart file
 * holds, and a box in another currency says so under itself. Exported for
 * test/budget-editor.test.ts, which renders it on its own.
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
    <span className="inline-flex flex-col items-end gap-1">
      <span className="inline-flex items-center gap-1">
        <Input
          autoFocus
          type="number"
          inputMode="decimal"
          min={0}
          step="any"
          value={text}
          placeholder={S.company.finance.budgetPlaceholder}
          aria-label={S.company.finance.editBudgetOf(name)}
          disabled={busy}
          autoComplete="off"
          data-1p-ignore
          data-lpignore="true"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            } else if (e.key === "Escape") {
              // The box's own Escape: it cancels the edit and goes no further (no dialog or
              // page shortcut behind it hears it).
              e.preventDefault();
              e.stopPropagation();
              onCancel();
            }
          }}
          className="h-7 w-24 text-right text-xs tabular-nums"
        />
        <MoneyPerMonthUnit currency={currency} />
        <Hint label={S.company.finance.saveBudget}>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={S.company.finance.saveBudget}
            disabled={busy}
            onClick={commit}
            className="text-muted-foreground"
          >
            <CheckIcon />
          </Button>
        </Hint>
        <Hint label={S.company.finance.cancelEdit}>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={S.company.finance.cancelEdit}
            onClick={onCancel}
            className="text-muted-foreground"
          >
            <XIcon />
          </Button>
        </Hint>
      </span>
      <span className="text-xs text-muted-foreground">{S.company.finance.budgetEmptyHint}</span>
      <StoredUsdNote usd={toStoredUsd(text, currency)} currency={currency} />
    </span>
  );
}

/** One alert line: the employee, and when it crossed the threshold. */
function AlertRow({
  alert,
  tone,
  names,
}: {
  alert: OrgBudgetAlert;
  tone: Tone;
  names: ReadonlyMap<string, string>;
}) {
  const at = tone === "danger" ? alert.pausedAt : alert.warnedAt;
  const when = at === undefined ? "" : formatDateTime(at);
  return (
    <li className="flex flex-wrap items-center gap-2 py-1.5 text-xs">
      <span className={cn("block size-1.5 shrink-0 rounded-full", TONE_DOT[tone])} />
      <PrincipalChip principal={agentPrincipal(alert.agentId)} names={names} />
      <span className="text-muted-foreground">
        {tone === "danger" ? S.company.finance.pausedAt(when) : S.company.finance.warnedAt(when)}
      </span>
    </li>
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
  /** Live employee states, joined from the org chart (best effort, for the state column). */
  const [states, setStates] = useState<ReadonlyMap<string, OrgEmployeeState>>(new Map());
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
        setStates(new Map(res.employees.map((e) => [e.agentId, e.state])));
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

  // On a phone the switch takes a full-width row of its own under the title, and each option
  // shows its month alone: "Previous period 2026-09" beside its twin does not fit there at a
  // large text size. The full wording stays each option's accessible name.
  const periodSwitch =
    previous !== null ? (
      <Segmented
        aria-label={S.nav.org.finance}
        value={target === previous ? previous : currentPeriod}
        onValueChange={setPeriod}
        className="w-full sm:w-auto"
      >
        {[
          { value: previous, label: `${S.company.finance.prevPeriod} ${previous}` },
          { value: currentPeriod, label: `${S.company.finance.thisPeriod} ${currentPeriod}` },
        ].map((option) => (
          <SegmentedItem key={option.value} value={option.value} aria-label={option.label}>
            <span aria-hidden className="sm:hidden">
              {option.value}
            </span>
            <span aria-hidden className="hidden sm:inline">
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
  const ratioTone = budgetTone(kpis.ratio);
  /** Spend against a budget as one sentence — what the ring and every meter carry as their name. */
  const spendLabel = (
    cost: number,
    budget: number | undefined,
    ratio: number | undefined,
  ): string =>
    budget === undefined
      ? `${formatMoney(cost, currency)} · ${S.company.noBudget}`
      : `${S.company.spendOfBudget(formatMoney(cost, currency), formatMoney(budget, currency))} · ${formatPercent(ratio)}`;
  const gaugeLabel = spendLabel(kpis.total, kpis.budget, kpis.ratio);
  const rows = spendTreeRows(data.employees);
  const ticketRows = visibleLedgerRows(ticketTreeRows(data.tickets), expandedTickets);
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
      <div className={stale ? "opacity-60 transition-opacity" : "transition-opacity"}>
        {/* Top row: what the period cost against the budget, beside how it accumulated. */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* The KPI panel: four bordered tiles two by two, the ring riding in the first. */}
          <div className="min-w-0">
            <div className="grid grid-cols-2 gap-3">
              <Stat variant="outline" className="p-4">
                <StatLabel>
                  <CircleDollarSignIcon className="size-3.5" />
                  {S.company.finance.kpiTotal}
                </StatLabel>
                {/* Small: the tile is a quarter of the KPI panel, and the ring is the picture
                    of a number that is already spelled out beside it. */}
                <StatAction>
                  <FinanceGauge ratio={kpis.ratio} label={gaugeLabel} size={40} />
                </StatAction>
                <StatValue className="tabular-nums">{formatMoney(kpis.total, currency)}</StatValue>
                <StatDescription>
                  {`${S.company.finance.orgBudget}: ${
                    kpis.budget === undefined
                      ? S.company.noBudget
                      : formatMoney(kpis.budget, currency)
                  }`}
                </StatDescription>
              </Stat>
              <Stat variant="outline" className="p-4">
                <StatLabel>
                  <PercentIcon className="size-3.5" />
                  {S.company.finance.ratio}
                </StatLabel>
                <StatValue className={cn("tabular-nums", ratioTone === "muted" ? "" : BUDGET_INK[ratioTone])}>
                  {formatPercent(kpis.ratio)}
                </StatValue>
                <StatDescription>{S.company.finance.thresholds}</StatDescription>
              </Stat>
              <Stat variant="outline" className="p-4">
                <StatLabel>
                  <NetworkIcon className="size-3.5" />
                  {S.company.finance.kpiEmployees}
                </StatLabel>
                <StatValue className="tabular-nums">{kpis.employees}</StatValue>
                <StatDescription>{S.company.finance.budgetsSet(kpis.budgeted)}</StatDescription>
              </Stat>
              <Stat variant="outline" className="p-4">
                <StatLabel>
                  <InvalidIcon className="size-3.5" />
                  {S.company.finance.kpiAlerts}
                </StatLabel>
                <StatValue
                  className={cn(
                    "tabular-nums",
                    kpis.paused > 0 ? "text-destructive" : kpis.warned > 0 ? "text-warning" : "",
                  )}
                >
                  {data.alerts.length}
                </StatValue>
                <StatDescription>
                  {S.company.finance.alertsSummary(kpis.warned, kpis.paused)}
                </StatDescription>
              </Stat>
            </div>
            {data.unpriced && (
              <p className="mt-3 text-xs text-muted-foreground">
                {S.company.finance.unpriced}
              </p>
            )}
          </div>
          <FinanceCard title={S.company.finance.trend} info={S.company.finance.trendInfo}>
            {series.length === 0 ? (
              <p className="py-2 text-xs text-muted-foreground">
                {S.company.finance.trendEmpty}
              </p>
            ) : (
              <TrendChart
                label={S.company.finance.trend}
                series={series}
                granularity="day"
                currency={currency}
                breaks={dailyBreaks(data.daily)}
              />
            )}
          </FinanceCard>
        </div>

        {/* Middle row: where the spend sat — by employee, and by ticket; each table scrolls in its own half. */}
        {/* The two tables sit side by side only from 1536px: a three-column spend tree with its
            meter needs about 560px, and half of a laptop's content column is less than that —
            below the threshold they stack rather than scroll sideways. */}
        <div className="mt-4 grid grid-cols-1 gap-4 2xl:grid-cols-2">
          <FinanceCard title={S.company.finance.spendTree} info={S.company.finance.spendTreeInfo}>
            <Table className="min-w-[20rem] text-sm">
              <TableHeader>
                <TableRow>
                  <TableHead>{S.company.overview.employees}</TableHead>
                  <TableHead>{S.company.status}</TableHead>
                  <TableHead className="text-right">
                    <span className="inline-flex items-center gap-1">
                      {S.company.finance.cumulativeBudget}
                      <InfoHint label={S.company.finance.cumulativeBudget}>
                        {S.company.finance.cumulativeInfo}
                      </InfoHint>
                    </span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map(({ employee, depth }) => {
                  const editing = editingId === employee.agentId;
                  const marks = spendStateMarks(employee, states.get(employee.agentId));
                  // Own spend and the budget's full statement ride in the name's hint: columns
                  // the table cannot afford beside the meter.
                  const rowHint = spendRowTooltip(
                    employee,
                    {
                      own: S.company.finance.own,
                      cumulative: S.company.finance.cumulative,
                      budget: S.company.finance.budget,
                      noBudget: S.company.noBudget,
                    },
                    (value) => formatMoney(value, currency),
                  );
                  return (
                    <TableRow key={employee.agentId}>
                      <TableCell style={{ paddingLeft: 8 + depth * INDENT_PX }}>
                        <Hint label={rowHint}>
                          <span className="flex min-w-0 items-center gap-2">
                            {depth > 0 && <TreeElbow />}
                            <EmployeeAvatar
                              id={employee.agentId}
                              size={20}
                              className="shrink-0 rounded"
                            />
                            <span className="truncate font-medium">{employee.name}</span>
                            {employee.reportsTo === null &&
                              employee.title.trim().toLowerCase() !== "ceo" && (
                                <Badge variant="secondary">{S.company.ceo}</Badge>
                              )}
                            <span className="truncate text-muted-foreground">{employee.title}</span>
                          </span>
                        </Hint>
                      </TableCell>
                      {/* How the employee stands: what it is doing right now, and what its
                            budget has done to it. Empty while the chart join is in flight and
                            nothing has crossed a threshold — an empty cell says exactly that. */}
                      <TableCell className="whitespace-nowrap">
                        <span className="flex flex-wrap items-center gap-2">
                          {marks.map((mark) => (
                            <StateMark key={mark.key} tone={mark.tone}>
                              {stateMarkLabel(mark.key)}
                            </StateMark>
                          ))}
                        </span>
                      </TableCell>
                      {/* The meter carries the percent, the amounts follow it, and the budget
                            half of them is the button that edits it — so the pencil still sits
                            on the number it changes. */}
                      <TableCell className="whitespace-nowrap text-right tabular-nums">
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
                          <span className="flex items-center gap-2">
                            {/* Fixed width, first in the cell: every meter then starts at the
                                  same x and the column reads as one chart. */}
                            <span className="w-20 shrink-0">
                              <SpendMeter
                                label={spendLabel(
                                  employee.cumulative,
                                  employee.budget,
                                  employee.ratio,
                                )}
                                {...(employee.ratio !== undefined ? { ratio: employee.ratio } : {})}
                              />
                            </span>
                            <span className="flex flex-1 items-center justify-end">
                              <span className="font-semibold">
                                {formatMoney(employee.cumulative, currency)}
                              </span>
                              <span aria-hidden className="px-1 text-muted-foreground">
                                /
                              </span>
                              <Hint label={S.company.finance.editBudget}>
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  aria-label={S.company.finance.editBudgetOf(employee.name)}
                                  onClick={() =>
                                    void guardLeave(
                                      () => setEditingId(employee.agentId),
                                      BUDGET_EDIT_SCOPE,
                                    )
                                  }
                                  className="group/edit h-6 gap-1 px-1 font-normal tabular-nums"
                                >
                                  <span
                                    className={
                                      employee.budget === undefined ? "text-muted-foreground" : ""
                                    }
                                  >
                                    {employee.budget === undefined
                                      ? S.company.noBudget
                                      : formatMoney(employee.budget, currency)}
                                  </span>
                                  <PencilIcon className="size-3 text-muted-foreground/60 group-hover/edit:text-foreground" />
                                </Button>
                              </Hint>
                            </span>
                          </span>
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
              <p className="py-2 text-xs text-muted-foreground">
                {S.company.finance.ticketsEmpty}
              </p>
            ) : (
              <Table className="min-w-[17rem] text-sm">
                <TableHeader>
                  <TableRow>
                    <TableHead>{S.nav.org.tickets}</TableHead>
                    <TableHead>{S.company.status}</TableHead>
                    <TableHead className="text-right">
                      <span className="inline-flex items-center gap-1">
                        {S.company.finance.rolledUp}
                        <InfoHint label={S.company.finance.rolledUp}>
                          {S.company.finance.rolledUpInfo}
                        </InfoHint>
                      </span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {ticketRows.map(({ ticket, depth, children }) => {
                    const owner = owners.get(ticket.ticketId);
                    const open = expandedTickets.has(ticket.ticketId);
                    // The id, the owner and the ticket's own cost ride in the title's hint:
                    // three columns the table cannot afford beside the spend tree.
                    const rowHint = ticketRowTooltip(
                      ticket,
                      owner === undefined ? undefined : principalLabel(owner, names),
                      {
                        owner: S.company.tickets.owner,
                        noOwner: S.company.tickets.noOwner,
                        cost: S.company.tickets.cost,
                        rolledUp: S.company.finance.rolledUp,
                      },
                      (value) => formatMoney(value, currency),
                    );
                    return (
                      <TableRow key={ticket.ticketId}>
                        <TableCell style={{ paddingLeft: 8 + depth * INDENT_PX }}>
                          <span className="flex min-w-0 items-center gap-2">
                            {depth > 0 && <TreeElbow />}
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
                                className={cn(FOLD_BOX, "text-muted-foreground")}
                              >
                                <ChevronRightIcon
                                  className={cn("size-3.5", open ? "rotate-90" : "")}
                                />
                              </Button>
                            ) : (
                              <span aria-hidden className={FOLD_BOX} />
                            )}
                            {/* The title is the link; the rest of the row reads. */}
                            <TitleButton
                              className="truncate font-medium"
                              hint={rowHint}
                              onClick={() => openTicket(ticket.ticketId)}
                            >
                              {ticket.title}
                            </TitleButton>
                            {children > 0 && !open && (
                              <span className="shrink-0 text-xs text-muted-foreground">
                                {S.company.finance.childCount(children)}
                              </span>
                            )}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <TicketStatusBadge status={ticket.status} />
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-right font-semibold tabular-nums">
                          {formatMoney(ticket.rolledUp, currency)}
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            )}
          </FinanceCard>
        </div>

        <FinanceCard
          title={S.company.finance.alerts}
          info={S.company.finance.alertsInfo}
          className="mt-4"
        >
          {data.alerts.length === 0 ? (
            <p className="py-2 text-xs text-muted-foreground">
              {S.company.finance.alertsEmpty}
            </p>
          ) : (
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <AlertGroup
                title={S.company.finance.pausedGroup}
                tone="danger"
                alerts={alerts.paused}
                names={names}
              />
              <AlertGroup
                title={S.company.finance.warnedGroup}
                tone="attention"
                alerts={alerts.warned}
                names={names}
              />
            </div>
          )}
          <p className="mt-3 text-xs text-muted-foreground">
            {S.company.finance.alertsHint}
          </p>
        </FinanceCard>
      </div>
    </OrgPage>
  );
}

/** One state's alerts: a small title with the count, then the rows; nothing when the group is empty. */
function AlertGroup({
  title,
  tone,
  alerts,
  names,
}: {
  title: string;
  tone: Tone;
  alerts: readonly OrgBudgetAlert[];
  names: ReadonlyMap<string, string>;
}) {
  if (alerts.length === 0) return null;
  return (
    <div>
      <p className={cn("flex items-center gap-1.5 text-xs font-medium", TONE_INK[tone])}>
        {title}
        <span className="tabular-nums text-muted-foreground">{alerts.length}</span>
      </p>
      <ul className="mt-1 divide-y divide-border">
        {alerts.map((a) => (
          <AlertRow key={`${a.agentId}/${a.period}`} alert={a} tone={tone} names={names} />
        ))}
      </ul>
    </div>
  );
}
