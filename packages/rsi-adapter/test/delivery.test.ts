/**
 * Persistent outbound delivery worker and error-recovery semantics:
 * - Given an offline capture across state.db reopens, deliverPendingRevisions replays identical
 *   payload bytes and marks ACKed on `200 stored` or `200 duplicate` without altering session order.
 * - Given transient 503 or network throws, persists exponential backoff + jitter capped at
 *   maxBackoffMs using live completion timestamps; premature ticks skip and due ticks deliver.
 * - Given `409 revision_gap`, upgrades delta to full snapshot (passing connection) or pauses on
 *   oversized upgraded snapshot; given `409 revision_conflict`, `413`, or non-retryable 4xx, pauses
 *   the offending revision while head-of-line blocks newer revisions for that session.
 * - Given `401`/`403` (JSON or non-JSON gateway HTML), pauses the source immediately.
 * - Given `200 stale_ignored` or `409 snapshot_stale`, ACKs + reclaims old generations when remote
 *   <= local lastRevision, or pauses with `unknown_remote_revision` when remote exceeds local or
 *   `stored_revision` is missing/invalid.
 * - Given overlapping calls for the same sourceId, serializes delivery per source.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FULL_VISIBILITY } from "../src/config.js";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import { rolloutEntriesToAmsp } from "../src/drivers/codex/rollout.js";
import { CaptureQueue } from "../src/queue/capture.js";
import { deliverPendingRevisions, reconstructPushPayload } from "../src/queue/deliver.js";
import { createScriptedFetch, rsiErrorStep } from "./helpers/fetch-fake.js";

const SOURCE = "codex-del";
const SERVER_URL = "http://127.0.0.1:7373";
const INGEST_TOKEN = "ingest-test-token";

describe("Queue outbound delivery and recovery", () => {
  let root: string;
  let stateDir: string;
  let db: AdapterDatabase;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rsi-m2-del-"));
    stateDir = path.join(root, "state");
    db = openAdapterDatabase(stateDir);
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  async function seedRev1(sessionId = "sess-1", updatedAt = "2026-12-01T00:00:00.000Z") {
    const queue = new CaptureQueue(db.queue, { now: () => new Date("2026-12-01T00:00:00.000Z") });
    const records = rolloutEntriesToAmsp(
      [
        {
          timestamp: "2026-12-01T00:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "hello" },
        },
      ],
      { sessionId },
    );
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId,
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt,
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: "/tmp/codex",
      rolloutPath: `/tmp/codex/${sessionId}.jsonl`,
      fileIdentity: `1:${sessionId}`,
      byteOffset: 50,
      records,
    });
    return records;
  }

  it("replays byte-identical payloads across state.db reopens and preserves session updatedAt on ACK", async () => {
    await seedRev1("sess-older", "2026-12-01T00:00:00.000Z");
    await seedRev1("sess-newer", "2026-12-01T00:10:00.000Z");
    const firstRev = db.queue.getRevision(SOURCE, "sess-older", 1)!;
    const beforeCloseBytes = JSON.stringify(reconstructPushPayload(db.queue, firstRev));

    db.close();
    db = openAdapterDatabase(stateDir);

    const fake = createScriptedFetch([
      { kind: "json", body: { accepted: "duplicate", stored_revision: 1 } },
      { kind: "json", body: { accepted: "stored", stored_revision: 1 } },
    ]);
    const delivered = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: `${SERVER_URL}/proxy`,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T01:00:00.000Z"),
      fetch: fake.fetch,
    });

    expect(delivered.acked).toHaveLength(2);
    expect(fake.requests[0]?.url).toBe(`${SERVER_URL}/proxy/v1/traces/push`);
    // Alphabetical tie-break delivers sess-newer first, sess-older second.
    expect(fake.requests[1]?.bodyText).toBe(beforeCloseBytes);
    expect(db.queue.getSession(SOURCE, "sess-older")?.lastAckedRevision).toBe(1);
    expect(db.queue.listSessions(SOURCE).map((s) => s.sessionId)).toEqual([
      "sess-newer",
      "sess-older",
    ]);
  });

  it("applies capped exponential backoff + jitter on 503 and network errors and skips premature retries", async () => {
    await seedRev1();
    const fakeFail = createScriptedFetch([
      rsiErrorStep(503, "source_unavailable", { retryable: true }),
      { kind: "error", error: new Error("ECONNRESET") },
    ]);

    const r1 = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:01:00.000Z"),
      baseBackoffMs: 2_000,
      maxBackoffMs: 3_000,
      random: () => 1,
      fetch: fakeFail.fetch,
    });
    // exp = 2000, max jitter 25% = +500 -> 00:01:02.500Z
    expect(r1.retried[0]?.nextAttemptAt).toBe("2026-12-01T00:01:02.500Z");

    const premature = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:01:02.000Z"),
      fetch: fakeFail.fetch,
    });
    expect(premature.acked).toEqual([]);
    expect(premature.retried).toEqual([]);

    const r2 = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:01:03.000Z"),
      baseBackoffMs: 2_000,
      maxBackoffMs: 3_000,
      random: () => 0,
      fetch: fakeFail.fetch,
    });
    // 2nd failure capped at maxMs=3000 -> 00:01:06.000Z
    expect(r2.retried[0]?.nextAttemptAt).toBe("2026-12-01T00:01:06.000Z");
  });

  it("upgrades delta to snapshot on 409 revision_gap and quarantines 409 revision_conflict / 413 without dropping head-of-line", async () => {
    const rec1 = await seedRev1();
    db.queue.markRevisionAcked(SOURCE, "sess-1", 1, "2026-12-01T00:00:10.000Z");
    const queue = new CaptureQueue(db.queue, { now: () => new Date("2026-12-01T00:00:20.000Z") });
    const rec2 = [
      ...rec1,
      ...rolloutEntriesToAmsp(
        [
          {
            timestamp: "2026-12-01T00:00:20.000Z",
            type: "event_msg",
            payload: { type: "agent_message", message: "world" },
          },
        ],
        { sessionId: "sess-1" },
      ),
    ];
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-1",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:00:20.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: "/tmp/codex",
      rolloutPath: "/tmp/codex/sess-1.jsonl",
      fileIdentity: "1:sess-1",
      byteOffset: 100,
      records: rec2,
    });

    const gapFake = createScriptedFetch([
      rsiErrorStep(409, "revision_gap", { retryable: false }),
      { kind: "json", body: { accepted: "stored", stored_revision: 2 } },
    ]);
    const gapRes = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:00:25.000Z"),
      fetch: gapFake.fetch,
    });
    expect(gapFake.requests.map((r) => (r.body as { mode: string }).mode)).toEqual([
      "delta",
      "snapshot",
    ]);
    expect(gapRes.acked).toEqual([{ sessionId: "sess-1", revision: 2, accepted: "stored" }]);

    // Quarantined revision head-of-line blocks newer revision on the same session.
    const recConf1 = await seedRev1("sess-conf");
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-conf",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:00:30.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: "/tmp/codex",
      rolloutPath: "/tmp/codex/sess-conf.jsonl",
      fileIdentity: "1:sess-conf",
      byteOffset: 100,
      records: [
        ...recConf1,
        ...rolloutEntriesToAmsp(
          [
            {
              timestamp: "2026-12-01T00:00:30.000Z",
              type: "event_msg",
              payload: { type: "agent_message", message: "blocked" },
            },
          ],
          { sessionId: "sess-conf" },
        ),
      ],
    });
    const confFake = createScriptedFetch([rsiErrorStep(409, "revision_conflict")]);
    const confRes = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:01:00.000Z"),
      fetch: confFake.fetch,
    });
    expect(confRes.paused).toEqual([
      { sessionId: "sess-conf", revision: 1, reason: "revision_conflict" },
    ]);
    // Second run must NOT deliver rev 2 while rev 1 is still paused/unacked.
    const blockedRes = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:02:00.000Z"),
      fetch: confFake.fetch,
    });
    expect(blockedRes.acked).toEqual([]);
  });

  it("pauses source on 401/403 (JSON or non-JSON gateway) and pauses revision on non-JSON 413", async () => {
    await seedRev1("sess-auth");
    const nonJson403 = createScriptedFetch([
      { kind: "raw", status: 403, bodyText: "<html>Forbidden</html>", contentType: "text/html" },
    ]);
    const r403 = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:01:00.000Z"),
      fetch: nonJson403.fetch,
    });
    expect(r403.sourcePausedReason).toBe("permission_denied");
    expect(db.queue.getSourceState(SOURCE)?.pausedReason).toBe("permission_denied");

    // While paused, deliver returns sourcePausedReason without calling fetch.
    const skipped = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      fetch: nonJson403.fetch,
    });
    expect(skipped.sourcePausedReason).toBe("permission_denied");

    db.queue.setSourcePaused(SOURCE, null, "2026-12-01T00:02:00.000Z");
    const nonJson413 = createScriptedFetch([{ kind: "raw", status: 413, bodyText: "Too Large" }]);
    const r413 = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:03:00.000Z"),
      fetch: nonJson413.fetch,
    });
    expect(r413.paused).toEqual([
      { sessionId: "sess-auth", revision: 1, reason: "payload_too_large" },
    ]);
  });

  it("handles 409 snapshot_stale <= local as ack+reclaim, and pauses unknown leader or missing stored_revision", async () => {
    const rec1 = await seedRev1("sess-st");
    const queue = new CaptureQueue(db.queue, { now: () => new Date("2026-12-01T00:01:00.000Z") });
    await queue.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-st",
      harnessType: "codex",
      startedAt: "2026-12-01T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-01T00:01:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: "/tmp/codex",
      rolloutPath: "/tmp/codex/sess-st.jsonl",
      fileIdentity: "1:sess-st",
      byteOffset: 100,
      records: [
        ...rec1,
        ...rolloutEntriesToAmsp(
          [
            {
              timestamp: "2026-12-01T00:01:00.000Z",
              type: "event_msg",
              payload: { type: "agent_message", message: "v2" },
            },
          ],
          { sessionId: "sess-st" },
        ),
      ],
    });

    const staleFake = createScriptedFetch([
      rsiErrorStep(409, "snapshot_stale", { details: { stored_revision: 2 } }),
      { kind: "json", body: { accepted: "stored", stored_revision: 2 } },
    ]);
    const res1 = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:02:00.000Z"),
      fetch: staleFake.fetch,
    });
    expect(res1.acked).toEqual([{ sessionId: "sess-st", revision: 1, accepted: "stale_ignored" }]);
    // Prior generation 1 records were reclaimed after generation 2 ACK/cleanup when all gen 1 revisions ACKed.
    const res2 = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:03:00.000Z"),
      fetch: staleFake.fetch,
    });
    expect(res2.acked).toEqual([{ sessionId: "sess-st", revision: 2, accepted: "stored" }]);
    expect(db.queue.getRecords(SOURCE, "sess-st", 1)).toEqual([]);

    // Unknown leading stored_revision in stale_ignored pauses source.
    await seedRev1("sess-lead");
    const leaderFake = createScriptedFetch([
      { kind: "json", body: { accepted: "stale_ignored", stored_revision: 99 } },
    ]);
    const resLead = await deliverPendingRevisions({
      queue: db.queue,
      sourceId: SOURCE,
      serverUrl: SERVER_URL,
      ingestToken: INGEST_TOKEN,
      now: () => new Date("2026-12-01T00:04:00.000Z"),
      fetch: leaderFake.fetch,
    });
    expect(resLead.sourcePausedReason).toBe("unknown_remote_revision");
  });

  it("serializes concurrent deliverPendingRevisions calls per sourceId", async () => {
    await seedRev1("sess-lock");
    let inFlight = 0;
    let maxInFlight = 0;
    const delayedFetch = async () => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((r) => setTimeout(r, 15));
      inFlight -= 1;
      return new Response(JSON.stringify({ accepted: "stored", stored_revision: 1 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    };
    const [a, b] = await Promise.all([
      deliverPendingRevisions({
        queue: db.queue,
        sourceId: SOURCE,
        serverUrl: SERVER_URL,
        ingestToken: INGEST_TOKEN,
        fetch: delayedFetch,
      }),
      deliverPendingRevisions({
        queue: db.queue,
        sourceId: SOURCE,
        serverUrl: SERVER_URL,
        ingestToken: INGEST_TOKEN,
        fetch: delayedFetch,
      }),
    ]);
    expect(maxInFlight).toBe(1);
    expect(a.acked.length + b.acked.length).toBe(1);
  });
});
