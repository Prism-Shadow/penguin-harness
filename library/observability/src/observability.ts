/**
 * The observability mechanisms: what a node may require, declared apart from what implements it.
 */
import { Interface } from "@prismshadow/penguin-core/kernel";
import type { Opaque } from "@prismshadow/penguin-core/kernel";
import type { CostParts } from "@prismshadow/penguin-library-trace";
import type {
  ErrorCodeCount,
  ErrorFilter,
  ErrorItem,
  ErrorRecordInsert,
  ErrorSummary,
} from "./repos/errors.js";
import type {
  UsageAgentBucketCount,
  UsageFilter,
  UsageGroupModelSums,
  UsageModelSums,
  UsageRecordInsert,
  UsageSeriesGranularity,
  UsageSeriesModelSums,
  UsageToolModelSums,
  PeakTier,
} from "./repos/usage.js";
import type {
  AbortPayload,
  ApprovalDecisionPayload,
  CompactionBeginPayload,
  CompactionEndPayload,
  ImageUrlPayload,
  InlineDataPayload,
  InlineThinkingPayload,
  McpConnectBeginPayload,
  McpConnectEndPayload,
  AmspRecord,
  AmspPayload,
  PartialTextPayload,
  PartialThinkingPayload,
  PartialToolCallOutputPayload,
  PartialToolCallPayload,
  RequestBeginPayload,
  RequestEndPayload,
  SessionMetaPayload,
  SubagentPayload,
  TextPayload,
  ThinkingPayload,
  TokenUsagePayload,
  ToolCallOutputPayload,
  ToolCallPayload,
  ToolListReadyPayload,
} from "@prismshadow/penguin-core";

/** The vocabulary the storage and recording contracts name — from the server's
 * error recorder, usage recorder, usage service and api types. The contract names
 * them, so the types live with the contract. */

import type {
  ErrorContext,
  ErrorKind,
  ErrorRecordArgs,
  ErrorSink,
  ErrorSource,
  UsageContext,
  UsageRecorderPort,
} from "@prismshadow/penguin-library-http/observability-ports";
export {
  MESSAGE_MAX,
  type ErrorContext,
  type ErrorKind,
  type ErrorRecordArgs,
  type ErrorSink,
  type ErrorSource,
  type UsageContext,
  type UsageRecorderPort,
} from "@prismshadow/penguin-library-http/observability-ports";

/** What the dedup dropped for one key, counted in memory only (see error-recorder's header). */
export interface SuppressedCount {
  source: string;
  code: string;
  projectId: string | null;
  sessionId: string | null;
  count: number;
}

/** Which suppressed counts a read asks for: one Project (plus unattributed ones for an admin), optionally one Session. */
export interface SuppressedFilter {
  projectId: string;
  includeGlobal?: boolean;
  sessionId?: string;
}

export interface UsageQuery {
  from?: string;
  to?: string;
  groupBy: UsageGroupBy;
  /** Top-level filter: view by Agent (also used for groupBy=session drill-down). */
  agentId?: string;
  /** Top-level filter: view by Model (paired with modelId; the dropdown always sends them as a pair). */
  provider?: string;
  modelId?: string;
  /** Whether to include unattributed errors: admin only (the route passes user.isAdmin), defaults to false. */
  includeGlobalErrors?: boolean;
  /** Time-series precision for `series` / `byAgentSeries` / `byModelSeries`; defaults to day. The route validates the value; the bucket count is capped here. */
  granularity?: UsageGranularity;
  /**
   * Timestamp window bounds (ISO UTC), for the trailing "last hour" / "last 24
   * hours" ranges whose edges are instants rather than calendar dates: they
   * refine every range-scoped aggregate down to the window, and minute/hour
   * series buckets are enumerated between them. `minute` requires them.
   */
  fromTs?: string;
  toTs?: string;
  /**
   * The viewer's offset east of UTC, in minutes: the calendar day the error table folds a
   * day's repeats by (see ErrorsRepo.recent). Nothing else in the response reads it; absent,
   * the day is the server's own.
   */
  utcOffsetMinutes?: number;
}

export interface UsageErrorsQuery {
  offset: number;
  limit: number;
  from?: string;
  to?: string;
  /** The trailing window narrowing those dates (see {@link UsageQuery}); both or neither. */
  fromTs?: string;
  toTs?: string;
  agentId?: string;
  /** Narrow to one category — `unexpected` (500s / runtime exceptions) or `expected`; absent counts both. */
  kind?: string;
  /** One Session's errors — what an Agent reads about itself. */
  sessionId?: string;
  /** One request's errors (telemetry's request key). */
  requestId?: string;
  /** Admin only: include errors with no Project attribution (see the ErrorsRepo file header). */
  includeGlobalErrors?: boolean;
  /** The viewer's offset east of UTC, in minutes (see {@link UsageQuery}). */
  utcOffsetMinutes?: number;
}

export interface UsageErrorsClearQuery {
  from?: string;
  to?: string;
  fromTs?: string;
  toTs?: string;
  agentId?: string;
  /** Admin only, the value the caller's reads carry: an admin's clear takes the unattributed rows an admin's panel shows. */
  includeGlobalErrors?: boolean;
}

export interface UsageModelTotals {
  totals: UsageModelTotal[];
}

/**
 * GET /api/projects/:p/usage/sessions/:sessionId — one Session's lifetime usage row (the chat
 * header's cost and its details popover): the row the per-Session dashboard (`groupBy=session`,
 * no range) holds for it, or null when the Session has no records yet.
 */
export interface UsageSessionResponse {
  usage: UsageGroupRow | null;
}

export interface UsageErrorsPage {
  items: UsageErrorItem[];
  /** Filtered record count — the occurrences, which is what the cost-center badge counts. */
  total: number;
  /** Filtered row count (records folded per {@link UsageErrorItem}), so the caller knows when it has reached the end. */
  rows: number;
  /**
   * The repeats the dedup dropped for this Project (and Session, when one is asked for), per
   * source · code · Session. In memory since the process started — a restart zeroes it — and
   * not narrowed by the date, kind or request filters, which a dropped repeat has no row for.
   */
  suppressed: UsageErrorSuppressed[];
}

export interface UsageResponse {
  summary: {
    today: UsageBucket;
    last7d: UsageBucket;
    total: UsageBucket;
  };
  groupBy: UsageGroupBy;
  groups: UsageGroupRow[];
  /** Effective precision of `series` (the validated `granularity` query parameter; defaults to day). */
  granularity: UsageGranularity;
  /**
   * Usage time series over the requested from/to range (defaulting to the last 30
   * days), zero-filled at `granularity`; affected by agent/model filters. Carries
   * everything the time-series charts draw: Token buckets, cost, request count,
   * and per-bucket success counts.
   */
  series: UsageSeriesPoint[];
  /**
   * Per-Agent counts per bucket, aligned index-for-index with `series`, sorted
   * by total requests descending. Unaffected by the agent filter — the by-Agent
   * chart draws the whole breakdown — but affected by date/model filters. A tool
   * request made with no Session is no Agent's and is left out.
   */
  byAgentSeries: UsageAgentSeries[];
  /**
   * Per-Model counts per bucket, aligned index-for-index with `series`, sorted
   * by total requests descending. Unaffected by the model filter — the by-Model
   * chart draws the whole breakdown — but affected by date/agent filters.
   */
  byModelSeries: UsageModelSeries[];
  /**
   * Tool requests over the selected range, one row per purpose, costliest first; affected by the
   * agent/model filters. Empty when there were none.
   */
  tools: UsageToolRow[];
  /** Server-side error capture stats (affected by date/agent filters; unaffected by model filter). */
  errors: UsageErrors;
  /** List of Agent ids that have appeared in this Project (for the filter dropdown; unaffected by current filters; a Session-less request's empty id is not one). */
  agentIds: string[];
  /** List of Model paired references that have appeared in this Project (for the filter dropdown). */
  models: ModelRefDto[];
}

import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api";

/** From packages/server (api/types.ts): the usage response shapes. */

export type UsageGranularity = "minute" | "hour" | "day" | "week" | "month";

export interface UsageModelTotal {
  provider: string;
  modelId: string;
  /** The three buckets summed (cache read + cache write + output), matching the cost center's Token figure. */
  tokens: number;
  requests: number;
}

export interface UsageErrorItem {
  /** The latest of the records this row stands for. */
  ts: string;
  source: string;
  code: string;
  kind: string;
  message: string;
  /** How many records this row stands for (the panel's "×N"). */
  count: number;
  /** The earliest of them; equal to `ts` for a single record. */
  firstTs: string;
  /** The Task it happened in: the timestamp of the Task's input message (its prompt's Trace timestamp). */
  taskId: string | null;
  /** The request (telemetry's request key): set only while telemetry was on. */
  requestId: string | null;
  status: number | null;
  /** Unexpected errors only: the first lines of the stack. */
  stack: string | null;
}

/** What the short-window dedup dropped for one key — counted in the server's memory, never stored. */
export interface UsageErrorSuppressed {
  source: string;
  code: string;
  sessionId: string | null;
  count: number;
}

export interface UsageBucket {
  /** Tokens of chat turns (and Session titles); a tool request's are not counted (see `toolRequests`). */
  total: number;
  /** Every request, tool requests included. */
  requests: number;
  /** Cost converted using current pricing at query time (USD); a partial sum when uncosted Models are included, null if none has pricing. Tool requests included. */
  cost: number | null;
  /** Whether any Model has no pricing (its usage isn't included in cost; counted once pricing is added later). */
  hasUncosted: boolean;
  /**
   * Of `requests`, those a plugin made through ProjectModelRequests (rows with a `purpose`): an
   * image, a transcription, a search. Their Tokens are MMSP's units (a search counts as 1,000), so
   * they are listed by count and cost rather than added to `total`.
   */
  toolRequests: number;
  /** Of `cost`, what the tool requests cost; null when none of them is priced. */
  toolCost: number | null;
}

/** The tool requests of one purpose over the queried range (the Cost Center's list of tool requests). */
export interface UsageToolRow {
  /** What they were for: `<package>:<operation>`, as the plugin named it. */
  purpose: string;
  requests: number;
  /** Their cost at current pricing (USD); null when none is priced. */
  cost: number | null;
  /** Whether some ran on a model without pricing. */
  hasUncosted: boolean;
}

export interface UsageGroupRow {
  /** Group key: date / agentId / modelId / sessionId. */
  key: string;
  /** Provider group when groupBy=model (rows are broken down by (provider, modelId); unset for other dimensions). */
  provider?: string;
  cacheRead: number;
  cacheWrite: number;
  output: number;
  total: number;
  requests: number;
  cost: number | null;
  /**
   * `cost` split by pricing bucket, each record at the same rates, tier and promotion that
   * priced it in `cost`. Present exactly when `cost` is not null; a row's unpriced usage is in
   * neither.
   */
  costParts?: CostParts;
  hasUncosted: boolean;
}

export interface UsageSeriesPoint {
  bucket: string;
  /** The Token buckets (`cacheRead` … `total`) are chat turns' only; requests and cost count tool requests too. */
  cacheRead: number;
  cacheWrite: number;
  output: number;
  total: number;
  /** Cost converted at query time (USD); null when no priced Model contributed. */
  cost: number | null;
  requests: number;
  /** Successful requests in the bucket. */
  completed: number;
  /** Success-rate denominator: all requests minus aborted (a user interruption is not a model failure). */
  denominator: number;
}

export interface UsageAgentSeries extends UsageEntitySeriesCounts {
  agentId: string;
}

export interface UsageModelSeries extends UsageEntitySeriesCounts {
  provider: string;
  modelId: string;
}

export interface UsageErrors {
  /** Filtered record count — also what a clear of the same filter takes (see {@link UsageErrorsClearResponse}). */
  total: number;
  /** Count of unexpected ones (500 / runtime exceptions) among them — the part the frontend highlights. */
  unexpected: number;
  /** The most frequent source · code (null when there are no errors). */
  topCode: UsageErrorCount | null;
  /** Most recent N rows (reverse chronological) — the first page; older ones come from `GET /usage/errors`. */
  recent: UsageErrorItem[];
  /** How many rows the table has for this filter (records folded per {@link UsageErrorItem}) — what the pager counts. */
  rows: number;
}

/** ErrorLog: the mechanism ErrorsRepo implements. */
@Interface()
export abstract class ErrorLog {
  abstract insert(r: ErrorRecordInsert): void;
  abstract summary(projectId: string, f?: ErrorFilter): ErrorSummary;
  abstract topCode(projectId: string, f?: ErrorFilter): ErrorCodeCount | null;
  abstract recent(
    projectId: string,
    f?: ErrorFilter,
    limit?: number,
    offset?: number,
    utcOffsetMinutes?: number,
  ): ErrorItem[];
  abstract rowCount(projectId: string, f?: ErrorFilter, utcOffsetMinutes?: number): number;
  abstract deleteFiltered(projectId: string, f?: Omit<ErrorFilter, "includeGlobal">): number;
  abstract deleteByAgent(projectId: string, agentId: string): void;
  abstract deleteByProject(projectId: string): void;
}

/** Errors: the mechanism ErrorRecorder implements. */
@Interface()
export abstract class Errors {
  abstract record(args: ErrorRecordArgs): void;
  /** What the short-window dedup dropped, counted in memory per key (never persisted; a restart zeroes it). */
  abstract suppressed(f: SuppressedFilter): SuppressedCount[];
}

/** From packages/server (api/types.ts): the usage query's grouping. */
export type UsageGroupBy = "date" | "agent" | "model" | "session";

/** UsageStore: the mechanism UsageRepo implements. */
@Interface()
export abstract class UsageStore {
  abstract insert(r: UsageRecordInsert): void;
  abstract bucketByModel(
    projectId: string,
    f?: UsageFilter,
    tiers?: readonly PeakTier[],
  ): UsageModelSums[];
  abstract groupsByModel(
    projectId: string,
    groupBy: UsageGroupBy,
    f?: UsageFilter,
    tiers?: readonly PeakTier[],
  ): UsageGroupModelSums[];
  abstract seriesByModel(
    projectId: string,
    granularity: UsageSeriesGranularity,
    f?: UsageFilter,
    tiers?: readonly PeakTier[],
  ): UsageSeriesModelSums[];
  abstract toolsByModel(
    projectId: string,
    f?: UsageFilter,
    tiers?: readonly PeakTier[],
  ): UsageToolModelSums[];
  abstract agentSeries(
    projectId: string,
    granularity: UsageSeriesGranularity,
    f?: UsageFilter,
  ): UsageAgentBucketCount[];
  abstract distinctAgentIds(projectId: string): string[];
  abstract distinctModels(projectId: string): { provider: string; modelId: string }[];
  abstract deleteByProject(projectId: string): void;
}

/** UsageRecording: the mechanism UsageRecorder implements. */
@Interface()
export abstract class UsageRecording {
  abstract record(
    ctx: UsageContext,
    msg: AmspRecord<AmspPayload>,
    source?: "stream" | "standalone",
  ): Promise<void>;
}

/**
 * The clock the usage statistics read time through — "today", "last 7 days" and the default
 * series window all start from it. A structural port: the server's `Clock` capability
 * satisfies it (the Provider in packages/server binds the service's field by hand; tests
 * pass a stub). Declared here so the package never imports the server.
 */
@Interface()
export abstract class UsageClock {
  abstract now(): Date;
}

/** UsageQueries: the mechanism UsageService implements. */
@Interface()
export abstract class UsageQueries {
  abstract query(projectId: string, q: UsageQuery): Promise<UsageResponse>;
  abstract queryErrors(projectId: string, q: UsageErrorsQuery): UsageErrorsPage;
  abstract clearErrors(projectId: string, q: UsageErrorsClearQuery): number;
  abstract modelTotals(projectId: string): UsageModelTotals;
  abstract sessionUsage(projectId: string, sessionId: string): Promise<UsageGroupRow | null>;
  abstract costBySession(
    projectId: string,
    sessionIds: readonly string[],
    fromTs: string,
    toTs: string,
  ): Promise<Opaque<"CostBySession", { bySession: Map<string, number>; unpriced: boolean }>>;
  abstract dailyCostForSessions(
    projectId: string,
    sessionIds: readonly string[],
    fromTs: string,
    toTs: string,
  ): Promise<Array<{ date: string; cost: number }>>;
}

/** One entity's per-bucket request and success counts, aligned index-for-index with `series` (the requests-and-success-rate chart draws one such entity — or stacks them all). `denominator` excludes aborted, same as elsewhere. */
export interface UsageEntitySeriesCounts {
  requests: number[];
  completed: number[];
  denominator: number[];
}

/** Occurrence count of an error for a given source · code (the "most common" metric in the stats center's error panel). */
export interface UsageErrorCount {
  source: string;
  code: string;
  kind: string;
  count: number;
}

/** Where an error was captured (was api/types.ts's; the Errors contract names it). */
