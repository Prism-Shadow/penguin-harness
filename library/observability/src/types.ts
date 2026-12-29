/**
 * Browser-safe wire DTOs for `@prismshadow/penguin-library-observability`.
 */
import type { ModelRefDto } from "@prismshadow/penguin-library-agent-api/types";
import type { ErrorContext } from "@prismshadow/penguin-library-http/observability-ports";
import type { CostParts } from "@prismshadow/penguin-library-trace/types";

export type { ErrorContext };

export type UsageGroupBy = "date" | "agent" | "model" | "session";
export type UsageGranularity = "minute" | "hour" | "day" | "week" | "month";

/**
 * The two categories an error record is filed under: `unexpected` is a 500 or an unforeseen
 * runtime exception, `expected` an HttpError / business 4xx.
 */
export type UsageErrorKind = "unexpected" | "expected";

/** DELETE /api/projects/:projectId/usage/errors response. */
export interface UsageErrorsClearResponse {
  /** How many rows were deleted, so the caller can say what went instead of guessing. */
  deleted: number;
}

export interface UsageModelTotal {
  provider: string;
  modelId: string;
  /** The three buckets summed (cache read + cache write + output), matching the cost center's Token figure. */
  tokens: number;
  requests: number;
}

export interface UsageModelTotals {
  totals: UsageModelTotal[];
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

/** One entity's per-bucket request and success counts, aligned index-for-index with `series`. */
export interface UsageEntitySeriesCounts {
  requests: number[];
  completed: number[];
  denominator: number[];
  /** Tokens of chat turns, as in UsageSeriesPoint. */
  tokens: number[];
  /** Cost at current pricing (USD); null where no priced Model contributed. */
  cost: (number | null)[];
  /** Whether some of the range's requests ran on a Model without pricing. */
  hasUncosted: boolean;
}

export interface UsageAgentSeries extends UsageEntitySeriesCounts {
  agentId: string;
}

export interface UsageModelSeries extends UsageEntitySeriesCounts {
  provider: string;
  modelId: string;
}

/** Occurrence count of an error for a given source · code. */
export interface UsageErrorCount {
  source: string;
  code: string;
  kind: string;
  count: number;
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

export interface UsageErrorsPage {
  items: UsageErrorItem[];
  /** Filtered record count — the occurrences, which is what the cost-center badge counts. */
  total: number;
  /** Filtered row count (records folded per {@link UsageErrorItem}), so the caller knows when it has reached the end. */
  rows: number;
}

/** GET /api/projects/:p/usage/sessions/:sessionId — one Session's lifetime usage row. */
export interface UsageSessionResponse {
  usage: UsageGroupRow | null;
}

export interface UsageResponse {
  summary: {
    today: UsageBucket;
    last7d: UsageBucket;
    total: UsageBucket;
    /**
     * The span of the same length right before the requested range, under the same filters. A range
     * that is still running (it ends today, or is a trailing window) is held against as much of that
     * span as has passed of the range itself. Absent without a bounded range.
     */
    before?: UsageBucket;
  };
  groupBy: UsageGroupBy;
  groups: UsageGroupRow[];
  /** Effective precision of `series` (the validated `granularity` query parameter; defaults to day). */
  granularity: UsageGranularity;
  /** Usage time series over the requested from/to range, zero-filled at `granularity`. */
  series: UsageSeriesPoint[];
  /** Per-Agent counts, Tokens and cost per bucket, aligned index-for-index with `series`, sorted by total requests descending. */
  byAgentSeries: UsageAgentSeries[];
  /** Per-Model counts, Tokens and cost per bucket, aligned index-for-index with `series`, sorted by total requests descending. */
  byModelSeries: UsageModelSeries[];
  /** Tool requests over the selected range, one row per purpose, costliest first. */
  tools: UsageToolRow[];
  /** Server-side error capture stats (affected by date/agent filters; unaffected by model filter). */
  errors: UsageErrors;
  /** List of Agent ids that have appeared in this Project. */
  agentIds: string[];
  /** List of Model paired references that have appeared in this Project. */
  models: ModelRefDto[];
}
