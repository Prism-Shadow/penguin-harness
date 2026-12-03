/**
 * Daemon capture→delivery loop:
 * - Given a pending spool event, a tick pulls that session once, consumes the event, and a
 *   null-session event is consumed without a pull.
 * - Given a pull failure, the spool event stays pending for the next tick.
 */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { TracesPullResponse } from "@prismshadow/rsi-protocol";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FULL_VISIBILITY } from "../src/config.js";
import { openAdapterDatabase, type AdapterDatabase } from "../src/db.js";
import type { HarnessDriver } from "../src/drivers/types.js";
import { CaptureQueue } from "../src/queue/capture.js";
import {
  runCaptureDeliveryTick,
  startCaptureDeliveryLoop,
  type CaptureDeliveryLoopOptions,
} from "../src/queue/daemon.js";
import { rolloutEntriesToAmsp } from "../src/drivers/codex/rollout.js";
import { createScriptedFetch } from "./helpers/fetch-fake.js";

const SOURCE = "codex-loop";

function fakeDriver(
  pull: (sessionId: string) => Promise<TracesPullResponse>,
  supportsPull = true,
): HarnessDriver {
  return {
    harnessType: "codex",
    capabilities: () => ({
      traces: { list: true, pull: supportsPull, push: true, source_replay: false },
      skills: {
        pull: true,
        push: true,
        rollback: true,
        needs_manual_approval: false,
        scopes: [],
        writable: true,
      },
      hooks: { install: false, events: [] },
      eval: { run: false },
    }),
    listTraces: async () => ({ sessions: [], page: 1, page_size: 50, has_more: false }),
    pullTrace: (req) => pull(req.session_id),
    resolveSkillsDir: async () => os.tmpdir(),
  };
}

describe("capture→delivery daemon loop", () => {
  let root: string;
  let stateDir: string;
  let db: AdapterDatabase;

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), "rsi-loop-"));
    stateDir = path.join(root, "state");
    db = openAdapterDatabase(stateDir);
  });

  afterEach(async () => {
    db.close();
    await rm(root, { recursive: true, force: true });
  });

  function options(
    driver: HarnessDriver,
    over: Partial<CaptureDeliveryLoopOptions> = {},
  ): CaptureDeliveryLoopOptions {
    return {
      queue: db.queue,
      driver,
      sourceId: SOURCE,
      stateDir,
      assignRevision: () => 1,
      intervalMs: 60_000,
      ...over,
    };
  }

  it("pulls a pending session once and consumes its spool events", async () => {
    const calls: string[] = [];
    const loop = startCaptureDeliveryLoop(
      options(
        fakeDriver(async (sessionId) => {
          calls.push(sessionId);
          return { snapshot: {} as TracesPullResponse["snapshot"] };
        }),
      ),
    );
    db.queue.insertSpoolEvent({
      eventId: "evt-1",
      hookId: "hook-1",
      sourceId: SOURCE,
      sessionId: "sess-1",
      observedAt: "2026-12-03T00:00:00.000Z",
      transcriptPath: null,
      payloadJson: "{}",
    });
    db.queue.insertSpoolEvent({
      eventId: "evt-2",
      hookId: "hook-1",
      sourceId: SOURCE,
      sessionId: null,
      observedAt: "2026-12-03T00:00:00.000Z",
      transcriptPath: null,
      payloadJson: "{}",
    });

    await loop.tick();
    await loop.close();

    expect(calls).toEqual(["sess-1"]);
    expect(db.queue.listPendingSpoolEvents(SOURCE, 10)).toEqual([]);
  });

  it("keeps a spool event pending when its capture fails", async () => {
    const errors: unknown[] = [];
    db.queue.insertSpoolEvent({
      eventId: "evt-fail",
      hookId: "hook-1",
      sourceId: SOURCE,
      sessionId: "sess-fail",
      observedAt: "2026-12-03T00:00:00.000Z",
      transcriptPath: null,
      payloadJson: "{}",
    });
    await runCaptureDeliveryTick(
      options(
        fakeDriver(async () => {
          throw new Error("capture failed");
        }),
        { onError: (err) => errors.push(err) },
      ),
    );
    expect(db.queue.listPendingSpoolEvents(SOURCE, 10)).toHaveLength(1);
    expect(errors).toHaveLength(1);
  });

  it("coalesces overlapping ticks into one capture", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const calls: string[] = [];
    const loop = startCaptureDeliveryLoop(
      options(
        fakeDriver(async (sessionId) => {
          calls.push(sessionId);
          await gate;
          return { snapshot: {} as TracesPullResponse["snapshot"] };
        }),
      ),
    );
    db.queue.insertSpoolEvent({
      eventId: "evt-coalesce",
      hookId: "hook-1",
      sourceId: SOURCE,
      sessionId: "sess-coalesce",
      observedAt: "2026-12-03T00:00:00.000Z",
      transcriptPath: null,
      payloadJson: "{}",
    });

    const first = loop.tick();
    const second = loop.tick();
    release();
    await Promise.all([first, second]);
    await loop.close();
    expect(calls).toEqual(["sess-coalesce"]);
  });

  it("leaves spool events pending when the driver cannot pull", async () => {
    db.queue.insertSpoolEvent({
      eventId: "evt-no-pull",
      hookId: "hook-1",
      sourceId: SOURCE,
      sessionId: "sess-no-pull",
      observedAt: "2026-12-03T00:00:00.000Z",
      transcriptPath: null,
      payloadJson: "{}",
    });
    await runCaptureDeliveryTick(
      options(
        fakeDriver(async () => {
          throw new Error("must not pull");
        }, false),
      ),
    );
    expect(db.queue.listPendingSpoolEvents(SOURCE, 10)).toHaveLength(1);
  });

  it("delivers a queued revision to L3 when server credentials are configured", async () => {
    const capture = new CaptureQueue(db.queue, {
      now: () => new Date("2026-12-03T00:00:00.000Z"),
    });
    const records = rolloutEntriesToAmsp(
      [
        {
          timestamp: "2026-12-03T00:00:00.000Z",
          type: "event_msg",
          payload: { type: "user_message", message: "hello" },
        },
      ],
      { sessionId: "sess-deliver" },
    );
    await capture.captureSession({
      sourceId: SOURCE,
      sessionId: "sess-deliver",
      harnessType: "codex",
      startedAt: "2026-12-03T00:00:00.000Z",
      startedAtSource: "transcript",
      updatedAt: "2026-12-03T00:00:00.000Z",
      status: "idle",
      visibility: FULL_VISIBILITY,
      homeRef: "/tmp/codex",
      rolloutPath: "/tmp/codex/sess-deliver.jsonl",
      fileIdentity: "1:sess-deliver",
      byteOffset: 50,
      records,
    });
    const fake = createScriptedFetch([
      { kind: "json", body: { accepted: "stored", stored_revision: 1 } },
    ]);

    await runCaptureDeliveryTick(
      options(
        fakeDriver(async () => ({ snapshot: {} as TracesPullResponse["snapshot"] })),
        {
          serverUrl: "http://127.0.0.1:7373",
          ingestToken: "ingest-token",
          fetch: fake.fetch,
          now: () => new Date("2026-12-03T01:00:00.000Z"),
        },
      ),
    );

    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]?.url).toBe("http://127.0.0.1:7373/v1/traces/push");
    expect(fake.requests[0]?.headers.authorization).toBe("Bearer ingest-token");
    expect(fake.requests[0]?.body).toMatchObject({ source_id: SOURCE });
    expect(
      db.queue.listNextDeliverableRevisions(SOURCE, "2026-12-03T02:00:00.000Z", 10),
    ).toHaveLength(0);
  });
});
