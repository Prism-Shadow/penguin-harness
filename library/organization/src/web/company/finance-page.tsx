/**
 * Finance: what one period cost against its budget. The page header carries the period switch (this
 * period or the previous one, `?period=yyyy-mm`). The page leads with the one figure it is opened
 * for, the organization's spend, over a bar against the CEO's budget; whom a budget has warned or
 * paused stands above it, and only then. Under it the employees along the reporting line, those
 * who spent most first among their colleagues, each with a bar and a budget that is edited in place
 * (typed in the reader's currency and written in USD), then the daily trend and the spend by ticket,
 * rolled up along parent tickets and opening on the roots alone; a ticket's title opens its dialog
 * over this page. What is zero is left out: a row without spend has no bar, and a period without
 * any has no trend and no tickets.
 *
 * Colour follows the Cost and usage pattern: the bars stay quiet, and a budget near or over its
 * limit is marked by an icon beside the amount, not by a coloured bar.
 *
 * Loading discipline: the skeleton stands only until the first response; a failed first fetch
 * is an error with a retry; a failed refetch keeps the last good data on screen and says so in
 * a strip above it. The ticket owners come from the board and what everyone is doing from the chart,
 * best effort, so neither can hold the page.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { useSearchParams } from "react-router";
import type {
  OrgEmployeeItem,
  OrgFinanceResponse,
} from "@prismshadow/penguin-library-organization/types";
import {
  Badge,
  Button,
  InfoPopover,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupText,
  Progress,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Stat,
  StatDescription,
  StatLabel,
  StatValue,
  Status,
  StatusIcon,
  StatusLabel,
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
  guardLeave,
  useUnsavedChanges,
} from "@prismshadow/penguin-kit";
import { CheckIcon, ChevronRightIcon, PencilIcon, XIcon } from "lucide-react";
import {
  api,
  S,
  formatDateTime,
  formatPercent,
  orgKey,
  useDocumentTitle,
  useLiveSessionStatuses,
  useTheme,
  type Currency,
  toastApiError,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";

import { RequestsChart, chartsSoon } from "@prismshadow/penguin-library-observability/web";

import { useCompany } from "./company-state";

import { EmployeeAvatar } from "./employee-avatar";
import { liveEmployeeStates } from "./org-sessions";

import { OrgPage, OrgPageSkeleton, useOrg } from "./org-layout";
import { TicketStatusBadge, TitleButton, principalLabel } from "./shared";
import {
  formatOrgMoney,
  fromStoredUsd,
  isBudgetText,
  toStoredUsd,
  unitLabel,
} from "./budget-input";
import { BudgetAlert } from "./budget-alert";
import {
  dailyBreaks,
  financeBudgetTone,
  financeKpis,
  financeSeries,
  groupAlerts,
  shiftPeriod,
  spendRowTooltip,
  spendTreeRows,
  ticketRowTooltip,
  ticketTreeRows,
  visibleLedgerRows,
  type BudgetTone,
} from "./finance-tree";

/** The tree's indentation step per reporting depth. */
const INDENT_PX = 16;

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

/** The mark beside an amount near or over its budget; nothing below the warning ratio. */
function BudgetMark({ tone }: { tone: BudgetTone }) {
  if (tone !== "attention" && tone !== "danger") return null;
  const words = S.company.finance;
  return (
    <StatusIcon status="warning" aria-label={tone === "danger" ? words.paused : words.warned} />
  );
}

/** The indent of a row under whom it reports to; in a narrow table never more than two steps. */
function Indent({ depth }: { depth: number }) {
  if (depth === 0) return null;
  return (
    <span
      aria-hidden
      className="shrink-0 @max-3xl/main:max-w-8"
      style={{ width: depth * INDENT_PX }}
    />
  );
}

/** A part of the page: its title over a rule, with a "?" where the title needs one. */
function FinanceSection({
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
        <SectionTitle className="gap-1.5">
          {title}
          {info !== undefined && <InfoPopover subject={title}>{info}</InfoPopover>}
        </SectionTitle>
      </SectionHeader>
      <SectionContent>{children}</SectionContent>
    </Section>
  );
}

/** An open budget editor's typing: what opening another row's editor asks about. */
const BUDGET_EDIT_SCOPE = "finance-budget";

/**
 * The budget cell while it is being typed: an InputGroup in the reader's own currency, the unit
 * and the save and cancel buttons inside it, and under it what empty means. Enter and the check
 * save, Escape and the cross cancel; focus leaving the box writes nothing. While the box holds a
 * value other than the stored one it counts as unsaved, so leaving the page (or opening another
 * row's editor) asks first. What goes out is USD, which is what the chart file holds. Exported for test/budget-editor.test.ts, which
 * renders it on its own.
 */
export function BudgetEditor({
  initial,
  name,
  currency: shownCurrency,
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
  /** The currency the box was opened in: a number typed never changes its money. */
  const [currency] = useState(shownCurrency);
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
    </div>
  );
}

export function FinancePage() {
  useEffect(chartsSoon, []);
  const { projectId, orgId, org } = useOrg();
  const company = useCompany();
  const { currency } = useTheme();
  const [params, setParams] = useSearchParams();
  useDocumentTitle(org ? `${org.name} · ${S.nav.org.finance}` : S.nav.org.finance);
  const [data, setData] = useState<OrgFinanceResponse | null>(null);
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);
  /** Ticket owners, joined from the board (best effort: the finance rows carry none). */
  const [owners, setOwners] = useState<ReadonlyMap<string, string>>(new Map());
  /** The chart, for what everyone is doing (best effort too). */
  const [people, setPeople] = useState<readonly OrgEmployeeItem[]>([]);
  const liveStatuses = useLiveSessionStatuses();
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
      .then((res) => my === seq.current && setPeople(res.employees))
      .catch(() => undefined);
    try {
      const res = await api.getOrgFinance(projectId, orgId, requested ?? undefined);
      if (my !== seq.current) return;
      setData(res);
      setFailed(null);
    } catch (e) {
      if (my !== seq.current) return;
      setFailed({ cause: e });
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
        {failed !== null ? (
          <ReadFailed
            whole
            title={S.readFailed.orgFinance}
            cause={failed.cause}
            context={{ what: "an organization's finances could not be loaded" }}
            onRetry={load}
          />
        ) : (
          <OrgPageSkeleton />
        )}
      </OrgPage>
    );
  }

  const kpis = financeKpis(data);
  const states = liveEmployeeStates(
    people,
    company.orgSessions.get(orgKey(projectId, orgId)),
    liveStatuses,
  );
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
  /** Whose figure holds other people's too. */
  const leads = new Set(data.employees.map((e) => e.reportsTo));
  const ticketRows = visibleLedgerRows(
    ticketTreeRows(data.tickets.filter((ticket) => ticket.rolledUp > 0)),
    expandedTickets,
  );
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

  return (
    <OrgPage title={S.nav.org.finance} info={S.company.finance.info} actions={periodSwitch}>
      {failed !== null && (
        <ReadFailed
          className="mb-4"
          title={S.readFailed.stale}
          cause={failed.cause}
          context={{ what: "an organization's finances could not be loaded" }}
          onRetry={load}
        />
      )}
      <div
        aria-busy={stale || undefined}
        className={`@container/main flex flex-col gap-4 transition-opacity md:gap-6 ${stale ? "opacity-60" : ""}`}
      >
        <BudgetAlert paused alerts={alerts.paused} names={names} />
        <BudgetAlert alerts={alerts.warned} names={names} />
        <Stat size="lg">
          <StatLabel>{S.company.finance.kpiTotal}</StatLabel>
          <StatValue className="tabular-nums">
            {formatOrgMoney(kpis.total, currency, { compact: true })}
          </StatValue>
          <StatDescription className="flex flex-col gap-2 pt-1">
            {kpis.budget !== undefined && kpis.total > 0 && (
              <SpendBar
                label={spendLabel(kpis.total, kpis.budget, kpis.ratio)}
                {...(kpis.ratio !== undefined ? { ratio: kpis.ratio } : {})}
              />
            )}
            <span className="flex flex-wrap items-center gap-x-1.5">
              {kpis.budget === undefined
                ? S.company.noBudget
                : S.company.finance.ofBudget(
                    formatOrgMoney(kpis.budget, currency),
                    kpis.total > 0 ? formatPercent(kpis.ratio) : undefined,
                  )}
              {/* The organization's own warning and pause ratios, which every mark here follows. */}
              <InfoPopover subject={S.company.finance.budget}>
                {S.company.finance.thresholds(
                  formatPercent(data.budgetWarnRatio),
                  formatPercent(data.budgetPauseRatio),
                )}
              </InfoPopover>
            </span>
            {data.unpriced && <span>{S.company.finance.unpriced}</span>}
          </StatDescription>
        </Stat>

        {/* What has no room for a column of its own folds under each employee's name, the state first and
            then the spend, so every figure stays on screen without a sideways scroll. */}
        <FinanceSection title={S.company.finance.spendTree}>
          <Table className="@max-3xl/main:table-fixed">
            <TableHeader>
              <TableRow>
                <TableHead>{S.company.calendar.employee}</TableHead>
                <TableHead className="@max-3xl/main:hidden">
                  <span className="inline-flex items-center gap-1">
                    {S.company.finance.cumulative}
                    <InfoPopover subject={S.company.finance.cumulative}>
                      {S.company.finance.cumulativeInfo}
                    </InfoPopover>
                  </span>
                </TableHead>
                <TableHead className="@max-4xl/main:hidden">{S.company.status}</TableHead>
                <TableHead className="text-end @max-3xl/main:w-32">
                  {S.company.finance.budget}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map(({ employee, depth }) => {
                const editing = editingId === employee.agentId;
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
                // Three tracks, the same in every row: the bar, the figure and the warning's own slot,
                // kept when it is empty, so the bars are one length and the figures one column.
                const spendCell = employee.cumulative > 0 && (
                  <div className="flex min-w-0 items-center gap-2 @3xl/main:min-w-40">
                    <span className="min-w-0 flex-1">
                      {employee.budget !== undefined && (
                        <SpendBar
                          label={spendLabel(employee.cumulative, employee.budget, employee.ratio)}
                          {...(employee.ratio !== undefined ? { ratio: employee.ratio } : {})}
                        />
                      )}
                    </span>
                    <span className="shrink-0 text-end font-medium tabular-nums @3xl/main:min-w-20">
                      {formatOrgMoney(employee.cumulative, currency)}
                    </span>
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      <BudgetMark tone={tone} />
                    </span>
                  </div>
                );
                const state = states.get(employee.agentId);
                // A pause has its mark beside the amount.
                const stateWord = state && (S.company.employeeStates[state] ?? state);
                const stateCell =
                  state === "running" ? (
                    <Status status="running">
                      <StatusIcon />
                      <StatusLabel>{stateWord}</StatusLabel>
                    </Status>
                  ) : (
                    <span className="text-xs text-muted-foreground">{stateWord}</span>
                  );
                return (
                  <TableRow key={employee.agentId}>
                    {/* The budget's box is wider than its folded column: there it opens below the name,
                        in room that this cell keeps for it. */}
                    <TableCell className={editing ? "@max-3xl/main:pb-20" : ""}>
                      <div className="flex min-w-0 items-center gap-2">
                        <Indent depth={depth} />
                        <EmployeeAvatar
                          id={employee.agentId}
                          size={24}
                          className="shrink-0 rounded-md"
                        />
                        <Tooltip>
                          <TooltipTrigger
                            render={
                              <div data-tooltip-owned="" className="flex min-w-0 flex-1 flex-col">
                                <span className="flex min-w-0 items-center gap-1.5 font-medium">
                                  <span className="min-w-0 truncate">{employee.name}</span>
                                  {employee.reportsTo === null &&
                                    employee.title.trim().toLowerCase() !== "ceo" && (
                                      <Badge variant="secondary" className="shrink-0">
                                        {S.company.ceo}
                                      </Badge>
                                    )}
                                </span>
                                <span className="truncate text-xs text-muted-foreground @max-3xl/main:whitespace-normal">
                                  {leads.has(employee.agentId)
                                    ? `${employee.title} · ${S.company.finance.withReports}`
                                    : employee.title}
                                </span>
                                <div className="@4xl/main:hidden @max-3xl/main:whitespace-normal">
                                  {stateCell}
                                </div>
                                <div className="@3xl/main:hidden">{spendCell}</div>
                              </div>
                            }
                          />
                          <TooltipContent className="wrap-anywhere">
                            {[employee.name, rowHint].filter(Boolean).join(" · ")}
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    </TableCell>
                    <TableCell className="@max-3xl/main:hidden">{spendCell}</TableCell>
                    <TableCell className="@max-4xl/main:hidden">{stateCell}</TableCell>
                    <TableCell className="relative text-end">
                      {editing ? (
                        <div className="@max-3xl/main:absolute @max-3xl/main:end-2 @max-3xl/main:bottom-2">
                          <BudgetEditor
                            initial={employee.budget}
                            name={employee.name}
                            currency={currency}
                            busy={busy}
                            onSave={(value) => void saveBudget(employee.agentId, value)}
                            onCancel={() => setEditingId(null)}
                          />
                        </div>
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
                                className="-me-2 tabular-nums"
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
        </FinanceSection>

        {series.length > 0 && (
          <FinanceSection title={S.company.finance.trend} info={S.company.finance.trendInfo}>
            <RequestsChart
              label={S.company.finance.trend}
              series={series}
              entities={[
                {
                  label: S.company.finance.kpiTotal,
                  requests: series.map((day) => day.requests),
                  completed: series.map((day) => day.completed),
                  denominator: series.map((day) => day.denominator),
                  values: series.map((day) => day.cost),
                },
              ]}
              granularity="day"
              currency={currency}
              breaks={dailyBreaks(data.daily)}
              measure="cost"
              showKey={false}
            />
          </FinanceSection>
        )}

        {ticketRows.length > 0 && (
          <FinanceSection
            title={S.company.finance.ticketsTable}
            info={S.company.finance.ticketsInfo}
          >
            <Table className="@max-3xl/main:table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead>{S.nav.org.tickets}</TableHead>
                  <TableHead className="@max-3xl/main:hidden">{S.company.status}</TableHead>
                  <TableHead className="text-end @max-3xl/main:w-32">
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
                        <div className="flex min-w-0 items-center gap-1">
                          <Indent depth={depth} />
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
                            className="shrink truncate font-medium"
                            hint={[ticket.title, rowHint].filter(Boolean).join(" · ")}
                            onClick={() => openTicket(ticket.ticketId)}
                          >
                            <span className="block min-w-0 truncate">{ticket.title}</span>
                          </TitleButton>
                          {children > 0 && !open && (
                            <span className="shrink-0 text-xs text-muted-foreground @max-3xl/main:hidden">
                              {S.company.finance.childCount(children)}
                            </span>
                          )}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 @3xl/main:hidden">
                          <TicketStatusBadge status={ticket.status} />
                          {children > 0 && !open && (
                            <span className="text-xs text-muted-foreground">
                              {S.company.finance.childCount(children)}
                            </span>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="@max-3xl/main:hidden">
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
          </FinanceSection>
        )}
      </div>
    </OrgPage>
  );
}
