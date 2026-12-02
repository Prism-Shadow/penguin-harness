import type { RsiIngestService } from "../service/ingest.js";
import type { RsiRepo } from "../store/repo.js";

const DAY_MS = 86_400_000;
const DEFAULT_TTL_DAYS = 30;
const DEFAULT_INTERVAL_MS = 3_600_000;
const DEFAULT_BATCH_SIZE = 200;

export interface RevisionGcOptions {
  repo: RsiRepo;
  ingest: Pick<RsiIngestService, "deleteUnreferencedBlobs">;
  now: () => Date;
  ttlDays?: number;
  intervalMs?: number;
  batchSize?: number;
}

export interface GcRunResult {
  purgedRevisions: number;
  deletedBlobs: number;
  batches: number;
  cutoffIso: string;
}

export interface RevisionGcHandle {
  runOnce: () => Promise<GcRunResult>;
  stop: () => void;
}

export async function runRevisionGcOnce(opts: RevisionGcOptions): Promise<GcRunResult> {
  const ttlDays = opts.ttlDays ?? DEFAULT_TTL_DAYS;
  const batchSize = Math.max(1, Math.floor(opts.batchSize ?? DEFAULT_BATCH_SIZE));
  const cutoffIso = new Date(opts.now().getTime() - ttlDays * DAY_MS).toISOString();

  let purgedRevisions = 0;
  let deletedBlobs = 0;
  let batches = 0;

  for (;;) {
    const purged = opts.repo.purgeExpiredRevisions(cutoffIso, batchSize);
    if (purged.purgedCount === 0) break;
    batches += 1;
    purgedRevisions += purged.purgedCount;
    if (purged.unreferencedBlobs.length > 0) {
      await opts.ingest.deleteUnreferencedBlobs(purged.unreferencedBlobs);
      deletedBlobs += purged.unreferencedBlobs.length;
    }
    if (purged.purgedCount < batchSize) break;
    // Yield to the event loop between batches so online requests are never starved.
    await new Promise<void>((resolve) => setImmediate(resolve));
  }

  return { purgedRevisions, deletedBlobs, batches, cutoffIso };
}

export function startRevisionGc(opts: RevisionGcOptions): RevisionGcHandle {
  const intervalMs = opts.intervalMs ?? DEFAULT_INTERVAL_MS;
  let stopped = false;
  let inFlight: Promise<GcRunResult> | null = null;

  const runOnce = (): Promise<GcRunResult> => {
    if (stopped) {
      return Promise.resolve({
        purgedRevisions: 0,
        deletedBlobs: 0,
        batches: 0,
        cutoffIso: opts.now().toISOString(),
      });
    }
    if (inFlight !== null) return inFlight;
    inFlight = runRevisionGcOnce(opts).finally(() => {
      inFlight = null;
    });
    return inFlight;
  };

  let timer: ReturnType<typeof setInterval> | undefined;
  if (intervalMs > 0) {
    timer = setInterval(() => {
      void runOnce().catch((err: unknown) => {
        const text = err instanceof Error ? (err.stack ?? err.message) : String(err);
        console.error(`[rsi-server] Background revision GC error: ${text}`);
      });
    }, intervalMs);
    timer.unref();
  }

  const stop = () => {
    stopped = true;
    if (timer !== undefined) {
      clearInterval(timer);
      timer = undefined;
    }
  };

  return { runOnce, stop };
}
