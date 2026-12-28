/**
 * Usage statistics query.
 *
 * Cost is **computed in real time**: usage_records only stores Tokens (pricing may
 * be added later), so at query time each Model's cost is converted using the
 * current Project's configured pricing — the repo returns raw Token totals broken
 * down by `(provider, model_id)` paired reference, and this service looks up each
 * reference's price once and folds it into cost / hasUncosted (if a Model has no
 * pricing, its consumption is excluded from cost and hasUncosted is flagged).
 * Summary cards (today / last 7 days / cumulative), grouped aggregation (date /
 * agent / model / session, with the session dimension supporting agentId drill-down
 * filtering), and the zero-filled time series the cost center's charts draw.
 * Tool requests — a plugin's requests through ProjectModelRequests, the rows with a
 * `purpose` — are requests and cost like any other, but their Tokens are MMSP's units (a
 * search counts as 1,000), so the summary and series Token figures count chat turns only
 * and the tool requests are listed apart, by purpose, with their count and cost. The
 * per-Agent and per-Session views skip a tool request made with no Session.
 * Server-side error statistics (error_records) ride along on the same response:
 * the statistics center fetches everything in one request, and filters are
 * naturally shared; unattributed errors (login failures, process crashes, and other
 * errors with no Project context) are visible only to admins, see the ErrorsRepo
 * file header.
 */
import type {
  UsageGroupBy,
  UsageQuery,
  UsageErrorsQuery,
  UsageErrorsClearQuery,
  UsageEntitySeriesCounts,
  UsageBucket,
  UsageErrors,
  UsageErrorsPage,
  UsageGranularity,
  UsageGroupRow,
  UsageModelTotals,
  UsageResponse,
  UsageSeriesPoint,
  UsageToolRow,
  ErrorLog,
  UsageQueries,
  UsageStore,
} from "./observability.js";
import type { Clock } from "@prismshadow/penguin-library-sys";
import type { CostParts } from "@prismshadow/penguin-library-trace";
import type { ErrorFilter } from "./repos/errors.js";
import { offPeakScheduledRefs } from "@prismshadow/penguin-library-model/model-catalog/catalog";
import type {
  UsageModelSums,
  UsageGroupModelSums,
  UsageSeriesModelSums,
  UsageToolModelSums,
  UsageFilter,
  PeakTier,
} from "./repos/usage.js";
import {
  enumerateBuckets,
  enumerateTsBuckets,
  formatLocalDate,
  localDateMinusDays,
} from "./dates.js";
import {
  ratesAt,
  requestCostUsd,
  requestCostParts,
  sumCostParts,
  ZERO_COST_PARTS,
  type PricingLookup,
  type TieredRates,
} from "@prismshadow/penguin-library-trace/cost";
import { badRequest } from "@prismshadow/penguin-library-http/validate";
import { Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ProjectConfigStore } from "@prismshadow/penguin-library-project";
import type { ModelOffPeakSchedules } from "@prismshadow/penguin-library-model";

/**
 * Number of most-recent rows kept in the error detail table. Also the page size the whole
 * feature runs on, but nothing needs to hard-code it: `errors.recent` is exactly this many rows
 * whenever a second page exists, so the client derives its page size from the response instead
 * of holding a constant that could drift out of step with this one.
 */
const ERROR_RECENT_N = 10;

// The pricing vocabulary and the cost math moved to the trace domain package
// (@prismshadow/penguin-library-trace/cost, services+http+cli restack S9) — the usage
// queries and the trace analysis price their records with the same helpers. Re-exported
// so this subpath's importers keep their spelling.
export type { PricingRates, TieredRates } from "@prismshadow/penguin-library-model";
export type { PricingLookup } from "@prismshadow/penguin-library-trace/cost";
export {
  requestCostUsd,
  ZERO_COST_PARTS,
  requestCostParts,
  sumCostParts,
  ratesAt,
} from "@prismshadow/penguin-library-trace/cost";

/** One page of the error detail table (see {@link UsageService.queryErrors}). */

/**
 * What a clear removes (see {@link UsageService.clearErrors}): the panel's own range — dates,
 * and the trailing window when one is on — and Agent, read with the same admin visibility the
 * panel has. No `kind`: the panel offers no such control, so a clear has no narrowing the
 * reader could have seen.
 */

/** Cost formula: the buckets at the tier these Tokens ran in, modality by modality (core usageCostUsd). */
function costOf(sums: UsageModelSums, tiered: TieredRates): number {
  return requestCostUsd(sums, sums.peak ? tiered.peak : tiered.offPeak);
}

/** {@link costOf} split by bucket, at the same tier. */
function costPartsOf(sums: UsageModelSums, tiered: TieredRates): CostParts {
  return requestCostParts(sums, sums.peak ? tiered.peak : tiered.offPeak);
}

/** In-process Map key for a paired reference (\0-separated, the same style as session-manager's agentKey; never persisted). */
function refKey(provider: string, modelId: string): string {
  return `${provider}\0${modelId}`;
}

@Component()
export class UsageService implements UsageQueries {
  @Use() private readonly usage!: UsageStore;
  @Use() private readonly errors!: ErrorLog;
  @Use() private readonly projectConfig!: ProjectConfigStore;
  @Use() private readonly clock!: Clock;
  /** The platform schedules Penguin Go's sync stored; optional for narrow service tests. */
  @Use() private readonly offPeakSchedules?: ModelOffPeakSchedules;
  private lookupPricing: PricingLookup = (projectId, provider, modelId) =>
    this.projectConfig.getPricing(projectId, provider, modelId);

  /**
   * The time-based schedules a Project's usage is split by, as the aggregations want them: the
   * platform's stored ones for the rows it prices (Penguin Go's sync writes them), then the
   * catalog's.
   *
   * Split by the SCHEDULE, not by whether this Project is on the catalog's price: a Project
   * that edited the price gets one rate for both halves from {@link lookupPricing}, so the extra
   * dimension costs a row and changes no number. Doing it the other way round would need the
   * config read before the query that discovers which references occur. The platform's come
   * first because the aggregation takes the first schedule a reference matches, and a row priced
   * on the platform's schedule must be split by that one, not by the catalog's for the same id.
   */
  private tiers(projectId: string): PeakTier[] {
    const catalog = offPeakScheduledRefs().map(({ schedule, refs }) => ({
      refs,
      utcOffsetMinutes: schedule.utcOffsetMinutes,
      peakDays: schedule.peakDays,
      peakHours: schedule.peakHours,
    }));
    const platform = new Map<
      string,
      PeakTier & { refs: Array<{ provider: string; modelId: string }> }
    >();
    for (const { provider, modelId, schedule } of this.offPeakSchedules?.list(projectId) ?? []) {
      // The rate does not move the boundary, so schedules that differ only in it split as one.
      const key = JSON.stringify([
        schedule.utcOffsetMinutes,
        schedule.peakDays,
        schedule.peakHours,
      ]);
      const tier = platform.get(key) ?? {
        refs: [],
        utcOffsetMinutes: schedule.utcOffsetMinutes,
        peakDays: schedule.peakDays,
        peakHours: schedule.peakHours,
      };
      tier.refs.push({ provider, modelId });
      platform.set(key, tier);
    }
    return [...platform.values(), ...catalog];
  }

  /**
   * Period cost per session, for company mode's attribution by the sessions an organization
   * owns: sums by paired reference priced at the current rates (each half at the tier its own
   * records ran in). `unpriced` says some usage ran on a model without pricing, so the numbers
   * are a lower bound.
   */
  async costBySession(
    projectId: string,
    sessionIds: readonly string[],
    fromTs: string,
    toTs: string,
  ): Promise<{ bySession: Map<string, number>; unpriced: boolean }> {
    const bySession = new Map<string, number>();
    if (sessionIds.length === 0) return { bySession, unpriced: false };
    const rows = this.usage.groupsByModel(
      projectId,
      "session",
      { sessionIds, fromTs, toTs },
      this.tiers(projectId),
    );
    const rates = new Map<string, TieredRates | undefined>();
    let unpriced = false;
    for (const r of rows) {
      const key = refKey(r.provider, r.modelId);
      if (!rates.has(key)) {
        rates.set(key, await this.lookupPricing(projectId, r.provider, r.modelId));
      }
      const rate = rates.get(key);
      if (!rate) {
        unpriced = true;
        continue;
      }
      bySession.set(r.key, (bySession.get(r.key) ?? 0) + costOf(r, rate));
    }
    return { bySession, unpriced };
  }

  /** Daily cost of a set of sessions over a window (the organization finance trend). */
  async dailyCostForSessions(
    projectId: string,
    sessionIds: readonly string[],
    fromTs: string,
    toTs: string,
  ): Promise<Array<{ date: string; cost: number }>> {
    if (sessionIds.length === 0) return [];
    const rows = this.usage.seriesByModel(
      projectId,
      "day",
      { sessionIds, fromTs, toTs },
      this.tiers(projectId),
    );
    const rates = new Map<string, TieredRates | undefined>();
    const byDate = new Map<string, number>();
    for (const r of rows) {
      const key = refKey(r.provider, r.modelId);
      if (!rates.has(key)) {
        rates.set(key, await this.lookupPricing(projectId, r.provider, r.modelId));
      }
      const rate = rates.get(key);
      if (!rate) continue;
      byDate.set(r.key, (byDate.get(r.key) ?? 0) + costOf(r, rate));
    }
    return [...byDate.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, cost]) => ({ date, cost }));
  }

  async query(projectId: string, q: UsageQuery): Promise<UsageResponse> {
    const today = formatLocalDate(this.clock.now());
    // Top-level filter: agent + model (the cost center switches views by agent/model; the model filter is always sent as a pair).
    const base: UsageFilter = {};
    if (q.agentId !== undefined) base.agentId = q.agentId;
    if (q.provider !== undefined) base.provider = q.provider;
    if (q.modelId !== undefined) base.modelId = q.modelId;

    const win = (from?: string, to?: string): UsageFilter => ({
      ...base,
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
    });

    // Timestamp window bounds ride alongside the date range wherever the
    // selected range applies; the calendar-fixed today / last-7-days cards
    // deliberately stay date-only.
    const ts: UsageFilter = {
      ...(q.fromTs !== undefined ? { fromTs: q.fromTs } : {}),
      ...(q.toTs !== undefined ? { toTs: q.toTs } : {}),
    };
    const tiers = this.tiers(projectId);
    const todayRows = this.usage.bucketByModel(projectId, win(today, today), tiers);
    const last7dRows = this.usage.bucketByModel(
      projectId,
      win(localDateMinusDays(this.clock.now(), 6)),
      tiers,
    );
    const totalRows = this.usage.bucketByModel(projectId, { ...win(q.from, q.to), ...ts }, tiers);
    const beforeFilter = this.spanBefore(q, today);
    const beforeRows =
      beforeFilter === null
        ? null
        : this.usage.bucketByModel(projectId, { ...base, ...beforeFilter }, tiers);
    // An Agent or a Session row is that Agent's or Session's: a tool request with no Session
    // counts toward the Project's totals alone.
    const perSession = q.groupBy === "agent" || q.groupBy === "session";
    const groupRows = this.usage.groupsByModel(
      projectId,
      q.groupBy,
      { ...win(q.from, q.to), ...ts, ...(perSession ? { withSession: true } : {}) },
      tiers,
    );
    const toolRows = this.usage.toolsByModel(projectId, { ...win(q.from, q.to), ...ts }, tiers);
    // Time series at the requested precision, zero-filled over the requested
    // range, defaulting to the last 30 days when no range is given.
    const granularity = q.granularity ?? "day";
    const seriesFrom = q.from ?? localDateMinusDays(this.clock.now(), 29);
    const seriesTo = q.to ?? today;
    // The series is zero-filled over the whole effective range: cap the bucket
    // count so an arbitrary range × precision combination cannot materialize an
    // unbounded response. 500 comfortably covers every range the Web App offers
    // (90 days daily = 90, 14 days hourly = 336, a trailing hour by minute = 61).
    // Minute buckets only make sense inside a timestamp window — the trailing
    // ranges — and hour buckets switch to the window when one is given.
    let bucketKeys: string[];
    if (granularity === "minute" || (granularity === "hour" && ts.fromTs !== undefined)) {
      if (ts.fromTs === undefined || ts.toTs === undefined) {
        throw badRequest(
          "fromTs and toTs must be given together, and minute granularity requires them.",
        );
      }
      bucketKeys = enumerateTsBuckets(new Date(ts.fromTs), new Date(ts.toTs), granularity, 500);
    } else {
      bucketKeys = enumerateBuckets(seriesFrom, seriesTo, granularity, 500);
    }
    if (bucketKeys.length > 500) {
      throw badRequest(
        "Date range too wide for this granularity; narrow the range or coarsen the granularity.",
      );
    }
    const seriesRows = this.usage.seriesByModel(
      projectId,
      granularity,
      { ...win(seriesFrom, seriesTo), ...ts },
      tiers,
    );
    // Per-Agent and per-Model series: each drops its own dimension's filter (its
    // chart draws that dimension's whole breakdown) but honors the other
    // dimension plus the selected range.
    const agentFree: UsageFilter = {
      ...(q.provider !== undefined ? { provider: q.provider } : {}),
      ...(q.modelId !== undefined ? { modelId: q.modelId } : {}),
      ...(q.from !== undefined ? { from: q.from } : {}),
      ...(q.to !== undefined ? { to: q.to } : {}),
      ...ts,
    };
    const agentBucketRows = this.usage.agentSeries(
      projectId,
      granularity,
      { ...agentFree, from: seriesFrom, to: seriesTo, withSession: true },
      tiers,
    );
    // With no model filter set, dropping the model filter leaves exactly the
    // query `seriesRows` already ran: reuse its rows instead of running the
    // heaviest query on this route (bucket x model) a second time.
    const modelFiltered = q.provider !== undefined || q.modelId !== undefined;
    const modelBucketRows = modelFiltered
      ? this.usage.seriesByModel(
          projectId,
          granularity,
          {
            ...(q.agentId !== undefined ? { agentId: q.agentId } : {}),
            from: seriesFrom,
            to: seriesTo,
            ...ts,
          },
          tiers,
        )
      : seriesRows;
    // Error statistics: likewise not affected by the model filter (HTTP / process errors have no Model dimension), but still affected by the date + agent filter — and by the trailing window, like every other range-scoped aggregate.
    const errorFilter: ErrorFilter = {
      ...(q.agentId !== undefined ? { agentId: q.agentId } : {}),
      ...(q.from !== undefined ? { from: q.from } : {}),
      ...(q.to !== undefined ? { to: q.to } : {}),
      ...(q.fromTs !== undefined ? { fromTs: q.fromTs } : {}),
      ...(q.toTs !== undefined ? { toTs: q.toTs } : {}),
      // Unattributed errors are visible only to admins (regular members only see errors within their own Project, see the ErrorsRepo file header).
      ...(q.includeGlobalErrors === true ? { includeGlobal: true } : {}),
    };

    // Each paired reference that occurs is looked up for its current price only once.
    const rates = new Map<string, TieredRates | undefined>();
    const allRefs = new Map<string, { provider: string; modelId: string }>();
    for (const r of [
      ...todayRows,
      ...last7dRows,
      ...totalRows,
      ...(beforeRows ?? []),
      ...groupRows,
      ...seriesRows,
      ...agentBucketRows,
      ...modelBucketRows,
      ...toolRows,
    ]) {
      allRefs.set(refKey(r.provider, r.modelId), { provider: r.provider, modelId: r.modelId });
    }
    for (const [key, ref] of allRefs) {
      rates.set(key, await this.lookupPricing(projectId, ref.provider, ref.modelId));
    }

    return {
      summary: {
        today: this.foldBucket(todayRows, rates),
        last7d: this.foldBucket(last7dRows, rates),
        total: this.foldBucket(totalRows, rates),
        ...(beforeRows === null ? {} : { before: this.foldBucket(beforeRows, rates) }),
      },
      groupBy: q.groupBy,
      groups: this.foldGroups(groupRows, rates, q.groupBy),
      granularity,
      series: this.foldSeries(bucketKeys, seriesRows, rates),
      byAgentSeries: foldEntitySeries(
        bucketKeys,
        agentBucketRows,
        rates,
        (r) => r.agentId,
        (r) => ({ agentId: r.agentId }),
      ),
      byModelSeries: foldEntitySeries(
        bucketKeys,
        modelBucketRows,
        rates,
        (r) => refKey(r.provider, r.modelId),
        (r) => ({ provider: r.provider, modelId: r.modelId }),
      ),
      tools: this.foldTools(toolRows, rates),
      errors: this.foldErrors(projectId, errorFilter, q.utcOffsetMinutes),
      agentIds: this.usage.distinctAgentIds(projectId),
      models: this.usage.distinctModels(projectId),
    };
  }

  /**
   * One page of the error detail table, newest first. The dashboard's own response already
   * carries the first page (`errors.recent`); this serves the "show me earlier ones" paging,
   * where refetching the whole aggregate to move one page would be wasteful. `rows` is the
   * filtered row count, so the caller knows when it has reached the end; `total` counts the
   * records behind those rows, the occurrences the badge reports.
   *
   * Takes the same filter the dashboard applies — date + agent, and admin-only visibility of
   * unattributed errors — so a page never widens what the summary above it counted.
   *
   * Paging is by offset into a newest-first table that grows at its head, so errors recorded
   * between two page requests shift every row down and a page can re-show rows already seen.
   * Accepted deliberately: this is a diagnostic table read at a moment in time, not a feed to
   * be walked exhaustively, and keying off the newest row's id would cost a cursor the caller
   * has no other use for.
   */
  queryErrors(projectId: string, q: UsageErrorsQuery): UsageErrorsPage {
    const f: ErrorFilter = {
      ...(q.agentId !== undefined ? { agentId: q.agentId } : {}),
      ...(q.from !== undefined ? { from: q.from } : {}),
      ...(q.to !== undefined ? { to: q.to } : {}),
      ...(q.fromTs !== undefined ? { fromTs: q.fromTs } : {}),
      ...(q.toTs !== undefined ? { toTs: q.toTs } : {}),
      ...(q.kind !== undefined ? { kind: q.kind } : {}),
      ...(q.includeGlobalErrors === true ? { includeGlobal: true } : {}),
    };
    return {
      items: this.errors.recent(projectId, f, q.limit, q.offset, q.utcOffsetMinutes),
      total: this.errors.summary(projectId, f).total,
      rows: this.errors.rowCount(projectId, f, q.utcOffsetMinutes),
    };
  }

  /**
   * Empties the error table for the filter the panel is showing, and answers how many rows went.
   *
   * The filter is the same range (dates, and the trailing window when one is on) and Agent
   * the dashboard and the paged route take, read with the same admin visibility, so a clear
   * removes exactly the set the caller was looking at and never a row outside it: a reader
   * who has narrowed to one Agent and one week does not lose the rest of the year to a button
   * that said "clear", and an admin whose panel showed unattributed rows is not left holding
   * them after clearing it (see ErrorsRepo.deleteFiltered).
   */
  clearErrors(projectId: string, q: UsageErrorsClearQuery): number {
    return this.errors.deleteFiltered(projectId, {
      ...(q.agentId !== undefined ? { agentId: q.agentId } : {}),
      ...(q.from !== undefined ? { from: q.from } : {}),
      ...(q.to !== undefined ? { to: q.to } : {}),
      ...(q.fromTs !== undefined ? { fromTs: q.fromTs } : {}),
      ...(q.toTs !== undefined ? { toTs: q.toTs } : {}),
      ...(q.includeGlobalErrors === true ? { includeGlobal: true } : {}),
    });
  }

  /** Error statistics: summary info (total / unexpected / most common error code) + the table's first N rows and its row count, all filtered by the selected range. */
  private foldErrors(projectId: string, f: ErrorFilter, utcOffsetMinutes?: number): UsageErrors {
    const { total, unexpected } = this.errors.summary(projectId, f);
    return {
      total,
      unexpected,
      topCode: this.errors.topCode(projectId, f),
      recent: this.errors.recent(projectId, f, ERROR_RECENT_N, 0, utcOffsetMinutes),
      rows: this.errors.rowCount(projectId, f, utcOffsetMinutes),
    };
  }

  /**
   * Lifetime Token totals per Model — one grouped scan of `usage_records`, no filters. The
   * models page shows each configured model what it has actually spent, and that figure is not
   * scoped to a range the way the cost center's is; a model with no records is simply absent,
   * so the caller renders nothing rather than a zero.
   */
  modelTotals(projectId: string): UsageModelTotals {
    // A model's chat turns and its tool requests (a chat model also serves text tools) come back
    // as two sums: one entry per model.
    const byRef = new Map<string, UsageModelTotals["totals"][number]>();
    for (const r of this.usage.bucketByModel(projectId)) {
      const key = refKey(r.provider, r.modelId);
      const acc = byRef.get(key) ?? {
        provider: r.provider,
        modelId: r.modelId,
        tokens: 0,
        requests: 0,
      };
      acc.tokens += r.total;
      acc.requests += r.requests;
      byRef.set(key, acc);
    }
    return { totals: [...byRef.values()] };
  }

  /**
   * One Session's lifetime usage row: the row `query` returns for it under `groupBy=session` with
   * no range — its own requests and its child sessions' (stored under the top-level Session),
   * priced the same way — or null when it has no records yet. Read through the session index,
   * so its cost follows the Session's own record count rather than the Project's: the chat
   * header reads it on every conversation open and every return to idle, where the dashboard's
   * whole aggregate grows with every conversation the Project has ever had.
   */
  async sessionUsage(projectId: string, sessionId: string): Promise<UsageGroupRow | null> {
    const rows = this.usage.groupsByModel(
      projectId,
      "session",
      { sessionIds: [sessionId], withSession: true },
      this.tiers(projectId),
    );
    const rates = new Map<string, TieredRates | undefined>();
    for (const r of rows) {
      const key = refKey(r.provider, r.modelId);
      if (!rates.has(key)) {
        rates.set(key, await this.lookupPricing(projectId, r.provider, r.modelId));
      }
    }
    return this.foldGroups(rows, rates, "session")[0] ?? null;
  }

  /** The span right before a bounded range, as long as the range and as far along as it is. */
  private spanBefore(q: UsageQuery, today: string): UsageFilter | null {
    if (q.fromTs !== undefined && q.toTs !== undefined) {
      const [from, to] = [Date.parse(q.fromTs), Date.parse(q.toTs)];
      if (!(to > from)) return null;
      // The range's own first instant is the range's: the filter takes both of its ends in.
      return {
        fromTs: new Date(2 * from - to).toISOString(),
        toTs: new Date(from - 1).toISOString(),
      };
    }
    if (q.from === undefined || q.to === undefined) return null;
    const day = 86_400_000;
    const at = (date: string) => Date.parse(`${date}T00:00:00Z`);
    const days = Math.round((at(q.to) - at(q.from)) / day) + 1;
    if (!(days > 0)) return null;
    const back = (date: string) => new Date(at(date) - days * day).toISOString().slice(0, 10);
    const now = this.clock.now();
    const then = new Date(now);
    then.setDate(then.getDate() - days);
    return {
      from: back(q.from),
      to: back(q.to),
      ...(q.to >= today ? { toTs: then.toISOString() } : {}),
    };
  }

  private foldBucket(
    rows: UsageModelSums[],
    rates: Map<string, TieredRates | undefined>,
  ): UsageBucket {
    let total = 0;
    let requests = 0;
    let cost: number | null = null;
    let hasUncosted = false;
    let toolRequests = 0;
    let toolCost: number | null = null;
    for (const r of rows) {
      if (!r.tool) total += r.total;
      requests += r.requests;
      if (r.tool) toolRequests += r.requests;
      const rate = rates.get(refKey(r.provider, r.modelId));
      if (rate) {
        const c = costOf(r, rate);
        cost = (cost ?? 0) + c;
        if (r.tool) toolCost = (toolCost ?? 0) + c;
      } else hasUncosted = true;
    }
    return { total, requests, cost, hasUncosted, toolRequests, toolCost };
  }

  /** The tool requests by purpose: count and cost, costliest first (the unpriced last, by count). */
  private foldTools(
    rows: UsageToolModelSums[],
    rates: Map<string, TieredRates | undefined>,
  ): UsageToolRow[] {
    const byPurpose = new Map<string, UsageToolRow>();
    for (const r of rows) {
      const acc = byPurpose.get(r.purpose) ?? {
        purpose: r.purpose,
        requests: 0,
        cost: null,
        hasUncosted: false,
      };
      acc.requests += r.requests;
      const rate = rates.get(refKey(r.provider, r.modelId));
      if (rate) acc.cost = (acc.cost ?? 0) + costOf(r, rate);
      else acc.hasUncosted = true;
      byPurpose.set(r.purpose, acc);
    }
    return [...byPurpose.values()].sort(
      (a, b) =>
        (b.cost ?? -1) - (a.cost ?? -1) ||
        b.requests - a.requests ||
        a.purpose.localeCompare(b.purpose),
    );
  }

  private foldGroups(
    rows: UsageGroupModelSums[],
    rates: Map<string, TieredRates | undefined>,
    groupBy: UsageGroupBy,
  ): UsageGroupRow[] {
    // The model dimension folds by paired reference (a shared model_id name across providers is split into separate rows); other dimensions fold by their group key.
    const keyOf = (r: UsageGroupModelSums): string =>
      groupBy === "model" ? refKey(r.provider, r.key) : r.key;
    const byKey = new Map<string, UsageGroupRow>();
    for (const r of rows) {
      const acc: UsageGroupRow = byKey.get(keyOf(r)) ?? {
        key: r.key,
        ...(groupBy === "model" ? { provider: r.provider } : {}),
        cacheRead: 0,
        cacheWrite: 0,
        output: 0,
        total: 0,
        requests: 0,
        cost: null as number | null,
        hasUncosted: false,
      };
      acc.cacheRead += r.cacheRead;
      acc.cacheWrite += r.cacheWrite;
      acc.output += r.output;
      acc.total += r.total;
      acc.requests += r.requests;
      const rate = rates.get(refKey(r.provider, r.modelId));
      if (rate) {
        acc.cost = (acc.cost ?? 0) + costOf(r, rate);
        acc.costParts = sumCostParts(acc.costParts ?? ZERO_COST_PARTS, costPartsOf(r, rate));
      } else {
        acc.hasUncosted = true;
      }
      byKey.set(keyOf(r), acc);
    }
    const out = [...byKey.values()];
    // The date dimension sorts by key descending (most recent first); other dimensions sort by total Token count descending.
    if (groupBy === "date") out.sort((a, b) => b.key.localeCompare(a.key));
    else out.sort((a, b) => b.total - a.total);
    return out;
  }

  /**
   * Fold the per-Model series rows onto the zero-filled bucket skeleton: every
   * enumerated bucket appears exactly once, in order, so line charts never
   * connect across a silent gap. A row whose key falls outside the skeleton
   * cannot happen for day/week/month (keys derive from the filtered date
   * column) and is dropped defensively for minute/hour, whose keys come from
   * `ts` and can therefore fall outside a skeleton built from `date` if a row
   * was recorded under a different clock.
   */
  private foldSeries(
    keys: string[],
    rows: UsageSeriesModelSums[],
    rates: Map<string, TieredRates | undefined>,
  ): UsageSeriesPoint[] {
    const byKey = new Map<string, UsageSeriesPoint>(
      keys.map((bucket) => [
        bucket,
        {
          bucket,
          cacheRead: 0,
          cacheWrite: 0,
          output: 0,
          total: 0,
          cost: null,
          requests: 0,
          completed: 0,
          denominator: 0,
        },
      ]),
    );
    for (const r of rows) {
      const acc = byKey.get(r.key);
      if (!acc) continue;
      // The Token trend is chat turns': a tool request adds its request and its cost only.
      if (!r.tool) {
        acc.cacheRead += r.cacheRead;
        acc.cacheWrite += r.cacheWrite;
        acc.output += r.output;
        acc.total += r.total;
      }
      acc.requests += r.requests;
      acc.completed += r.completed;
      acc.denominator += r.denominator;
      const rate = rates.get(refKey(r.provider, r.modelId));
      if (rate) acc.cost = (acc.cost ?? 0) + costOf(r, rate);
    }
    return keys.map((k) => byKey.get(k)!);
  }
}

const sumOf = (a: number[]) => a.reduce((s, v) => s + v, 0);

const zeros = (n: number) => new Array<number>(n).fill(0);

/**
 * Per-entity counts, Tokens and cost, aligned index-for-index with the bucket skeleton and sorted
 * by total requests descending. `keyOf` names the entity a row belongs to, `idOf` its identity in
 * the response.
 */
function foldEntitySeries<R extends UsageSeriesModelSums, Id>(
  keys: string[],
  rows: R[],
  rates: Map<string, TieredRates | undefined>,
  keyOf: (row: R) => string,
  idOf: (row: R) => Id,
): (Id & UsageEntitySeriesCounts)[] {
  const idx = new Map(keys.map((k, i) => [k, i]));
  const byEntity = new Map<string, Id & UsageEntitySeriesCounts>();
  for (const r of rows) {
    const i = idx.get(r.key);
    if (i === undefined) continue;
    let s = byEntity.get(keyOf(r));
    if (!s) {
      s = {
        ...idOf(r),
        requests: zeros(keys.length),
        completed: zeros(keys.length),
        denominator: zeros(keys.length),
        tokens: zeros(keys.length),
        cost: new Array<number | null>(keys.length).fill(null),
        hasUncosted: false,
      };
      byEntity.set(keyOf(r), s);
    }
    s.requests[i]! += r.requests;
    s.completed[i]! += r.completed;
    s.denominator[i]! += r.denominator;
    // A tool request adds its request and its cost only, as in the Token trend.
    if (!r.tool) s.tokens[i]! += r.total;
    const rate = rates.get(refKey(r.provider, r.modelId));
    if (rate) s.cost[i] = (s.cost[i] ?? 0) + costOf(r, rate);
    else s.hasUncosted = true;
  }
  return [...byEntity.values()].sort((a, b) => sumOf(b.requests) - sumOf(a.requests));
}
