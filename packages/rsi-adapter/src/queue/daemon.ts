import type { ConnectionSummary } from "@prismshadow/rsi-protocol";
import type { HarnessDriver, RevisionAssigner } from "../drivers/types.js";
import { deliverPendingRevisions } from "./deliver.js";
import { DEFAULT_SPOOL_SCAN_LIMIT, ingestSpoolFiles } from "./spool.js";
import type { QueueStore, SpoolEventRow } from "./store.js";

const DEFAULT_INTERVAL_MS = 1_000;

export interface CaptureDeliveryLoopOptions {
  queue: QueueStore;
  driver: HarnessDriver;
  sourceId: string;
  stateDir: string;
  assignRevision: RevisionAssigner;
  serverUrl?: string;
  ingestToken?: string;
  connection?: ConnectionSummary;
  intervalMs?: number;
  now?: () => Date;
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  onError?: (err: unknown) => void;
}

export interface CaptureDeliveryLoop {
  tick: () => Promise<void>;
  close: () => Promise<void>;
}

export function startCaptureDeliveryLoop(opts: CaptureDeliveryLoopOptions): CaptureDeliveryLoop {
  let inFlight: Promise<void> | null = null;
  const tick = (): Promise<void> => {
    if (inFlight !== null) return inFlight;
    inFlight = runCaptureDeliveryTick(opts).finally(() => {
      inFlight = null;
    });
    return inFlight;
  };
  const timer = setInterval(() => {
    void tick();
  }, opts.intervalMs ?? DEFAULT_INTERVAL_MS);
  timer.unref();
  return {
    tick,
    close: async () => {
      clearInterval(timer);
      if (inFlight !== null) await inFlight;
    },
  };
}

/** One spool-ingest → capture → delivery pass; exported so tests can drive it deterministically. */
export async function runCaptureDeliveryTick(opts: CaptureDeliveryLoopOptions): Promise<void> {
  try {
    await captureDeliveryTick(opts);
  } catch (err) {
    // A transient filesystem or database error must not become an unhandled rejection.
    opts.onError?.(err);
  }
}

async function captureDeliveryTick(opts: CaptureDeliveryLoopOptions): Promise<void> {
  try {
    ingestSpoolFiles({ queue: opts.queue, sourceId: opts.sourceId, stateDir: opts.stateDir });
  } catch (err) {
    // A bad spool file or database error must not stop delivery of already-queued revisions.
    opts.onError?.(err);
  }

  if (opts.driver.capabilities().traces.pull) {
    const events = opts.queue.listPendingSpoolEvents(opts.sourceId, DEFAULT_SPOOL_SCAN_LIMIT);
    const nowIso = (opts.now ?? (() => new Date()))().toISOString();
    const bySession = new Map<string, SpoolEventRow[]>();
    for (const event of events) {
      if (event.sessionId === null) {
        opts.queue.markSpoolConsumed(event.eventId, nowIso);
        continue;
      }
      const group = bySession.get(event.sessionId) ?? [];
      group.push(event);
      bySession.set(event.sessionId, group);
    }

    for (const [sessionId, group] of bySession) {
      try {
        await opts.driver.pullTrace({ session_id: sessionId }, opts.assignRevision);
        for (const event of group) opts.queue.markSpoolConsumed(event.eventId, nowIso);
      } catch (err) {
        opts.onError?.(err);
      }
    }
  }

  if (opts.serverUrl === undefined || opts.ingestToken === undefined) return;
  try {
    await deliverPendingRevisions({
      queue: opts.queue,
      sourceId: opts.sourceId,
      serverUrl: opts.serverUrl,
      ingestToken: opts.ingestToken,
      ...(opts.connection !== undefined ? { connection: opts.connection } : {}),
      ...(opts.now !== undefined ? { now: opts.now } : {}),
      ...(opts.fetch !== undefined ? { fetch: opts.fetch } : {}),
    });
  } catch (err) {
    opts.onError?.(err);
  }
}
