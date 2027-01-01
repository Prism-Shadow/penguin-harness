/**
 * Usage persistence and statistics behind the cost center. Only Tokens are persisted; cost is
 * priced against the current pricing at query time.
 *
 * Recording:
 * - A token_usage message is one row of Tokens (never a cost); anything else writes nothing.
 * - A sub-session's usage is attributed to its own model through its session_meta, and falls
 *   back to the main Session's model when that mapping is missing or was evicted past its cap.
 * - A billed request with an abnormal finish counts once; its unbilled retry still counts separately.
 * - Interleaved main and child sessions cannot suppress each other's failed requests.
 * - Compaction usage without streamed request boundaries does not hide the next request's failure.
 * - A request that outlives its Project's deletion records nothing.
 * - A compaction's own requests, streamed inside its span (tool rounds included), are billed by
 *   their usage alone: a failed attempt is the compaction's failure, no failed request row, and
 *   the request after the span is recorded as ever.
 *
 * Querying:
 * - A scheduled model is priced per record by the tier its request ran in, each seller by its
 *   own windows, so a finished period's total never moves with the clock; a row a platform
 *   prices on its own schedule (Penguin Go's sync stores it) is split by that schedule, the
 *   catalog's or none notwithstanding.
 * - The summary cards cover today, the last 7 days and everything; a model without pricing is
 *   flagged, and a price added later prices past records at once; only the references the
 *   response prices are looked up.
 * - Groups aggregate by date (newest first), Agent, model and Session, folded across models and
 *   narrowed by Agent and range; one Session's own row reads the same as its row in that list.
 * - Success counts completed requests over every non-aborted one: a user's Stop is not a model
 *   failure.
 * - Model totals sum every record a model ever wrote, per paired reference, per Project.
 * - Tool requests (rows with a purpose): their Tokens stay out of the Token figures while their
 *   requests and cost count, the summary carries their count and cost, and they are listed by
 *   purpose; one with no Session counts toward the Project's totals only; one that failed before
 *   any usage fails the success rate at no cost, a cancelled one is in neither.
 * - Series are zero-filled buckets by minute, hour (local clock), day, ISO week or month, with
 *   per-Agent and per-model series aligned to them; a minute series needs a timestamp window,
 *   the range defaults to 30 days, and an oversized series is refused.
 * - Bucket enumeration stays unique and ascending across DST transitions.
 * - The error table filters before it pages, so a later page never slides onto excluded rows,
 *   and pages through rows rather than records once a day's repeats fold (paging itself is
 *   covered through its route in errors.test.ts).
 * - `days` resolves on the server calendar, `last7d` stays bounded at server today, pure
 *   timestamp windows cross midnight and UTC+14 without widening explicit `from`/`to` dates,
 *   out-of-domain or sub-millisecond `fromTs`/`toTs` and bad `days` combinations are refused,
 *   and repeated errors fold by server day unless `utcOffsetMinutes` overrides it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  compactionBegin,
  compactionEnd,
  requestBegin,
  requestEnd,
  sessionMeta,
  tokenUsage,
  withOrigin,
  tokenCountsOf,
} from "@prismshadow/penguin-core";
import type { SessionMetaPayload, TokenCounts } from "@prismshadow/penguin-core";
import { ORIGIN_MODELS_MAX, UsageRecorder } from "../src/usage-recorder.js";
import { ErrorsRepo } from "../src/repos/errors.js";
import { UsageRepo } from "../src/repos/usage.js";
import { UsageService } from "../src/usage-service.js";
import type { PricingRates } from "../src/usage-service.js";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { enumerateBuckets, enumerateTsBuckets, formatLocalDate } from "../src/dates.js";
import { switchTimeZone } from "./helpers/time-zone.js";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { UsageResponse } from "../src/observability.js";
import { usageRoutes } from "../src/usage-routes.js";
import type { DatabaseSync } from "node:sqlite";
import { wire } from "@prismshadow/penguin-core/kernel";

const CTX = {
  projectId: "project-x",
  agentId: "agent-x",
  sessionId: "session-main",
  modelId: "main-model",
  provider: "custom",
};

function counts(total: number): TokenCounts {
  return { cache_read: 100, cache_write: 10, output: 5, total };
}

function meta(sessionId: string, modelId: string, provider = "custom"): SessionMetaPayload {
  return {
    session_id: sessionId,
    provider,
    model_id: modelId,
    model_context_window: 100000,
    system_prompt: "",
    agent_state: "/tmp/x",
    workspace: "/tmp/w",
    source: "user",
  };
}

describe("usage-recorder", () => {
  let db: DatabaseSync;
  let repo: UsageRepo;
  /** The Projects the recorder finds (its one read of them). */
  let existing: Set<string>;
  const projects = {
    findById: (projectId: string) => (existing.has(projectId) ? { projectId } : null),
  };

  beforeEach(() => {
    db = openDatabase(":memory:");
    repo = wire(UsageRepo, { db: db });
    existing = new Set([CTX.projectId]);
  });
  afterEach(() => db.close());

  it("a request that outlives its Project's deletion records nothing, its usage nor its failure", async () => {
    // The deletion waits a bounded time for the Project's runs and then drops its rows: what
    // lands later would outlive the Project, and count for a new one given the same id.
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    await rec.record(CTX, requestBegin());
    existing.delete(CTX.projectId);
    await rec.record(CTX, tokenUsage(counts(12), counts(12)));
    await rec.record(CTX, requestEnd("completed"));
    await rec.record(CTX, requestBegin());
    await rec.record(CTX, requestEnd("retryable", { errorCode: "network" }));
    expect(db.prepare("SELECT * FROM usage_records").all()).toEqual([]);
  });

  it("token_usage → one row (the request bucket; only Tokens persisted, never cost)", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    await rec.record(CTX, tokenUsage(counts(1000), counts(115)));
    const rows = db.prepare("SELECT * FROM usage_records").all();
    expect(rows).toHaveLength(1);
    const row = rows[0]!;
    expect(row.session_id).toBe("session-main");
    expect(row.origin_session_id).toBeNull();
    expect(row.model_id).toBe("main-model");
    expect(row.total).toBe(115); // taken from request.total
    expect(row.cache_read).toBe(100);
  });

  it("a request with media or billed tool calls keeps its split by modality; a text-only one stores none", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    const media = tokenCountsOf({
      cache_read: { text: 0, image: 0, video: 0, audio: 0, tool: 0 },
      cache_write: { text: 40, image: 1000, video: 0, audio: 0, tool: 0 },
      output: { text: 7, image: 0, video: 0, audio: 0, tool: 2 },
    });
    await rec.record(CTX, tokenUsage(media, media));
    await rec.record(CTX, tokenUsage(counts(115), counts(115)));
    const rows = db
      .prepare("SELECT cache_write, output, modalities FROM usage_records ORDER BY id")
      .all() as { cache_write: number; output: number; modalities: string | null }[];
    expect(rows[0]).toMatchObject({ cache_write: 1040, output: 7 });
    expect(JSON.parse(rows[0]!.modalities!)).toEqual(media.modalities);
    expect(rows[1]!.modalities).toBeNull();
  });

  it("a request cut off at its output cap is metered by its token_usage and adds no failure row; a failed one adds a 0-token row", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    await rec.record(CTX, tokenUsage(counts(500), counts(500)));
    await rec.record(
      CTX,
      requestEnd("retryable", {
        errorCode: "output_truncated",
        errorMessage: "cut",
        retryInMs: 2000,
      }),
    );
    await rec.record(CTX, requestEnd("retryable", { errorCode: "network", retryInMs: 2000 }));
    const rows = db.prepare("SELECT status, total FROM usage_records ORDER BY rowid").all();
    expect(rows).toEqual([
      { status: "completed", total: 500 },
      { status: "retryable", total: 0 },
    ]);
  });

  it("a sub-session's session_meta registers the origin→model mapping; token_usage is attributed via it", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    const childMeta = withOrigin(
      sessionMeta(meta("session-child", "child-model")),
      "session-child",
    );
    await rec.record(CTX, childMeta);
    await rec.record(CTX, withOrigin(tokenUsage(counts(50), counts(50)), "session-child"));
    const row = db.prepare("SELECT * FROM usage_records").get()!;
    expect(row.session_id).toBe("session-main"); // attributed to its owning main Session
    expect(row.origin_session_id).toBe("session-child");
    expect(row.model_id).toBe("child-model");
  });

  it("counts a billed abnormal finish once and records its unbilled retry separately", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    await rec.record(CTX, requestBegin());
    await rec.record(CTX, tokenUsage(counts(115), counts(115)));
    // GenerativeModel reports usage even when an unknown finish reason returns malformed.
    await rec.record(CTX, requestEnd("retryable", { errorCode: "malformed", retryInMs: 2000 }));
    await rec.record(CTX, requestBegin());
    await rec.record(CTX, requestEnd("retryable", { errorCode: "network" }));
    expect(repo.bucketByModel(CTX.projectId)[0]).toMatchObject({ requests: 2, total: 115 });
    expect(db.prepare("SELECT status, total FROM usage_records ORDER BY rowid").all()).toEqual([
      { status: "completed", total: 115 },
      { status: "retryable", total: 0 },
    ]);
  });

  it.each(["another session", "child session"])(
    "keeps metering separate from an interleaved %s",
    async (kind) => {
      const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
      const otherCtx = kind === "another session" ? { ...CTX, sessionId: "session-other" } : CTX;
      const other = (msg: Parameters<UsageRecorder["record"]>[1]) =>
        kind === "child session" ? withOrigin(msg, "session-child") : msg;
      await rec.record(CTX, requestBegin());
      await rec.record(otherCtx, other(requestBegin()));
      await rec.record(CTX, tokenUsage(counts(115), counts(115)));
      await rec.record(otherCtx, other(requestEnd("retryable", { errorCode: "network" })));
      await rec.record(CTX, requestEnd("retryable", { errorCode: "malformed" }));
      expect(db.prepare("SELECT status, total FROM usage_records ORDER BY rowid").all()).toEqual([
        { status: "completed", total: 115 },
        { status: "retryable", total: 0 },
      ]);
    },
  );

  it("keeps a failure after compaction usage without streamed request boundaries", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    // Compaction streams token_usage, but its request_begin/request_end stay in the Trace.
    await rec.record(CTX, tokenUsage(counts(115), counts(115)));
    await rec.record(CTX, requestBegin());
    await rec.record(CTX, requestEnd("fatal", { errorCode: "auth" }));
    expect(db.prepare("SELECT status, total FROM usage_records ORDER BY rowid").all()).toEqual([
      { status: "completed", total: 115 },
      { status: "fatal", total: 0 },
    ]);
  });

  it("bills a compaction's requests by their usage alone, and records the request after its span as ever", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    for (const msg of [
      compactionBegin({ reason: "manual", mode: "summarize", context: 900, turns: 2 }),
      // A tool round's request, then a summary attempt the transport dropped, then the summary.
      requestBegin(),
      tokenUsage(counts(100), counts(100)),
      requestEnd("completed"),
      requestBegin(),
      requestEnd("retryable", { errorCode: "timeout", retryInMs: 2000 }),
      requestBegin(),
      tokenUsage(counts(220), counts(120)),
      requestEnd("completed"),
      compactionEnd({ reason: "manual", mode: "summarize", status: "completed" }),
      requestBegin(),
      requestEnd("fatal", { errorCode: "auth" }),
    ]) {
      await rec.record(CTX, msg);
    }
    expect(db.prepare("SELECT status, total FROM usage_records ORDER BY rowid").all()).toEqual([
      { status: "completed", total: 100 },
      { status: "completed", total: 120 },
      { status: "fatal", total: 0 },
    ]);
  });

  it("falls back to the main Session's Model when the origin mapping is missing", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    await rec.record(CTX, withOrigin(tokenUsage(counts(5), counts(5)), "session-unknown"));
    const row = db.prepare("SELECT model_id FROM usage_records").get()!;
    expect(row.model_id).toBe("main-model");
  });

  it("non-token_usage messages are a no-op", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    await rec.record(CTX, sessionMeta(meta("session-main", "main-model")));
    expect(db.prepare("SELECT COUNT(*) AS n FROM usage_records").get()!.n).toBe(0);
  });

  it("the origin mapping is capped: past the limit the earliest entry is evicted and falls back to the main Session's Model", async () => {
    const rec = wire(UsageRecorder, { usage: repo, projects, clock: { now: () => new Date() } });
    for (let i = 0; i <= ORIGIN_MODELS_MAX; i++) {
      // ORIGIN_MODELS_MAX + 1 entries total: the earliest, sub-0, gets evicted.
      await rec.record(CTX, withOrigin(sessionMeta(meta(`sub-${i}`, "sub-model")), `sub-${i}`));
    }
    await rec.record(CTX, withOrigin(tokenUsage(counts(5), counts(5)), "sub-0"));
    await rec.record(CTX, withOrigin(tokenUsage(counts(5), counts(5)), `sub-${ORIGIN_MODELS_MAX}`));
    const rows = db.prepare("SELECT model_id FROM usage_records ORDER BY id").all();
    expect(rows[0]!.model_id).toBe("main-model"); // evicted → falls back
    expect(rows[1]!.model_id).toBe("sub-model"); // still mapped
  });
});

describe("usage-service (cost computed on the fly)", () => {
  let db: DatabaseSync;
  let repo: UsageRepo;
  let service: (now: Date) => UsageService;
  /** Mutable pricing table: simulates a "price added later" — change the price after inserting a record, and the query reflects it immediately. */
  let pricing: Record<string, PricingRates | undefined>;

  // The pricing lookup callback takes three params (projectId, provider, modelId): locates the
  // price via the paired reference. These fixtures use models with no schedule, so both tiers
  // are the one rate — a scheduled model's two tiers are exercised in the peak-split test below.
  const lookup = async (_p: string, _provider: string, modelId: string) => {
    const rates = pricing[modelId];
    return rates === undefined ? undefined : { peak: rates, offPeak: rates };
  };

  beforeEach(() => {
    db = openDatabase(":memory:");
    repo = wire(UsageRepo, { db: db });
    const errors = wire(ErrorsRepo, { db: db });
    service = (now: Date) =>
      wire(UsageService, { usage: repo, errors, lookupPricing: lookup, clock: { now: () => now } });
    pricing = { m1: { cacheRead: 0.3, cacheWrite: 3.75, output: 15 } };
  });
  afterEach(() => db.close());

  // Fixed Tokens per row: cacheRead=10, cacheWrite=1, output=5 → the per-row cost for m1
  const ROW_COST = (10 * 0.3 + 1 * 3.75 + 5 * 15) / 1e6;

  function insert(date: string, opts: Partial<Parameters<UsageRepo["insert"]>[0]> = {}): void {
    repo.insert({
      ts: `${date}T00:00:00.000Z`,
      date,
      projectId: "p1",
      agentId: "a1",
      sessionId: "s1",
      originSessionId: null,
      modelId: "m1",
      provider: "custom",
      cacheRead: 10,
      cacheWrite: 1,
      output: 5,
      total: 100,
      ...opts,
    });
  }

  it("a scheduled model is priced per record, and the total does not move with the clock", async () => {
    // The defect this pins: pricing the whole table at whichever tier is in force when the page
    // is opened made a finished week's cost double at 09:00 Beijing and halve at 12:00. The tier
    // is a fact about when each request ran, so it is decided from that record's own `ts`.
    //
    // 2026-08-31 is a Monday. 01:30Z is 09:30 in Beijing (peak); 12:00Z is 20:00 (off-peak).
    const REF = { provider: "deepseek", modelId: "deepseek-flash" };
    insert("2026-08-31", { ...REF, ts: "2026-08-31T01:30:00.000Z" });
    insert("2026-08-31", { ...REF, ts: "2026-08-31T12:00:00.000Z" });
    pricing["deepseek-flash"] = { cacheRead: 1, cacheWrite: 2, output: 4 };
    const tiered = async () => ({
      peak: { cacheRead: 1, cacheWrite: 2, output: 4 },
      offPeak: { cacheRead: 0.5, cacheWrite: 1, output: 2 },
    });
    // One row's Tokens are cacheRead 10 / cacheWrite 1 / output 5, so the peak record costs
    // (10*1 + 1*2 + 5*4)/1e6 and the off-peak one exactly half of that.
    const peakCost = (10 * 1 + 1 * 2 + 5 * 4) / 1e6;
    const expected = peakCost + peakCost / 2;
    for (const at of ["2026-08-31T01:30:00Z", "2026-08-31T12:00:00Z", "2026-09-06T01:30:00Z"]) {
      const svc = wire(UsageService, {
        usage: repo,
        errors: wire(ErrorsRepo, { db: db }),
        lookupPricing: tiered,
        clock: { now: () => new Date(at) },
      });
      const res = await svc.query("p1", { groupBy: "date", from: "2026-08-31", to: "2026-08-31" });
      expect(res.summary.total.cost, at).toBeCloseTo(expected, 10);
    }
  });

  it("prices media at its modality's price and tool calls per call, beside rows recorded before the split as text, in each tier", async () => {
    // 2026-08-31 is a Monday: 01:30Z is peak in Beijing, 12:00Z off-peak.
    const REF = { provider: "deepseek", modelId: "deepseek-flash" };
    const peak = {
      cacheRead: 1,
      cacheWrite: 2,
      output: 4,
      image: { cacheWrite: 10 },
      tool: { output: 0.01 },
    };
    const tiered = async () => ({
      peak,
      offPeak: {
        ...peak,
        cacheRead: 0.5,
        cacheWrite: 1,
        output: 2,
        image: { cacheWrite: 5 },
        tool: { output: 0.005 },
      },
    });
    // An old row: no split, so its 10 / 1 / 5 Tokens are text.
    insert("2026-08-31", { ...REF, ts: "2026-08-31T01:30:00.000Z" });
    // A new row in each tier: 1,000 image Tokens of input beside 40 text, and 2 billed calls.
    const split = tokenCountsOf({
      cache_read: { text: 0, image: 0, video: 0, audio: 0, tool: 0 },
      cache_write: { text: 40, image: 1000, video: 0, audio: 0, tool: 0 },
      output: { text: 7, image: 0, video: 0, audio: 0, tool: 2 },
    });
    for (const ts of ["2026-08-31T01:30:00.000Z", "2026-08-31T12:00:00.000Z"]) {
      insert("2026-08-31", {
        ...REF,
        ts,
        cacheRead: split.cache_read,
        cacheWrite: split.cache_write,
        output: split.output,
        modalities: split.modalities!,
      });
    }
    const oldCost = (10 * 1 + 1 * 2 + 5 * 4) / 1e6;
    const newPeak = (40 * 2 + 1000 * 10 + 7 * 4) / 1e6 + 2 * 0.01;
    const svc = wire(UsageService, {
      usage: repo,
      errors: wire(ErrorsRepo, { db: db }),
      lookupPricing: tiered,
      clock: { now: () => new Date("2026-09-01T00:00:00Z") },
    });
    const res = await svc.query("p1", { groupBy: "date", from: "2026-08-31", to: "2026-08-31" });
    expect(res.summary.total.cost).toBeCloseTo(oldCost + newPeak + newPeak / 2, 12);
  });

  it("each scheduled reference is priced by its own seller's windows in the same query", async () => {
    // Two schedules in the catalog: Qwen's DeepSeek rows bill peak 08:00-22:00 Beijing every
    // day, DeepSeek's own rows only in weekday office hours. 2026-09-05 is a Saturday: 02:00Z
    // is 10:00 in Beijing (peak for Qwen, off-peak for DeepSeek), 15:00Z is 23:00 (off-peak for
    // both).
    const QWEN = { provider: "qwen-pay-as-you-go", modelId: "deepseek-v4.1-flash" };
    const DEEPSEEK = { provider: "deepseek", modelId: "deepseek-flash" };
    insert("2026-09-05", { ...QWEN, ts: "2026-09-05T02:00:00.000Z" });
    insert("2026-09-05", { ...QWEN, ts: "2026-09-05T15:00:00.000Z" });
    insert("2026-09-05", { ...DEEPSEEK, ts: "2026-09-05T02:00:00.000Z" });
    const svc = wire(UsageService, {
      usage: repo,
      errors: wire(ErrorsRepo, { db: db }),
      lookupPricing: async () => ({
        peak: { cacheRead: 1, cacheWrite: 2, output: 4 },
        offPeak: { cacheRead: 0.5, cacheWrite: 1, output: 2 },
      }),
      clock: { now: () => new Date("2026-09-05T12:00:00Z") },
    });
    const res = await svc.query("p1", { groupBy: "model", from: "2026-09-05", to: "2026-09-05" });
    const costOf = (ref: { provider: string; modelId: string }) =>
      res.groups.find((g) => g.provider === ref.provider && g.key === ref.modelId)?.cost;
    const peakCost = (10 * 1 + 1 * 2 + 5 * 4) / 1e6;
    expect(costOf(QWEN)).toBeCloseTo(peakCost + peakCost / 2, 10);
    expect(costOf(DEEPSEEK)).toBeCloseTo(peakCost / 2, 10);
  });

  it("a row the platform schedules is split by the platform's windows, whatever the catalog says", async () => {
    // Penguin Go sends a schedule with its catalog and the sync stores it per row. The id below
    // is one the built-in catalog schedules nowhere, so only the stored schedule can split it.
    // 2026-12-14 is a Monday: 08:00Z is 16:00 in Beijing (peak), 11:00Z is 19:00 (off-peak).
    const REF = { provider: "penguin-go", modelId: "deepseek-future" };
    insert("2026-12-14", { ...REF, ts: "2026-12-14T08:00:00.000Z" });
    insert("2026-12-14", { ...REF, ts: "2026-12-14T11:00:00.000Z" });
    const svc = wire(UsageService, {
      usage: repo,
      errors: wire(ErrorsRepo, { db: db }),
      lookupPricing: async () => ({
        peak: { cacheRead: 1, cacheWrite: 2, output: 4 },
        offPeak: { cacheRead: 0.5, cacheWrite: 1, output: 2 },
      }),
      offPeakSchedules: {
        get: () => undefined,
        list: () => [
          {
            ...REF,
            schedule: {
              rate: 0.5,
              utcOffsetMinutes: 480,
              peakDays: [1, 2, 3, 4, 5],
              peakHours: [
                [9, 12],
                [14, 18],
              ] as const,
            },
          },
        ],
        replaceAll: () => {},
        replaceProvider: () => {},
      },
      clock: { now: () => new Date("2026-12-14T12:00:00Z") },
    });
    const res = await svc.query("p1", { groupBy: "date", from: "2026-12-14", to: "2026-12-14" });
    const peakCost = (10 * 1 + 1 * 2 + 5 * 4) / 1e6;
    expect(res.summary.total.cost).toBeCloseTo(peakCost + peakCost / 2, 10);
    const sessions = await svc.costBySession(
      "p1",
      ["s1"],
      "2026-12-14T00:00:00.000Z",
      "2026-12-15T00:00:00.000Z",
    );
    expect(sessions.bySession.get("s1")).toBeCloseTo(peakCost + peakCost / 2, 10);
    // The chat header's own read of the Session prices it the same way.
    expect((await svc.sessionUsage("p1", "s1"))?.cost).toBeCloseTo(peakCost + peakCost / 2, 10);
  });

  it("summary cards: today / last 7 days / cumulative; Models without pricing flag hasUncosted", async () => {
    const now = new Date("2026-07-06T10:00:00");
    const today = formatLocalDate(now);
    insert(today);
    insert("2026-07-03"); // within the last 7 days
    insert("2026-06-01", { modelId: "m-unpriced" }); // only in the cumulative total; this Model has no pricing
    const svc = service(now);
    const res = await svc.query("p1", { groupBy: "date" });
    expect(res.summary.today.total).toBe(100);
    expect(res.summary.today.requests).toBe(1);
    expect(res.summary.last7d.total).toBe(200);
    expect(res.summary.total.total).toBe(300);
    expect(res.summary.total.cost).toBeCloseTo(ROW_COST * 2, 12);
    expect(res.summary.total.hasUncosted).toBe(true);
    expect(res.summary.last7d.hasUncosted).toBe(false);
  });

  it("price added later: no pricing at insert time; once configured, queries price it immediately", async () => {
    const now = new Date("2026-07-06T10:00:00");
    insert("2026-07-06", { modelId: "m-late" });
    const svc = service(now);

    const before = await svc.query("p1", { groupBy: "date" });
    expect(before.summary.total.cost).toBeNull();
    expect(before.summary.total.hasUncosted).toBe(true);

    pricing["m-late"] = { cacheRead: 1, cacheWrite: 1, output: 1 };
    const after = await svc.query("p1", { groupBy: "date" });
    expect(after.summary.total.cost).toBeCloseTo((10 + 1 + 5) / 1e6, 12);
    expect(after.summary.total.hasUncosted).toBe(false);
  });

  it("group aggregation: date sorted descending; agent/model/session dimensions with agentId drill-down; folded across Models", async () => {
    const now = new Date("2026-07-06T10:00:00");
    pricing.m2 = { cacheRead: 1, cacheWrite: 1, output: 1 };
    insert("2026-07-05", { agentId: "a1", sessionId: "s1", modelId: "m1" });
    insert("2026-07-06", { agentId: "a2", sessionId: "s2", modelId: "m2", total: 300 });
    insert("2026-07-06", { agentId: "a2", sessionId: "s3", modelId: "m1" });
    const svc = service(now);

    const byDate = await svc.query("p1", { groupBy: "date" });
    expect(byDate.groups.map((g) => g.key)).toEqual(["2026-07-06", "2026-07-05"]);
    expect(byDate.groups[0]!.total).toBe(400);
    expect(byDate.groups[0]!.requests).toBe(2);
    // Same date, folded across Models: one m2 row + one m1 row.
    expect(byDate.groups[0]!.cost).toBeCloseTo((10 + 1 + 5) / 1e6 + ROW_COST, 12);

    const byAgent = await svc.query("p1", { groupBy: "agent" });
    expect(byAgent.groups[0]!.key).toBe("a2"); // sorted by Token count descending

    const bySession = await svc.query("p1", { groupBy: "session", agentId: "a2" });
    expect(bySession.groups.map((g) => g.key).sort()).toEqual(["s2", "s3"]);

    // Not visible from another Project.
    const other = await svc.query("p-other", { groupBy: "date" });
    expect(other.groups).toEqual([]);
  });

  it("one Session's lifetime row is the row its Agent's per-Session list holds for it, and none before its first request", async () => {
    pricing.m2 = { cacheRead: 1, cacheWrite: 1, output: 1 };
    // s1 over two days and two models (a child Session's requests are stored under s1, with
    // its own origin), a sibling Session of the same Agent, and another Project's s1.
    insert("2026-06-01", { sessionId: "s1", modelId: "m1" });
    insert("2026-07-05", {
      sessionId: "s1",
      modelId: "m2",
      originSessionId: "s1-child",
      total: 300,
    });
    insert("2026-07-06", { sessionId: "s2", modelId: "m1" });
    insert("2026-07-06", { projectId: "p2", sessionId: "s1", modelId: "m1" });
    const svc = service(new Date("2026-07-06T10:00:00"));

    const listed = (await svc.query("p1", { groupBy: "session", agentId: "a1" })).groups;
    const own = await svc.sessionUsage("p1", "s1");
    expect(own).toEqual(listed.find((g) => g.key === "s1"));
    expect(own).toMatchObject({ key: "s1", total: 400, requests: 2 });
    expect(own!.cost).toBeCloseTo(ROW_COST + (10 + 1 + 5) / 1e6, 12);
    expect(await svc.sessionUsage("p1", "s-new")).toBeNull();
  });

  it("pricing is looked up for every reference the response prices, and only those", async () => {
    const now = new Date("2026-07-06T10:00:00");
    pricing["m-old"] = { cacheRead: 1, cacheWrite: 1, output: 1 };
    insert("2026-07-06", { modelId: "m1" });
    // Inside the last 30 days but outside the requested range: no surviving aggregate
    // covers it, so it must not be priced — and must not perturb the ones that are.
    insert("2026-06-20", { modelId: "m-old" });
    const asked: string[] = [];
    const svc = wire(UsageService, {
      usage: repo,
      errors: wire(ErrorsRepo, { db: db }),
      lookupPricing: async (p: string, provider: string, modelId: string) => {
        asked.push(modelId);
        return lookup(p, provider, modelId);
      },
      clock: { now: () => now },
    });
    const res = await svc.query("p1", { groupBy: "date", from: "2026-07-06", to: "2026-07-06" });
    expect(asked).toEqual(["m1"]);
    expect(res.summary.total.cost).toBeCloseTo(ROW_COST, 12);
    expect(res.summary.today.cost).toBeCloseTo(ROW_COST, 12);
    expect(res.groups[0]!.cost).toBeCloseTo(ROW_COST, 12);
    expect(res.series[0]!.cost).toBeCloseTo(ROW_COST, 12);
  });

  it("from/to filter the groups", async () => {
    const now = new Date("2026-07-06T10:00:00");
    insert("2026-07-06");
    insert("2026-06-20");
    insert("2026-05-01");
    const svc = service(now);
    const res = await svc.query("p1", {
      groupBy: "date",
      from: "2026-07-01",
      to: "2026-07-31",
    });
    expect(res.groups.map((g) => g.key)).toEqual(["2026-07-06"]);
    expect(res.groups[0]!.cost).toBeCloseTo(ROW_COST, 12);
  });

  // —— status → success-rate pipeline (carried per bucket on the time series) ——

  it("success counts: completed against a denominator of all non-aborted requests, whatever the failure was", async () => {
    const now = new Date("2026-07-06T10:00:00");
    for (let i = 0; i < 7; i++) insert("2026-07-06");
    insert("2026-07-06", { status: "failed", total: 0 });
    insert("2026-07-06", { status: "timeout", total: 0 });
    insert("2026-07-06", { status: "malformed", total: 0 });
    const res = await service(now).query("p1", {
      groupBy: "date",
      from: "2026-07-06",
      to: "2026-07-06",
    });

    // Three different failure statuses, none of them broken out: anything that is
    // not `completed` and not `aborted` counts against the rate, conservatively.
    expect(res.series[0]).toMatchObject({ requests: 10, completed: 7, denominator: 10 });
    const m1 = res.byModelSeries.find((s) => s.modelId === "m1")!;
    expect(m1.completed).toEqual([7]);
    expect(m1.denominator).toEqual([10]);
  });

  it('regression: aborted (the user clicked "Stop") is not a model failure — excluded from the denominator, so interrupts never drag the success rate down', async () => {
    const now = new Date("2026-07-06T10:00:00");
    for (let i = 0; i < 8; i++) insert("2026-07-06");
    // The user clicked "Stop" twice: under the old accounting, the success rate would drop to 8/10 = 80%.
    insert("2026-07-06", { status: "aborted", total: 0 });
    insert("2026-07-06", { status: "aborted", total: 0 });
    const range = { groupBy: "date", from: "2026-07-06", to: "2026-07-06" } as const;
    const res = await service(now).query("p1", range);

    const bucket = res.series[0]!;
    expect(bucket.completed).toBe(8);
    expect(bucket.denominator).toBe(8); // denominator excludes aborted
    expect(bucket.requests).toBe(10); // but the two interrupts are still requests
    expect(bucket.completed / bucket.denominator).toBe(1); // 100%, no longer dragged down by aborts
    // Per-entity counts follow the same rule — they are what the charts' rate lines read.
    expect(res.byAgentSeries[0]!).toMatchObject({ completed: [8], denominator: [8] });

    // A real failure still counts: add one more failed → 8/9.
    insert("2026-07-06", { status: "failed", total: 0 });
    const after = await service(now).query("p1", range);
    expect(after.series[0]!.denominator).toBe(9);
  });

  it("the model filter narrows series but not byModelSeries; the agent filter narrows both", async () => {
    const now = new Date("2026-07-06T10:00:00");
    insert("2026-07-06", { modelId: "m1", agentId: "a1" });
    insert("2026-07-06", { modelId: "m2", agentId: "a2", status: "failed", total: 0 });
    const svc = service(now);
    const range = { groupBy: "date", from: "2026-07-06", to: "2026-07-06" } as const;

    // Filtering by m1: the by-Model chart still draws m2 (for comparison), while
    // every filter-scoped aggregate — the main series included — narrows to m1.
    const filtered = await svc.query("p1", { ...range, modelId: "m1", provider: "custom" });
    expect(filtered.byModelSeries.map((s) => s.modelId).sort()).toEqual(["m1", "m2"]);
    expect(filtered.series[0]!.requests).toBe(1);

    // Filtering by a1: m2's requests belong to a2, so they leave both.
    const byAgent = await svc.query("p1", { ...range, agentId: "a1" });
    expect(byAgent.byModelSeries.map((s) => s.modelId)).toEqual(["m1"]);
    expect(byAgent.series[0]!.requests).toBe(1);
  });
});

describe("usage-service: tool requests in the Cost Center", () => {
  let db: DatabaseSync;
  let repo: UsageRepo;
  let svc: UsageService;
  const CHAT = { cacheRead: 1, cacheWrite: 2, output: 4 };
  const IMAGE = { cacheRead: 0, cacheWrite: 5, output: 30 };
  const pricing: Record<string, PricingRates> = { chat: CHAT, image: IMAGE, search: CHAT };
  const DAY = "2026-07-06";

  beforeEach(() => {
    db = openDatabase(":memory:");
    repo = wire(UsageRepo, { db: db });
    svc = wire(UsageService, {
      usage: repo,
      errors: wire(ErrorsRepo, { db: db }),
      lookupPricing: async (_p: string, _provider: string, modelId: string) => {
        const rates = pricing[modelId];
        return rates === undefined ? undefined : { peak: rates, offPeak: rates };
      },
      clock: { now: () => new Date(`${DAY}T10:00:00`) },
    });
  });
  afterEach(() => db.close());

  function insert(opts: Partial<Parameters<UsageRepo["insert"]>[0]> = {}): void {
    repo.insert({
      ts: `${DAY}T08:00:00.000Z`,
      date: DAY,
      projectId: "p1",
      agentId: "a1",
      sessionId: "s1",
      originSessionId: null,
      provider: "custom",
      modelId: "chat",
      cacheRead: 100,
      cacheWrite: 10,
      output: 5,
      total: 115,
      ...opts,
    });
  }
  const chatCost = (100 * 1 + 10 * 2 + 5 * 4) / 1e6;
  /** One image request: 200 prompt and 1,000 image output tokens. */
  const image = (opts: Partial<Parameters<UsageRepo["insert"]>[0]> = {}) =>
    insert({
      modelId: "image",
      cacheRead: 0,
      cacheWrite: 200,
      output: 1000,
      total: 1200,
      purpose: "@acme/tools:t2i",
      ...opts,
    });
  const imageCost = (200 * 5 + 1000 * 30) / 1e6;
  /** One search, which MMSP counts as 1,000 prompt tokens. */
  const search = () =>
    insert({
      modelId: "search",
      cacheRead: 0,
      cacheWrite: 1000,
      output: 0,
      total: 1000,
      purpose: "@acme/tools:search",
    });
  const searchCost = (1000 * 2) / 1e6;
  const day = { groupBy: "date", from: DAY, to: DAY } as const;

  it("Tokens count chat turns only, while requests and cost count the tool requests, which the summary and the list carry apart", async () => {
    insert();
    image();
    image();
    search();
    const res = await svc.query("p1", day);
    expect(res.summary.today).toMatchObject({
      total: 115,
      requests: 4,
      toolRequests: 3,
      hasUncosted: false,
    });
    expect(res.summary.today.cost).toBeCloseTo(chatCost + 2 * imageCost + searchCost, 12);
    expect(res.summary.today.toolCost).toBeCloseTo(2 * imageCost + searchCost, 12);
    // Costliest first.
    expect(res.tools.map((t) => [t.purpose, t.requests])).toEqual([
      ["@acme/tools:t2i", 2],
      ["@acme/tools:search", 1],
    ]);
    expect(res.tools[0]!.cost).toBeCloseTo(2 * imageCost, 12);
    // The Token trend is the chat turn's; the cost trend and the request count are everything's.
    expect(res.series[0]).toMatchObject({ cacheRead: 100, cacheWrite: 10, output: 5, total: 115 });
    expect(res.series[0]).toMatchObject({ requests: 4 });
    expect(res.series[0]!.cost).toBeCloseTo(chatCost + 2 * imageCost + searchCost, 12);
    expect(res.byModelSeries.map((s) => s.modelId).sort()).toEqual(["chat", "image", "search"]);
  });

  it("a range with no tool requests has none to list", async () => {
    insert();
    const res = await svc.query("p1", day);
    expect(res.tools).toEqual([]);
    expect(res.summary.today).toMatchObject({ toolRequests: 0, toolCost: null });
  });

  it("a tool request of a Session counts in its Session and Agent; one with no Session in the Project's totals alone", async () => {
    insert();
    image();
    image({ agentId: "", sessionId: "" });
    const res = await svc.query("p1", day);
    expect(res.summary.today.toolRequests).toBe(2);
    expect(res.summary.today.cost).toBeCloseTo(chatCost + 2 * imageCost, 12);
    expect(res.tools[0]).toMatchObject({ purpose: "@acme/tools:t2i", requests: 2 });

    const bySession = await svc.query("p1", { ...day, groupBy: "session" });
    expect(bySession.groups.map((g) => g.key)).toEqual(["s1"]);
    expect(bySession.groups[0]!.cost).toBeCloseTo(chatCost + imageCost, 12);
    const byAgent = await svc.query("p1", { ...day, groupBy: "agent" });
    expect(byAgent.groups.map((g) => [g.key, g.requests])).toEqual([["a1", 2]]);
    expect(res.byAgentSeries.map((s) => [s.agentId, s.requests])).toEqual([["a1", [2]]]);
    expect(res.agentIds).toEqual(["a1"]);
    const sessions = await svc.costBySession(
      "p1",
      ["s1"],
      "2000-01-01T00:00:00.000Z",
      "2100-01-01T00:00:00.000Z",
    );
    expect(sessions.bySession.get("s1")).toBeCloseTo(chatCost + imageCost, 12);
  });

  it("a tool request that failed before any usage fails the rate at no cost; a cancelled one is in neither", async () => {
    // A request the provider was paid for is recorded with its usage, as chat records one, so it
    // is charged; one that failed or was cancelled before reporting any is a 0-token row.
    image();
    image({ status: "fatal", cacheWrite: 0, output: 0, total: 0 });
    image({ status: "aborted", cacheWrite: 0, output: 0, total: 0 });
    const res = await svc.query("p1", day);
    expect(res.summary.today.toolCost).toBeCloseTo(imageCost, 12);
    expect(res.series[0]).toMatchObject({ requests: 3, completed: 1, denominator: 2 });
    expect(res.byModelSeries[0]).toMatchObject({ completed: [1], denominator: [2] });
    expect(res.tools[0]).toMatchObject({ requests: 3 });
  });

  it("a tool request on an unpriced model is counted and flagged, not priced", async () => {
    insert({ modelId: "unpriced", purpose: "@acme/tools:t2s" });
    const res = await svc.query("p1", day);
    expect(res.tools).toEqual([
      { purpose: "@acme/tools:t2s", requests: 1, cost: null, hasUncosted: true },
    ]);
    expect(res.summary.today).toMatchObject({ toolRequests: 1, toolCost: null, hasUncosted: true });
  });

  it("a model serving both chat and a tool is one entry in the model totals", () => {
    insert();
    insert({ purpose: "@acme/tools:t2t" });
    expect(svc.modelTotals("p1").totals).toEqual([
      { provider: "custom", modelId: "chat", tokens: 230, requests: 2 },
    ]);
  });
});

describe("usage-service model totals (unfiltered, for the models page)", () => {
  let db: DatabaseSync;
  let repo: UsageRepo;
  let service: UsageService;
  const lookup = async () => undefined;

  beforeEach(() => {
    db = openDatabase(":memory:");
    repo = wire(UsageRepo, { db: db });
    service = wire(UsageService, {
      usage: repo,
      errors: wire(ErrorsRepo, { db: db }),
      lookupPricing: lookup,
    });
  });
  afterEach(() => db.close());

  function insert(date: string, opts: Partial<Parameters<UsageRepo["insert"]>[0]> = {}): void {
    repo.insert({
      ts: `${date}T00:00:00.000Z`,
      date,
      projectId: "p1",
      agentId: "a1",
      sessionId: "s1",
      originSessionId: null,
      modelId: "m1",
      provider: "custom",
      cacheRead: 10,
      cacheWrite: 1,
      output: 5,
      total: 100,
      ...opts,
    });
  }

  it("sums every record a Model ever wrote, with no date or Agent window", () => {
    insert("2026-01-01");
    insert("2026-07-06");
    // A different Agent, and a date far outside any range the cost center offers: both count.
    insert("2020-03-02", { agentId: "a2" });
    const totals = service.modelTotals("p1").totals;
    expect(totals).toEqual([{ provider: "custom", modelId: "m1", tokens: 300, requests: 3 }]);
  });

  it("keys by the paired reference, so one id under two providers stays two entries", () => {
    insert("2026-07-06");
    insert("2026-07-06", { provider: "gateway" });
    const totals = service.modelTotals("p1").totals;
    expect(totals).toHaveLength(2);
    expect(totals.map((t) => t.provider).sort()).toEqual(["custom", "gateway"]);
  });

  it("is scoped to the Project, and a Model that never ran is absent rather than zero", () => {
    insert("2026-07-06");
    insert("2026-07-06", { projectId: "p2", modelId: "m-elsewhere" });
    const totals = service.modelTotals("p1").totals;
    expect(totals.map((t) => t.modelId)).toEqual(["m1"]);
  });
});

describe("usage-service series (zero-filled time-series buckets)", () => {
  let db: DatabaseSync;
  let repo: UsageRepo;
  let service: (now: Date) => UsageService;
  let pricing: Record<string, PricingRates | undefined>;
  const lookup = async (_p: string, _provider: string, modelId: string) => {
    const rates = pricing[modelId];
    return rates === undefined ? undefined : { peak: rates, offPeak: rates };
  };

  beforeEach(() => {
    db = openDatabase(":memory:");
    repo = wire(UsageRepo, { db: db });
    const errors = wire(ErrorsRepo, { db: db });
    service = (now: Date) =>
      wire(UsageService, { usage: repo, errors, lookupPricing: lookup, clock: { now: () => now } });
    pricing = { m1: { cacheRead: 0.3, cacheWrite: 3.75, output: 15 } };
  });
  afterEach(() => db.close());

  const ROW_COST = (10 * 0.3 + 1 * 3.75 + 5 * 15) / 1e6;

  function insert(date: string, opts: Partial<Parameters<UsageRepo["insert"]>[0]> = {}): void {
    repo.insert({
      ts: `${date}T00:00:00.000Z`,
      date,
      projectId: "p1",
      agentId: "a1",
      sessionId: "s1",
      originSessionId: null,
      modelId: "m1",
      provider: "custom",
      cacheRead: 10,
      cacheWrite: 1,
      output: 5,
      total: 100,
      ...opts,
    });
  }

  it("daily series: every bucket in the range appears exactly once, gaps as zeros; sums, cost, and success counts ride per bucket", async () => {
    const now = new Date("2026-07-06T10:00:00");
    insert("2026-07-02");
    insert("2026-07-02", { status: "failed", total: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
    insert("2026-07-02", { status: "aborted", total: 0, cacheRead: 0, cacheWrite: 0, output: 0 });
    insert("2026-07-04");
    const res = await service(now).query("p1", {
      groupBy: "date",
      from: "2026-07-01",
      to: "2026-07-05",
    });
    expect(res.granularity).toBe("day");
    expect(res.series.map((p) => p.bucket)).toEqual([
      "2026-07-01",
      "2026-07-02",
      "2026-07-03",
      "2026-07-04",
      "2026-07-05",
    ]);
    const d2 = res.series[1]!;
    expect(d2).toMatchObject({ total: 100, requests: 3, completed: 1, denominator: 2 });
    expect(d2.cost).toBeCloseTo(ROW_COST, 12);
    // Zero-filled gap: nothing happened, but the bucket exists (a line must not bridge it silently).
    expect(res.series[2]).toMatchObject({
      total: 0,
      requests: 0,
      completed: 0,
      denominator: 0,
      cost: null,
    });
  });

  it("weekly buckets key on the ISO week's Monday and aggregate everything in the week; monthly on yyyy-mm", async () => {
    const now = new Date("2026-07-20T10:00:00");
    insert("2026-07-07"); // Tuesday → week of Monday 2026-07-06
    insert("2026-07-12"); // Sunday  → same week
    insert("2026-07-13"); // Monday  → next week
    const weekly = await service(now).query("p1", {
      groupBy: "date",
      from: "2026-07-06",
      to: "2026-07-19",
      granularity: "week",
    });
    expect(weekly.granularity).toBe("week");
    expect(weekly.series.map((p) => p.bucket)).toEqual(["2026-07-06", "2026-07-13"]);
    expect(weekly.series[0]!.requests).toBe(2);
    expect(weekly.series[1]!.requests).toBe(1);

    const monthly = await service(now).query("p1", {
      groupBy: "date",
      from: "2026-06-15",
      to: "2026-07-19",
      granularity: "month",
    });
    expect(monthly.series.map((p) => p.bucket)).toEqual(["2026-06", "2026-07"]);
    expect(monthly.series[1]!.requests).toBe(3);
  });

  it("hourly buckets follow the server's local clock (the same timezone the date column records)", async () => {
    // Build ts from a local wall-clock time so the expectation holds in any test timezone.
    const at = (h: number, m: number) => new Date(2026, 6, 6, h, m);
    const dateStr = formatLocalDate(at(9, 0));
    insert(dateStr, { ts: at(9, 15).toISOString() });
    insert(dateStr, { ts: at(9, 45).toISOString() });
    insert(dateStr, { ts: at(11, 5).toISOString() });
    const res = await service(at(12, 0)).query("p1", {
      groupBy: "date",
      from: dateStr,
      to: dateStr,
      granularity: "hour",
    });
    expect(res.series).toHaveLength(24);
    const byBucket = new Map(res.series.map((p) => [p.bucket, p.requests]));
    expect(byBucket.get(`${dateStr}T09:00`)).toBe(2);
    expect(byBucket.get(`${dateStr}T10:00`)).toBe(0);
    expect(byBucket.get(`${dateStr}T11:00`)).toBe(1);
  });

  it("byAgentSeries aligns index-for-index with series, sorts by total descending, and ignores the agent filter (all agents stay visible)", async () => {
    const now = new Date("2026-07-06T10:00:00");
    insert("2026-07-01", { agentId: "small" });
    insert("2026-07-02", { agentId: "big" });
    insert("2026-07-02", { agentId: "big", status: "failed", total: 0 });
    const res = await service(now).query("p1", {
      groupBy: "date",
      from: "2026-07-01",
      to: "2026-07-03",
      agentId: "small",
    });
    expect(res.byAgentSeries.map((s) => s.agentId)).toEqual(["big", "small"]);
    expect(res.byAgentSeries[0]!.requests).toEqual([0, 2, 0]);
    // Per-bucket success counts ride along, per entity (the failed request counts toward the denominator only).
    expect(res.byAgentSeries[0]!.completed).toEqual([0, 1, 0]);
    expect(res.byAgentSeries[0]!.denominator).toEqual([0, 2, 0]);
    expect(res.byAgentSeries[1]!.requests).toEqual([1, 0, 0]);
    // The main series does honor the agent filter, like every other aggregate.
    expect(res.series.map((p) => p.requests)).toEqual([1, 0, 0]);
  });

  it("byModelSeries mirrors byAgentSeries for the model dimension: aligned, sorted, model-filter-free but agent-filtered", async () => {
    const now = new Date("2026-07-06T10:00:00");
    insert("2026-07-01", { modelId: "m1", agentId: "a1" });
    insert("2026-07-02", { modelId: "m2", agentId: "a1" });
    insert("2026-07-02", { modelId: "m2", agentId: "a1", status: "aborted", total: 0 });
    insert("2026-07-02", { modelId: "m2", agentId: "other" });
    const res = await service(now).query("p1", {
      groupBy: "date",
      from: "2026-07-01",
      to: "2026-07-03",
      agentId: "a1",
      modelId: "m1",
      provider: "custom",
    });
    // The model filter does not narrow the list; the agent filter does.
    expect(res.byModelSeries.map((s) => s.modelId)).toEqual(["m2", "m1"]);
    const m2 = res.byModelSeries[0]!;
    expect(m2.provider).toBe("custom");
    expect(m2.requests).toEqual([0, 2, 0]);
    expect(m2.completed).toEqual([0, 1, 0]);
    // Aborted is excluded from the denominator, same as everywhere else.
    expect(m2.denominator).toEqual([0, 1, 0]);
  });

  it("minute buckets: a trailing timestamp window zero-fills by minute and bounds every range-scoped aggregate", async () => {
    // Build everything from local wall-clock times so expectations hold in any test timezone.
    const at = (h: number, m: number, s = 0) => new Date(2026, 6, 6, h, m, s);
    const dateStr = formatLocalDate(at(10, 0));
    insert(dateStr, { ts: at(9, 58, 30).toISOString() }); // inside the window
    insert(dateStr, { ts: at(10, 20, 0).toISOString() }); // inside
    insert(dateStr, { ts: at(8, 30, 0).toISOString() }); // before the window: excluded
    const res = await service(at(10, 30)).query("p1", {
      groupBy: "date",
      from: dateStr,
      to: dateStr,
      granularity: "minute",
      fromTs: at(9, 30).toISOString(),
      toTs: at(10, 30).toISOString(),
    });
    expect(res.granularity).toBe("minute");
    expect(res.series).toHaveLength(61);
    expect(res.series[0]!.bucket).toBe(`${dateStr}T09:30`);
    expect(res.series.at(-1)!.bucket).toBe(`${dateStr}T10:30`);
    const byBucket = new Map(res.series.map((p) => [p.bucket, p.requests]));
    expect(byBucket.get(`${dateStr}T09:58`)).toBe(1);
    expect(byBucket.get(`${dateStr}T10:20`)).toBe(1);
    // The pre-window row is outside the ts bounds everywhere the range applies.
    expect(res.summary.total.requests).toBe(2);
    expect(res.series.reduce((s, p) => s + p.requests, 0)).toBe(2);
    // The per-entity series are index-aligned with the same minute skeleton, so the
    // charts can read entity[i] against series[i] without carrying bucket keys of their own.
    for (const entity of [...res.byAgentSeries, ...res.byModelSeries]) {
      expect(entity.requests).toHaveLength(res.series.length);
      expect(entity.completed).toHaveLength(res.series.length);
      expect(entity.denominator).toHaveLength(res.series.length);
      expect(entity.requests.filter((n) => n > 0)).toHaveLength(2);
      const at = (bucket: string) =>
        entity.requests[res.series.findIndex((p) => p.bucket === bucket)];
      expect(at(`${dateStr}T09:58`)).toBe(1);
      expect(at(`${dateStr}T10:20`)).toBe(1);
    }
  });

  it("minute granularity without a timestamp window is rejected", async () => {
    const now = new Date("2026-07-06T10:00:00");
    await expect(
      service(now).query("p1", { groupBy: "date", granularity: "minute" }),
    ).rejects.toThrow(/fromTs/);
  });

  it("defaults: no from/to serves the last 30 days; no granularity means day", async () => {
    const now = new Date("2026-07-06T10:00:00");
    insert("2026-07-06");
    const res = await service(now).query("p1", { groupBy: "date" });
    expect(res.granularity).toBe("day");
    expect(res.series).toHaveLength(30);
    expect(res.series[0]!.bucket).toBe("2026-06-07");
    expect(res.series.at(-1)!).toMatchObject({ bucket: "2026-07-06", requests: 1 });
  });

  it("rejects a range × precision that would materialize an oversized series", async () => {
    const now = new Date("2026-07-06T10:00:00");
    await expect(
      service(now).query("p1", {
        groupBy: "date",
        from: "2025-07-01",
        to: "2026-07-01",
        granularity: "hour",
      }),
    ).rejects.toThrow(/granularity/);
  });
});

describe("bucket enumeration across a DST transition", () => {
  // The zero-fill skeleton and SQLite's `strftime(..., 'localtime')` must agree key for key.
  // A fall-back replays a whole local hour, so two instants an hour apart share one key;
  // the enumeration has to emit that key once, or one of the two points it feeds stays empty.
  let restoreZone: () => void;
  beforeEach(() => {
    restoreZone = switchTimeZone("America/New_York");
  });
  afterEach(() => restoreZone());

  /** 2026-11-01 01:00 EDT (UTC-4) — the hour after this one is replayed as EST (UTC-5). */
  const foldStart = new Date(Date.UTC(2026, 10, 1, 5, 0));
  const foldEnd = new Date(Date.UTC(2026, 10, 1, 7, 0)); // 02:00 EST, past the replay

  it("minute keys over a replayed hour are unique and stay ascending", () => {
    const keys = enumerateTsBuckets(foldStart, foldEnd, "minute");
    expect(new Set(keys).size).toBe(keys.length);
    expect([...keys].sort()).toEqual(keys);
    expect(keys.filter((k) => k === "2026-11-01T01:30")).toEqual(["2026-11-01T01:30"]);
    expect(keys.at(0)).toBe("2026-11-01T01:00");
    expect(keys.at(-1)).toBe("2026-11-01T02:00");
  });

  it("hour keys over the same window collapse the replayed hour to one bucket", () => {
    expect(enumerateTsBuckets(foldStart, foldEnd, "hour")).toEqual([
      "2026-11-01T01:00",
      "2026-11-01T02:00",
    ]);
    // The date-driven path walks the same clock: a 25-hour local day still has 24 hour keys.
    const day = enumerateBuckets("2026-11-01", "2026-11-01", "hour");
    expect(new Set(day).size).toBe(day.length);
    expect(day).toHaveLength(24);
  });

  it("a spring-forward day is short a key rather than inventing the hour that never happened", () => {
    const day = enumerateBuckets("2026-03-08", "2026-03-08", "hour");
    expect(day).toHaveLength(23);
    expect(day).not.toContain("2026-03-08T02:00");
  });
});

describe("usage-service.queryErrors (error table paging)", () => {
  let db: DatabaseSync;
  let errors: ErrorsRepo;
  let service: UsageService;

  beforeEach(() => {
    db = openDatabase(":memory:");
    errors = wire(ErrorsRepo, { db: db });
    service = wire(UsageService, {
      usage: wire(UsageRepo, { db: db }),
      errors,
      lookupPricing: async () => undefined,
      clock: { now: () => new Date() },
    });
    // 25 rows, oldest first — so "newest first" ordering is observable across a page boundary.
    for (let i = 0; i < 25; i += 1) {
      errors.insert({
        ts: `2026-07-27T00:00:${String(i).padStart(2, "0")}.000Z`,
        date: "2026-07-27",
        projectId: "p1",
        agentId: "a1",
        sessionId: "s1",
        source: "http",
        kind: "expected",
        code: `code_${i}`,
        status: 400,
        message: `m${i}`,
      });
    }
  });
  afterEach(() => db.close());

  it("pages through rows, not records, once a day's repeats fold", () => {
    // Ten more of one error on the same day: one more row, ten more records.
    for (let i = 0; i < 10; i += 1) {
      errors.insert({
        ts: `2026-07-27T01:00:${String(i).padStart(2, "0")}.000Z`,
        date: "2026-07-27",
        projectId: "p1",
        agentId: "a1",
        sessionId: "s1",
        source: "messaging",
        kind: "expected",
        code: "messaging_connect_failed",
        status: null,
        message: "gateway stopped acknowledging heartbeats",
      });
    }
    const first = service.queryErrors("p1", { offset: 0, limit: 20 });
    expect(first.total).toBe(35);
    expect(first.rows).toBe(26);
    expect(first.items[0]).toMatchObject({ code: "messaging_connect_failed", count: 10 });
    expect(service.queryErrors("p1", { offset: 20, limit: 20 }).items).toHaveLength(6);
  });

  it("filters before it offsets, so a later page never slides onto rows the summary excluded", () => {
    // Five newer rows from another Agent, i.e. sitting at the head of the unfiltered table. If
    // the offset were counted over that table and the filter applied afterwards, both pages
    // below would come back shifted (and page two short); filtering first is what makes the
    // 25-row filtered set page cleanly as 20 + 5.
    for (let i = 0; i < 5; i += 1) {
      errors.insert({
        ts: `2026-07-28T00:00:0${i}.000Z`,
        date: "2026-07-28",
        projectId: "p1",
        agentId: "other",
        sessionId: "s2",
        source: "http",
        kind: "expected",
        code: `other_${i}`,
        status: 400,
        message: "m",
      });
    }
    const scoped = { offset: 0, limit: 20, agentId: "a1" };
    const first = service.queryErrors("p1", scoped);
    expect(first.total).toBe(25); // the other Agent's five are outside the count, not just the page
    expect(first.items[0]!.code).toBe("code_24");
    expect(first.items.at(-1)!.code).toBe("code_5");
    const second = service.queryErrors("p1", { ...scoped, offset: 20 });
    expect(second.items.map((e) => e.code)).toEqual([
      "code_4",
      "code_3",
      "code_2",
      "code_1",
      "code_0",
    ]);
    // Unfiltered, the same offset lands on entirely different rows — the filter is doing work.
    const unscoped = service.queryErrors("p1", { offset: 20, limit: 20 });
    expect(unscoped.total).toBe(30);
    expect(unscoped.items.map((e) => e.code)).toEqual([
      "code_9",
      "code_8",
      "code_7",
      "code_6",
      "code_5",
      "code_4",
      "code_3",
      "code_2",
      "code_1",
      "code_0",
    ]);
  });
});

describe("server calendar, instant windows, and error day grouping", () => {
  let db: DatabaseSync;
  let usageRepo: UsageRepo;
  let errorsRepo: ErrorsRepo;
  const projects = { findById: (id: string) => (id === CTX.projectId ? { projectId: id } : null) };
  const makeRecorder = (at: () => Date) =>
    wire(UsageRecorder, { usage: usageRepo, projects, clock: { now: at } });
  const makeService = (now: Date) =>
    wire(UsageService, {
      usage: usageRepo,
      errors: errorsRepo,
      lookupPricing: async () => ({
        peak: { cacheRead: 1, cacheWrite: 1, output: 1 },
        offPeak: { cacheRead: 1, cacheWrite: 1, output: 1 },
      }),
      clock: { now: () => now },
    });
  const makeApp = (svc: UsageService) => {
    const app = new Hono<AppEnv>();
    app.onError(handleError);
    app.use("*", async (c, next) => {
      c.set("user", { userId: "u1", isAdmin: false } as never);
      await next();
    });
    app.route(
      "/api/projects/:projectId/usage",
      usageRoutes({
        access: {
          find: () => null,
          requireProjectAccess: () => ({}) as never,
          canAccess: () => true,
          requireProjectOwner: () => ({}) as never,
          accessibleProjectIds: () => [CTX.projectId],
          listProjects: async () => [],
        },
        usageService: svc,
      }),
    );
    return app;
  };
  const seedError = (ts: string, code = "e1") =>
    errorsRepo.insert({
      ts,
      date: formatLocalDate(new Date(ts)),
      projectId: CTX.projectId,
      agentId: CTX.agentId,
      sessionId: CTX.sessionId,
      source: "messaging",
      kind: "expected",
      code,
      status: null,
      message: "same failure",
    });

  beforeEach(() => {
    db = openDatabase(":memory:");
    usageRepo = wire(UsageRepo, { db });
    errorsRepo = wire(ErrorsRepo, { db });
  });
  afterEach(() => db.close());

  it("keeps pure instant windows accurate across midnight and UTC+14 without widening explicit dates", async () => {
    const restore = switchTimeZone("Pacific/Kiritimati");
    try {
      let at = new Date("2026-12-25T22:59:59.999Z");
      const rec = makeRecorder(() => at);
      await rec.record(CTX, tokenUsage(counts(100), counts(100)));
      seedError(at.toISOString(), "before");
      at = new Date("2026-12-25T23:30:00.000Z"); // 2026-12-26 13:30 in UTC+14
      await rec.record(CTX, tokenUsage(counts(100), counts(100)));
      seedError(at.toISOString(), "inside");

      const svc = makeService(new Date("2026-12-26T00:00:00.000Z"));
      const tsWin = { fromTs: "2026-12-25T23:00:00.000Z", toTs: "2026-12-26T00:00:00.000Z" };
      const narrow = { groupBy: "date" as const, from: "2026-12-25", to: "2026-12-25", ...tsWin };
      for (const granularity of ["day", "hour", "minute"] as const) {
        const res = await svc.query(CTX.projectId, { ...narrow, granularity });
        expect(res.summary.total).toMatchObject({ requests: 0, total: 0 });
        expect(res.series.reduce((acc, p) => acc + p.requests, 0)).toBe(0);
      }
      expect(svc.clearErrors(CTX.projectId, narrow)).toBe(0);

      const oneSided = await svc.query(CTX.projectId, {
        groupBy: "date",
        granularity: "hour",
        from: "2026-12-20",
        ...tsWin,
      });
      expect(oneSided.summary.total.total).toBe(100);
      expect(oneSided.series.find((p) => p.bucket === "2026-12-26T13:00")?.total).toBe(100);

      const clippedHourly = await svc.query(CTX.projectId, {
        groupBy: "date",
        granularity: "hour",
        from: "2026-12-26",
        to: "2026-12-26",
        fromTs: "2026-12-25T09:00:00.000Z",
        toTs: "2026-12-26T00:00:00.000Z",
      });
      expect(clippedHourly.series[0]?.bucket).toBe("2026-12-26T00:00");

      const pureDay = await svc.query(CTX.projectId, { groupBy: "date", ...tsWin });
      expect(pureDay).toMatchObject({ from: "2026-12-24", to: "2026-12-27" });
      expect(pureDay.series.map((p) => p.bucket)).toEqual(["2026-12-26"]);
      expect(pureDay.summary.total).toMatchObject({ requests: 1, total: 100 });
      expect(svc.clearErrors(CTX.projectId, { from: pureDay.from, to: pureDay.to, ...tsWin })).toBe(
        1,
      );
    } finally {
      restore();
    }
  });

  it("resolves days on the server calendar, aligns repo and skeleton buckets via Temporal, and rejects out-of-domain queries", async () => {
    const restoreSh = switchTimeZone("Asia/Shanghai");
    try {
      await makeRecorder(() => new Date("2026-12-26T01:30:00.000Z")).record(
        CTX,
        tokenUsage(counts(100), counts(100)),
      );
      await makeRecorder(() => new Date("2026-12-27T01:30:00.000Z")).record(
        CTX,
        tokenUsage(counts(100), counts(100)),
      );
      seedError("2026-12-18T01:00:00.000Z", "old");
      seedError("2026-12-26T01:00:00.000Z", "recent");
      const app = makeApp(makeService(new Date("2026-12-26T02:00:00.000Z")));
      const days7 = (await (
        await app.request(`http://localhost/api/projects/${CTX.projectId}/usage?days=7`)
      ).json()) as UsageResponse;
      const errDays7 = (await (
        await app.request(
          `http://localhost/api/projects/${CTX.projectId}/usage/errors?offset=0&limit=5&days=7`,
        )
      ).json()) as { total: number; rows: number };
      const allTime = (await (
        await app.request(`http://localhost/api/projects/${CTX.projectId}/usage`)
      ).json()) as UsageResponse;
      expect(days7).toMatchObject({
        serverTimeZone: "Asia/Shanghai",
        from: "2026-12-20",
        to: "2026-12-26",
        summary: { last7d: { total: 100 }, total: { total: 100 } },
      });
      expect(errDays7).toEqual({
        items: [expect.objectContaining({ code: "recent" })],
        total: 1,
        rows: 1,
      });
      expect(allTime.summary).toMatchObject({ last7d: { total: 100 }, total: { total: 200 } });

      for (const bad of [
        "days=",
        "days=0",
        "days=36501",
        "days=1&from=2026-12-26&to=2026-12-26",
        "days=1&fromTs=2026-12-26T01:00:00Z&toTs=2026-12-26T02:00:00Z",
        "fromTs=nope&toTs=2026-12-26T02:00:00Z",
        "fromTs=2026-12-26T02:00:00Z&toTs=2026-12-26T01:00:00Z",
        "fromTs=2026-12-26T01:00:00.0001Z&toTs=2026-12-26T02:00:00.000Z",
        "fromTs=1972-12-31T23:00:00.000Z&toTs=1972-12-31T23:59:59.000Z",
        "fromTs=2999-12-31T23:00:00.000Z&toTs=2999-12-31T23:59:59.999Z",
      ]) {
        expect(
          (await app.request(`http://localhost/api/projects/${CTX.projectId}/usage?${bad}`)).status,
        ).toBe(400);
        expect(
          (await app.request(`http://localhost/api/projects/${CTX.projectId}/usage/errors?${bad}`))
            .status,
        ).toBe(400);
      }
    } finally {
      restoreSh();
    }

    const restoreLh = switchTimeZone("Australia/Lord_Howe");
    try {
      const lh = await makeService(new Date("2026-04-04T16:00:00.000Z")).query(CTX.projectId, {
        groupBy: "date",
        granularity: "hour",
        fromTs: "2026-04-04T14:40:00.000Z",
        toTs: "2026-04-04T15:40:00.000Z",
      });
      expect(lh.series.map((p) => p.bucket)).toEqual(["2026-04-05T01:00", "2026-04-05T02:00"]);
    } finally {
      restoreLh();
    }

    const restoreAsuncion = switchTimeZone("America/Asuncion");
    try {
      db.exec("DELETE FROM usage_records; DELETE FROM error_records");
      const at = new Date("2026-07-15T03:00:00.000Z");
      await makeRecorder(() => at).record(CTX, tokenUsage(counts(100), counts(100)));
      seedError("2026-07-15T04:00:00.000Z", "at_four");
      const svc = makeService(at);
      const res = await svc.query(CTX.projectId, {
        groupBy: "date",
        granularity: "hour",
        fromTs: "2026-07-15T03:00:00Z",
        toTs: "2026-07-15T04:00:00Z",
      });
      expect(res.series.find((p) => p.bucket === "2026-07-15T00:00")?.total).toBe(100);
      expect(
        svc.clearErrors(CTX.projectId, {
          from: "2026-07-14",
          to: "2026-07-16",
          fromTs: "2026-07-15T03:00:00Z",
          toTs: "2026-07-15T03:59:59Z",
        }),
      ).toBe(0);
      expect(
        svc.clearErrors(CTX.projectId, {
          from: "2026-07-14",
          to: "2026-07-16",
          fromTs: "2026-07-15T03:00:00Z",
          toTs: "2026-07-15T04:00:00Z",
        }),
      ).toBe(1);
    } finally {
      restoreAsuncion();
    }
  });

  it("folds repeated errors by server day across Shanghai/LA midnight while preserving explicit utcOffsetMinutes", async () => {
    const checkZone = async (tz: string, offset: number) => {
      const restore = switchTimeZone(tz);
      try {
        db.exec("DELETE FROM error_records");
        for (const ts of ["2026-12-25T15:50:00.000Z", "2026-12-25T16:10:00.000Z"]) {
          seedError(ts);
        }
        const app = makeApp(makeService(new Date("2026-12-26T00:00:00.000Z")));
        const serverDay = (await (
          await app.request(`http://localhost/api/projects/${CTX.projectId}/usage`)
        ).json()) as UsageResponse;
        const explicit = (await (
          await app.request(
            `http://localhost/api/projects/${CTX.projectId}/usage/errors?offset=0&limit=20&utcOffsetMinutes=${offset}`,
          )
        ).json()) as { rows: number; total: number };
        return {
          serverRows: serverDay.errors.rows,
          total: serverDay.errors.total,
          explicitRows: explicit.rows,
        };
      } finally {
        restore();
      }
    };
    expect(await checkZone("Asia/Shanghai", -480)).toEqual({
      serverRows: 2,
      total: 2,
      explicitRows: 1,
    });
    expect(await checkZone("America/Los_Angeles", 480)).toEqual({
      serverRows: 1,
      total: 2,
      explicitRows: 2,
    });
  });
});
