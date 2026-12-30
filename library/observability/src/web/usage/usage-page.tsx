/**
 * The Cost Center: what the Agents' work cost in a range of time, and what it went to.
 *
 * - The toolbar: the range (a trailing hour or day, 7/30/90 days, or two dates of one's own, whose
 *   picker shows beside it only then), the Agent and the model it is narrowed to, and at its end
 *   the currency. The range alone decides the precision of the chart.
 * - One card: the answer (cost-answer.tsx) over one chart of every bucket in the range. Two
 *   switches say what its bars count (cost, Tokens, requests) and what they are split by (Agent,
 *   model; Tokens also by kind). It opens on the cost, or on the Tokens while nothing has a price.
 * - What it went to, most first (cost-ranking.tsx), by the same two switches and in the same hues.
 * - The tool requests, while there were any, and the errors, while there were any.
 *
 * The Token figures count chat turns only: a tool request a plugin made (an image, a
 * transcription, a search) is a request and a cost like any other, but its Tokens are MMSP's units.
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import type { ModelRefDto, UsageResponse } from "@prismshadow/penguin-server/api";
import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
  AgentAvatar,
  agentColorOf,
  kindColorOf,
  Card,
  CardContent,
  DatePicker,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  PageHeader,
  PageHeaderContent,
  PageHeaderTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Segmented,
  SegmentedItem,
  Skeleton,
} from "@prismshadow/penguin-kit";
import { ChartColumnIcon, CircleAlertIcon, WrenchIcon } from "lucide-react";
import * as api from "@prismshadow/penguin-web/internal";
import {
  useUpdateBadges,
  dismissTodo,
  refreshProjectTodos,
  S,
  useDocumentTitle,
  formatMoney,
  humanizeTokens,
  scoped,
  scopedValue,
  type Scoped,
  useOpenedInProject,
  useProject,
  agentDisplayName,
  useTheme,
  cacheHitRate,
  formatPercent,
  rateSeries,
  useAgentAvatarSrc,
  entitySlots,
  MAX_NAMED_SERIES,
  isoDate,
  presetDefaultGranularity,
  presetRange,
  presetTsWindow,
  rangeDays,
  type EntityCounts,
  type RangePreset,
  ReadFailed,
} from "@prismshadow/penguin-web/internal";
import { ModelMark, ModelName } from "@prismshadow/penguin-web/internal-hub";
import {
  catalogEntryFor,
  providerInfo,
} from "@prismshadow/penguin-library-model/model-catalog/catalog";
import {
  RequestsChart,
  TOKEN_COLOR,
  TOKEN_KEYS,
  TokenBarChart,
  bucketLabel,
  chartsSoon,
  entityColor,
  type UsageMeasure,
} from "./usage-charts";
import { CostAnswer } from "./cost-answer";
import { CostRanking, type RankedRow } from "./cost-ranking";
import { outsideConversations } from "./outside-conversations";
import { ErrorsPanel } from "./errors-panel";
import { SettledHeight, formatRate } from "./chart-parts";
import { ToolRequests } from "./tool-requests";
import { CurrencySelect } from "./currency-select";

/**
 * The value of a filter's "all" item. Base UI's Select reads an empty value as no selection and
 * marks its trigger as a placeholder (muted ink), but "All agents" is a choice like any other, so
 * it takes a value of its own; the filter state keeps "" for it. A NUL cannot be in an Agent id.
 */
const ALL = "\u0000all";

/** What the chart's bars are split by; Tokens also by their kind. */
type Split = "agent" | "model" | "kind";

const total = (values: readonly (number | null)[]) =>
  values.reduce<number | null>((sum, v) => (v === null ? sum : (sum ?? 0) + v), null);

/**
 * The range the dashboard last read: the preset and the bounds it resolved to at load time —
 * the two trailing presets add their instant pair (see `loaded` in the page).
 */
interface LoadedRange {
  preset: RangePreset;
  from: string;
  to: string;
  fromTs?: string;
  toTs?: string;
}

/** The `?agentId=` deep link as a filter of the Project the page was opened in; none without either. */
function linkedAgentFilter(
  agentId: string | null,
  projectId: string | null,
): Scoped<string> | null {
  return agentId === null || agentId === "" || projectId === null
    ? null
    : scoped(projectId, agentId);
}

/** All of the page under its title. */
function UsageOverview() {
  const rangeNameId = useId();
  const rangeFieldId = useId();
  const { currency } = useTheme();
  const avatarSrc = useAgentAvatarSrc();
  /** The measure the person pressed; until then it follows whether there is a cost to show. */
  const [pickedMeasure, setMeasure] = useState<UsageMeasure | null>(null);
  const [pickedSplit, setSplit] = useState<Split>("agent");
  const { currentProject, agents } = useProject();
  /**
   * An Agent as the page names it: its display name, as the Agents page and Tasks write it, in
   * the UI face; its id only for an Agent the Project no longer lists.
   */
  const agentName = (agentId: string): string => {
    const agent = agents.find((a) => a.agentId === agentId);
    return agent === undefined ? agentId : agentDisplayName(agent);
  };
  /** The Cost Center trail's raised badge, or undefined — the errors panel's notice clears it. */
  const todo = useUpdateBadges().todos.errors;
  const projectId = currentProject?.projectId ?? null;

  // ?agentId= deep link (from the Agents page's "cost" entry point): the URL
  // parameter is the single source of truth for this filter — including
  // clearing it (/usage?agentId=A → clicking nav to /usage doesn't remount,
  // so the filter must be reset); manually changing the filter doesn't write
  // back to the URL (consistent with the existing convention that the model
  // / date filters likewise don't enter the URL — the effect never overrides a manual selection when the parameter is unchanged).
  const [searchParams] = useSearchParams();
  const paramAgentId = searchParams.get("agentId");
  // The filter names an Agent of the Project it was chosen in — the deep link's belongs to the
  // Project the page was opened in — and is read only under that Project (lib/project-scope.ts):
  // after a Project switch the page is unfiltered, rather than asking the new Project about an
  // Agent of the old one.
  const openedIn = useOpenedInProject(projectId);
  const [agentFilterRead, setAgentFilterRead] = useState<Scoped<string> | null>(() =>
    linkedAgentFilter(paramAgentId, openedIn),
  );
  // The deep link is applied again when it changes, and once the Project it belongs to is known
  // — in the render that sees the change, so no read goes out with the filter it replaces.
  const [linkSeen, setLinkSeen] = useState({ paramAgentId, openedIn });
  if (linkSeen.paramAgentId !== paramAgentId || linkSeen.openedIn !== openedIn) {
    setLinkSeen({ paramAgentId, openedIn });
    setAgentFilterRead(linkedAgentFilter(paramAgentId, openedIn));
  }
  const agentFilter = scopedValue(agentFilterRead, projectId) ?? "";
  const setAgentFilter = (agentId: string) =>
    setAgentFilterRead(agentId === "" || projectId === null ? null : scoped(projectId, agentId));
  // Model filtering is a **paired reference** (the same model_id can coexist
  // under multiple providers); the dropdown's option value uses the
  // candidate's index rather than a concatenated string — the reference is always passed as a pair, never concatenated into an id.
  const [modelFilter, setModelFilter] = useState<ModelRefDto | null>(null);
  // Date range: a trailing window (last hour / last 24 hours), a calendar
  // preset (7/30/90 days), or a custom from/to pair — plus the time-series
  // precision. A range change keeps the precision when the new preset still
  // offers it, otherwise snaps to the preset's default.
  // A link says how far back its own figure counts (`?range=30d`), and the page opens there.
  const linked = searchParams.get("range") === "30d" ? "30d" : "7d";
  const [preset, setPreset] = useState<RangePreset>(linked);
  const [from, setFrom] = useState(() => presetRange(linked, new Date()).from);
  const [to, setTo] = useState(() => presetRange(linked, new Date()).to);
  const applyRange = (nextPreset: RangePreset, nextFrom: string, nextTo: string) => {
    setPreset(nextPreset);
    setFrom(nextFrom);
    setTo(nextTo);
  };
  // The page stays while others are on screen, so another link can reach it: as for the Agent.
  const [rangeSeen, setRangeSeen] = useState(linked);
  if (rangeSeen !== linked) {
    setRangeSeen(linked);
    const next = presetRange(linked, new Date());
    applyRange(linked, next.from, next.to);
  }
  /** The dashboard's answer, tagged with the Project it was read for. */
  const [dataRead, setData] = useState<Scoped<UsageResponse> | null>(null);
  const data = scopedValue(dataRead, projectId);
  /**
   * The Project's models as the last answer listed them (Project-wide, never filtered). The
   * model filter's options are indices into this list, and it must outlive the reload a pick
   * starts: read from `data`, which is cleared while the next answer is on its way, the list
   * emptied under the pick, the select fell back to "all models" and the filter never applied.
   */
  const [modelsRead, setModels] = useState<Scoped<ModelRefDto[]> | null>(null);
  /**
   * The range the dashboard actually READ, which is not always the one the picker holds. A
   * trailing preset computes its window at load time and deliberately leaves `from`/`to` on
   * whatever the last calendar preset put there, so the two diverge the moment "last hour" is
   * chosen. The error panel pages against this range and, for an owner, DELETES against it —
   * so it has to be the range whose rows are on screen, never the stale pair behind them. The
   * memo below reads its primitives one by one so it holds its identity across a reload that
   * changes nothing (the panel's fetch effect depends on that identity).
   */
  const [loaded, setLoaded] = useState<LoadedRange>(() => ({ preset, from, to }));
  /** Why the newest read failed; it stands until one succeeds. */
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null);

  /** Dashboard reads so far: only the newest one's answer is applied. */
  const asked = useRef(0);
  const load = useCallback(async () => {
    if (!projectId) return;
    const ask = ++asked.current;
    // The notice must acknowledge the errors fetched for this visit, not the timestamp
    // cached when the app started; otherwise those errors return as unread after a reload.
    refreshProjectTodos(projectId);
    try {
      // The trailing presets recompute their window at load time, so a reload
      // keeps trailing "now"; the calendar presets use the stored date pair.
      const range =
        preset === "1h" || preset === "1d" ? presetTsWindow(preset, new Date()) : { from, to };
      const res = await api.getUsage(projectId, {
        ...range,
        // The detail table has been removed, superseded by the charts above; groupBy is still a required query parameter, fixed to group by date.
        groupBy: "date",
        // The range picks the precision — there is no separate control, and this
        // is the only place the choice is made (see presetDefaultGranularity).
        granularity: presetDefaultGranularity(preset, rangeDays(from, to)),
        ...(agentFilter ? { agentId: agentFilter } : {}),
        ...(modelFilter ? { provider: modelFilter.provider, modelId: modelFilter.modelId } : {}),
      });
      // A late answer — for the Project just left, or for filters changed since — is dropped.
      if (ask !== asked.current) return;
      setData(scoped(projectId, res));
      setModels(scoped(projectId, res.models));
      setLoaded({ preset, ...range });
      setFailed(null);
    } catch (e) {
      if (ask === asked.current) setFailed({ cause: e });
    }
  }, [projectId, preset, from, to, agentFilter, modelFilter?.provider, modelFilter?.modelId]);

  useEffect(() => {
    setData(null);
    setFailed(null);
    void load();
  }, [load]);

  // The error panel pages against this filter and depends on the object's identity, so it is
  // built once per filter value rather than fresh on every render — a new object each render
  // would refetch the current page on any unrelated state change (hovering a chart bucket).
  // Built from the range the dashboard read (see `loaded`), not from the picker's state: the
  // panel's rows, its later pages and its clear all have to name one same set. The model
  // filter is deliberately absent: it never applied to errors.
  const errorFilters = useMemo(
    () => ({
      from: loaded.from,
      to: loaded.to,
      ...(loaded.fromTs !== undefined && loaded.toTs !== undefined
        ? { fromTs: loaded.fromTs, toTs: loaded.toTs }
        : {}),
      ...(agentFilter ? { agentId: agentFilter } : {}),
    }),
    [loaded.from, loaded.to, loaded.fromTs, loaded.toTs, agentFilter],
  );

  if (!projectId) return null;

  // Model filter candidates and the currently selected item's index (the option value uses the index, avoiding concatenating an id as the key).
  const modelOptions = data?.models ?? scopedValue(modelsRead, projectId) ?? [];
  // A model is named by its catalog name; where two providers sell one name, the provider joins
  // it, so the filter and the requests chart never show two identical labels.
  const modelName = (ref: ModelRefDto) =>
    catalogEntryFor(ref.provider, ref.modelId)?.displayName ?? ref.modelId;
  const refs = new Map<string, ModelRefDto>();
  for (const ref of [...modelOptions, ...(data?.byModelSeries ?? [])]) {
    refs.set(`${ref.provider}\u0000${ref.modelId}`, ref);
  }
  const nameCount = new Map<string, number>();
  for (const ref of refs.values()) {
    const name = modelName(ref);
    nameCount.set(name, (nameCount.get(name) ?? 0) + 1);
  }
  const modelLabel = (ref: ModelRefDto) => {
    const name = modelName(ref);
    return (nameCount.get(name) ?? 0) > 1
      ? S.models.modelInGroup(name, providerInfo(ref.provider)?.label ?? ref.provider)
      : name;
  };
  const selectedModelIndex = modelFilter
    ? modelOptions.findIndex(
        (m) => m.provider === modelFilter.provider && m.modelId === modelFilter.modelId,
      )
    : -1;
  const modelFilterIndex = selectedModelIndex >= 0 ? String(selectedModelIndex) : ALL;

  const measure: UsageMeasure =
    pickedMeasure ?? (data !== null && data.summary.total.cost === null ? "tokens" : "cost");
  // Only Tokens have kinds: another measure falls back to the Agents.
  const split: Split = pickedSplit === "kind" && measure !== "tokens" ? "agent" : pickedSplit;
  const refKey = (ref: ModelRefDto) => `${ref.provider}\u0000${ref.modelId}`;
  const isFiltered = (ref: ModelRefDto) =>
    modelFilter === null || refKey(ref) === refKey(modelFilter);
  // The two series ignore their own dimension's filter; the page shows what the filter leaves.
  const agentSeries = (data?.byAgentSeries ?? []).filter(
    (s) => agentFilter === "" || s.agentId === agentFilter,
  );
  const modelSeries = (data?.byModelSeries ?? []).filter(isFiltered);
  const outside =
    agentFilter === "" ? outsideConversations(data?.series ?? [], data?.byAgentSeries ?? []) : null;
  const unpriced = modelSeries
    .filter((s) => s.hasUncosted)
    .map(({ provider, modelId }) => ({
      provider,
      modelId,
      name: modelLabel({ provider, modelId }),
    }));

  // One list for the chart and for the ranking, most first by what is counted. An Agent has the colour
  // of its penguin and a model the one of its name, unless two of them would then look the same.
  const entries = (
    split === "model"
      ? modelSeries.map((s) => ({
          key: refKey(s),
          label: modelLabel(s),
          mark: <ModelMark provider={s.provider} modelId={s.modelId} name={modelName(s)} />,
          series: s,
        }))
      : [
          ...agentSeries.map((s) => ({
            key: s.agentId,
            label: agentName(s.agentId),
            mark: <AgentAvatar id={s.agentId} src={avatarSrc(s.agentId)} size={16} />,
            series: s,
          })),
          ...(outside === null
            ? []
            : [
                {
                  key: "",
                  label: S.usage.outsideConversations,
                  mark: <WrenchIcon aria-hidden size={16} className="text-muted-foreground" />,
                  series: outside,
                },
              ]),
        ]
  )
    .map((e) => ({ ...e, amount: total(e.series[measure]) }))
    .sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1));
  const slots = entitySlots(
    entries.slice(0, MAX_NAMED_SERIES).map((e) => e.key),
    split === "model" ? (data?.models ?? []).map(refKey) : (data?.agentIds ?? []),
    split === "model" ? kindColorOf : agentColorOf,
  );
  const entities: EntityCounts[] = entries.map((e, i) => ({
    label: e.label,
    ...(i < slots.length ? { slot: slots[i] } : {}),
    requests: e.series.requests,
    completed: e.series.completed,
    denominator: e.series.denominator,
    ...(measure === "requests" ? {} : { values: e.series[measure] }),
  }));

  const measureName = { cost: S.common.cost, tokens: S.usage.tokens, requests: S.usage.requests };
  const splitName = { agent: S.usage.byAgent, model: S.usage.byModel, kind: S.usage.byKind };
  // The ranked figure stands last, over the bars' scale; the others lead up to it.
  const order = (["requests", "tokens", "cost"] as const).filter((m) => m !== measure);
  const rankedColumns = [
    S.usage.successRate,
    ...order.map((m) => measureName[m]),
    measureName[measure],
  ];
  const ranked: RankedRow[] = entries.map((e, i) => {
    const figure = {
      requests: String(total(e.series.requests) ?? 0),
      tokens: humanizeTokens(total(e.series.tokens) ?? 0),
      cost: (() => {
        const cost = total(e.series.cost);
        return cost === null ? S.usage.noPrice : formatMoney(cost, currency);
      })(),
    };
    const rate = rateSeries({
      completed: [total(e.series.completed) ?? 0],
      denominator: [total(e.series.denominator) ?? 0],
    })[0];
    return {
      key: e.key,
      name: e.label,
      mark: e.mark,
      color: entityColor({ slot: slots[i], other: i >= slots.length }, i),
      // One alone keeps its own name in the chart, so nothing needs marking here either.
      rest: i >= slots.length && entries.length - slots.length > 1,
      value: e.amount ?? 0,
      figures: [formatRate(rate), ...order.map((m) => figure[m]), figure[measure]],
    };
  });
  const series = data?.series ?? [];
  const kindTotal = (kind: (typeof TOKEN_KEYS)[number]) => total(series.map((p) => p[kind])) ?? 0;
  const kinds = {
    columns: [S.usage.legendHitRate, S.usage.tokens],
    rows: TOKEN_KEYS.map((kind) => ({
      key: kind,
      name: bucketLabel(kind),
      color: TOKEN_COLOR[kind],
      value: kindTotal(kind),
      // The one rate of the range belongs to what was read from the cache.
      figures: [
        kind === "cacheRead"
          ? formatPercent(cacheHitRate(kindTotal("cacheRead"), kindTotal("cacheWrite")))
          : "",
        humanizeTokens(kindTotal(kind)),
      ],
    })).sort((a, b) => b.value - a.value),
  };
  const chartName = S.usage.chartName(measureName[measure], splitName[split]);
  const rangeItems: { value: RangePreset; label: string }[] = [
    { value: "1h", label: S.usage.rangeHour },
    { value: "1d", label: S.usage.rangeDay },
    { value: "7d", label: S.usage.range7d },
    { value: "30d", label: S.usage.range30d },
    { value: "90d", label: S.usage.range90d },
    { value: "custom", label: S.usage.rangeCustom },
  ];
  const agentIds = data?.agentIds ?? [];
  const agentItems = [
    { value: ALL, label: S.usage.filterAllAgents },
    // The deep-linked agent must still show as the selected option even if it has no usage records yet (not in agentIds)
    ...(agentFilter && !agentIds.includes(agentFilter)
      ? [{ value: agentFilter, label: agentName(agentFilter) }]
      : []),
    ...agentIds.map((a) => ({ value: a, label: agentName(a) })),
  ];
  const modelItems = [
    { value: ALL, label: S.usage.filterAllModels, model: null },
    ...modelOptions.map((m, i) => ({ value: String(i), label: modelLabel(m), model: m })),
  ];

  const rangeSelect = (
    <Select
      items={rangeItems}
      value={preset}
      onValueChange={(v) => {
        const next = (v ?? "7d") as RangePreset;
        if (next === "7d" || next === "30d" || next === "90d") {
          const r = presetRange(next, new Date());
          applyRange(next, r.from, r.to);
        } else {
          // Trailing windows compute their bounds at load time; custom keeps the dates picked.
          applyRange(next, from, to);
        }
      }}
    >
      <SelectTrigger size="sm" className="w-28 max-sm:flex-1" aria-label={S.usage.rangeLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {rangeItems.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  return (
    <>
      {/* The toolbar: the range (and, for a custom one, its two dates), then the two filters.
          The filters carry no outside label: the "all …" item names what each one picks.
          The currency is at the other end. The two filters give way before the row breaks, so
          that it is one row beside the open sidebar too. */}
      <div className="flex flex-wrap items-center gap-2">
        {rangeSelect}
        {preset === "custom" && (
          /* Named "Range dates" and then the span it shows: an aria-label would put the name
             in place of the dates, so the field is labelled by the word and by itself. */
          <>
            <span id={rangeNameId} hidden>
              {S.usage.rangeDates}
            </span>
            <DatePicker
              mode="range"
              size="sm"
              id={rangeFieldId}
              aria-labelledby={`${rangeNameId} ${rangeFieldId}`}
              required
              className="w-auto max-w-full"
              value={{ from, to }}
              max={isoDate(new Date())}
              onValueChange={(range) => applyRange("custom", range.from, range.to)}
            />
          </>
        )}
        <Select
          items={agentItems}
          value={agentFilter || ALL}
          onValueChange={(v) => setAgentFilter(v == null || v === ALL ? "" : v)}
        >
          <SelectTrigger
            size="sm"
            className="flex-1 sm:max-w-36 sm:min-w-24"
            aria-label={S.usage.filterAllAgents}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {agentItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          items={modelItems}
          value={modelFilterIndex}
          onValueChange={(i) =>
            setModelFilter(i == null || i === ALL ? null : (modelOptions[Number(i)] ?? null))
          }
        >
          <SelectTrigger
            size="sm"
            className="flex-1 sm:max-w-36 sm:min-w-24"
            aria-label={S.usage.filterAllModels}
          >
            <SelectValue>
              {selectedModelIndex >= 0 && modelFilter ? (
                <ModelName {...modelFilter} name={modelName(modelFilter)}>
                  {modelLabel(modelFilter)}
                </ModelName>
              ) : (
                S.usage.filterAllModels
              )}
            </SelectValue>
          </SelectTrigger>
          <SelectContent>
            {modelItems.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.model && (
                  <ModelMark {...item.model} name={modelName(item.model)} className="self-center" />
                )}
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {/* Not a filter: it stands at the row's end, over the totals it is read in. */}
        <div className="ms-auto flex max-sm:flex-1">
          <CurrencySelect />
        </div>
      </div>

      {/* Last stop on the Cost Center trail, in the shape all four dismissible trails use:
          under the title. It counts the probe's own trailing window (use-project-todos.ts), not
          the filters above, so it says what the badge is about, and while a filter is set it says
          so ("across the Project"). "Read", not "done": a past error cannot be updated, so the
          notice offers the dismissal alone. */}
      {todo && (
        <Alert>
          <CircleAlertIcon />
          <AlertTitle>
            {agentFilter || modelFilter
              ? S.usage.unexpectedErrorsProject(todo.count)
              : S.todo.unexpectedErrors(todo.count)}
          </AlertTitle>
          <AlertAction>
            <Button
              variant="outline"
              size="sm"
              onClick={() => dismissTodo(projectId, "errors", todo.signature)}
            >
              {S.todo.markRead}
            </Button>
          </AlertAction>
        </Alert>
      )}

      {failed !== null && (
        <ReadFailed
          title={S.readFailed.usage}
          cause={failed.cause}
          context={{ what: "the Cost Center could not be loaded" }}
          onRetry={load}
        />
      )}

      {data !== null && data.summary.total.requests === 0 ? (
        <NoUsage
          ever={data.models.length > 0}
          onClearFilters={
            agentFilter || modelFilter
              ? () => {
                  setAgentFilter("");
                  setModelFilter(null);
                }
              : undefined
          }
        />
      ) : data !== null ? (
        <>
          <Card className="min-w-0">
            <CardContent className="flex min-w-0 flex-col gap-4">
              {/* Its figures rewrap as a narrow page widens or narrows (a sidebar fold): the block
                  follows its height, so the chart under it glides. */}
              <SettledHeight swapKey="answer">
                <CostAnswer
                  range={
                    loaded.preset === "1h"
                      ? S.usage.spanHour
                      : loaded.preset === "1d"
                        ? S.usage.spanDay
                        : (loaded.preset === "custom" ? S.usage.spanChosen : S.usage.spanDays)(
                            rangeDays(loaded.from, loaded.to),
                          )
                  }
                  total={data.summary.total}
                  before={
                    data.summary.before === undefined
                      ? null
                      : {
                          bucket: data.summary.before,
                          name:
                            loaded.preset === "1h"
                              ? S.usage.hourBefore
                              : S.usage.daysBefore(
                                  loaded.preset === "1d" ? 1 : rangeDays(loaded.from, loaded.to),
                                ),
                        }
                  }
                  today={data.summary.today}
                  series={series}
                  unpriced={unpriced}
                  currency={currency}
                >
                  <Segmented
                    size="sm"
                    aria-label={S.usage.measureLabel}
                    value={measure}
                    onValueChange={(v) => setMeasure(v as UsageMeasure)}
                  >
                    {(["cost", "tokens", "requests"] as const).map((m) => (
                      <SegmentedItem key={m} value={m}>
                        {measureName[m]}
                      </SegmentedItem>
                    ))}
                  </Segmented>
                  <Segmented
                    size="sm"
                    aria-label={S.usage.splitLabel}
                    value={split}
                    onValueChange={(v) => setSplit(v as Split)}
                  >
                    {(measure === "tokens"
                      ? (["agent", "model", "kind"] as const)
                      : (["agent", "model"] as const)
                    ).map((by) => (
                      <SegmentedItem key={by} value={by}>
                        {splitName[by]}
                      </SegmentedItem>
                    ))}
                  </Segmented>
                </CostAnswer>
              </SettledHeight>
              {split === "kind" ? (
                <TokenBarChart label={chartName} series={series} granularity={data.granularity} />
              ) : (
                <RequestsChart
                  label={chartName}
                  series={series}
                  entities={entities}
                  granularity={data.granularity}
                  measure={measure}
                  currency={currency}
                />
              )}
            </CardContent>
          </Card>
          <CostRanking
            title={S.usage.rankTitle(splitName[split])}
            head={splitName[split]}
            columns={split === "kind" ? kinds.columns : rankedColumns}
            rows={split === "kind" ? kinds.rows : ranked}
            restLabel={S.usage.legendOther(ranked.length - slots.length)}
          />
        </>
      ) : failed === null ? (
        <Skeleton aria-busy className="h-96" />
      ) : null}

      {/* Tool requests over the range, by what they were for (only while there are any). */}
      {data && data.tools.length > 0 && (
        <Section>
          <SectionHeader>
            <SectionTitle>{S.usage.toolRequests}</SectionTitle>
          </SectionHeader>
          <SectionContent>
            <ToolRequests tools={data.tools} currency={currency} />
          </SectionContent>
        </Section>
      )}

      {data && data.errors.total > 0 && (
        <ErrorsPanel
          errors={data.errors}
          projectId={projectId}
          filters={errorFilters}
          preset={loaded.preset === "custom" ? undefined : loaded.preset}
          modelUnfiltered={modelFilter !== null}
          // Clearing the log is a Project-level management operation, gated on the owner by
          // the route; a member reads the panel without the action.
          canClear={currentProject?.role === "owner"}
          // Reload both the table and its notice after clearing the log.
          onCleared={() => {
            void load();
          }}
        />
      )}
    </>
  );
}

/**
 * No request to show. A filter may be what hides them, so the way out is to clear it; without one it
 * is the range, or nothing was ever used.
 */
function NoUsage({ ever, onClearFilters }: { ever: boolean; onClearFilters?: () => void }) {
  const [title, body] = onClearFilters
    ? [S.usage.emptyFilteredTitle, undefined]
    : ever
      ? [S.usage.emptyRangeTitle, S.usage.emptyRangeBody]
      : [S.usage.emptyEverTitle, S.usage.emptyEverBody];
  return (
    <Empty>
      <EmptyHeader>
        <EmptyMedia variant="icon">
          <ChartColumnIcon />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        {body !== undefined && <EmptyDescription>{body}</EmptyDescription>}
      </EmptyHeader>
      {onClearFilters && (
        <EmptyContent>
          <Button variant="outline" size="sm" onClick={onClearFilters}>
            {S.usage.clearFilters}
          </Button>
        </EmptyContent>
      )}
    </Empty>
  );
}

export function UsagePage() {
  useDocumentTitle(S.usage.title);
  useEffect(chartsSoon, []);
  return (
    // The dashboard block's frame: the page scrolls (its rows keep their height), and they
    // answer the width they are given.
    <div data-pane-scroller className="@container/main h-full overflow-y-auto">
      <div className="flex flex-col gap-4 p-4 md:gap-6 lg:p-6">
        <PageHeader>
          <PageHeaderContent>
            <PageHeaderTitle>{S.usage.title}</PageHeaderTitle>
          </PageHeaderContent>
        </PageHeader>
        <UsageOverview />
      </div>
    </div>
  );
}
