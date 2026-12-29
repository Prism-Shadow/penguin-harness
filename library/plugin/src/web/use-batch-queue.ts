/**
 * The run of a batch download: machines beside each other, one package after the other on each.
 *
 * - Once confirmed, the job is locked: a change of the caller's items never replaces a running
 *   queue nor is reported as its end.
 * - A cancelled item that waits never starts; for one that runs its server is asked, which rolls
 *   the install back. What is installed stays.
 */
import { useEffect, useInsertionEffect, useMemo, useRef, useState } from "react";
import {
  apiErrorText,
  isInstallCancelled,
  type FailedPluginDownload,
  type InstallStage,
} from "@prismshadow/penguin-web/internal";
import {
  batchItemKey,
  batchOverallPercent,
  failedDownloads,
  groupByMachine,
  itemState,
  mergeBatchItems,
  type BatchItemState,
  type BatchItemStatus,
  type BatchPluginItem,
  type BatchStates,
} from "./batch-items";

export interface BatchInstallResult {
  loadError?: string | undefined;
  /** True when a remote target acknowledged desired state and will sync asynchronously. */
  queued?: boolean | undefined;
  /** True when the package installed locally and its server module is still loading. */
  loading?: boolean | undefined;
}

export interface BatchCompleteSummary {
  jobId: string | undefined;
  failed: FailedPluginDownload[];
}

export interface BatchQueueOptions {
  open: boolean;
  /** Caller-issued identifier binding review, execution, and completion to one job. */
  jobId?: string | undefined;
  items: readonly BatchPluginItem[];
  runInstall: (
    item: BatchPluginItem,
    callbacks: {
      onProgress: (received: number, total: number | null) => void;
      onStage: (stage: InstallStage) => void;
      /** The server says whether it can (still) cancel this item's install. */
      onRun?: (run: { cancellable: boolean }) => void;
      /** Aborts when the item is cancelled: the runner asks its server to cancel the install. */
      signal?: AbortSignal;
    },
  ) => Promise<BatchInstallResult>;
  /** Notifies the owner whenever a download queue starts or stops running. */
  onRunningChange?: ((running: boolean) => void) | undefined;
  onComplete?: ((result: BatchCompleteSummary) => void) | undefined;
}

export type BatchPhase = "review" | "running" | "done" | "failed";

const allPending = (items: readonly BatchPluginItem[]): BatchStates =>
  Object.fromEntries(items.map((item) => [batchItemKey(item), itemState("pending")]));

export function useBatchQueue({
  open,
  jobId,
  items: rawItems,
  runInstall,
  onRunningChange,
  onComplete,
  onReview,
}: BatchQueueOptions & {
  /** A new offer stands for review. */
  onReview: () => void;
}) {
  const incoming = useMemo(() => mergeBatchItems(rawItems), [rawItems]);
  const [locked, setLocked] = useState<{
    jobId: string | undefined;
    items: BatchPluginItem[];
  } | null>(null);
  const items = locked?.items ?? incoming;
  const [phase, setPhase] = useState<BatchPhase>("review");
  const [states, setStates] = useState(() => allPending(incoming));
  const running = useRef(false);
  const controllers = useRef(new Map<string, AbortController>());
  const cancelled = useRef(new Set<string>());

  // An insertion effect ends as the panel is taken down. The other effects also end, and run again,
  // as its page is left and comes back; the download goes on through that.
  const mounted = useRef(true);
  useInsertionEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // A new list of items is a new review, never while a job is running.
  const incomingKey = JSON.stringify([
    jobId,
    ...incoming.map((item) => [batchItemKey(item), item.version]),
  ]);
  const reviewed = useRef<string | null>(null);
  useEffect(() => {
    if (!open) reviewed.current = null;
    if (!open || running.current || reviewed.current === incomingKey) return;
    reviewed.current = incomingKey;
    setLocked(null);
    setPhase("review");
    setStates(allPending(incoming));
    onReview();
  }, [open, incomingKey]);

  // A retry and a transfer that ends never take the bar back.
  const furthest = useRef(0);
  const percent = batchOverallPercent(items, states);
  if (phase === "running") furthest.current = Math.max(furthest.current, percent);

  const change = (
    key: string,
    when: BatchItemStatus,
    next: (now: BatchItemState) => BatchItemState,
  ) =>
    setStates((prev) => {
      const now = prev[key];
      return now?.status === when ? { ...prev, [key]: next(now) } : prev;
    });

  const installOne = async (item: BatchPluginItem): Promise<BatchItemState> => {
    const key = batchItemKey(item);
    if (cancelled.current.has(key)) return itemState("cancelled");
    const update = (next: (now: BatchItemState) => Partial<BatchItemState>) =>
      change(key, "running", (now) => ({ ...now, ...next(now) }));
    change(key, "pending", () =>
      itemState("running", { stage: { stage: "checking" }, cancellable: null }),
    );
    const controller = new AbortController();
    controllers.current.set(key, controller);
    try {
      const done = await runInstall(item, {
        signal: controller.signal,
        onRun: ({ cancellable }) => update(() => ({ cancellable })),
        onProgress: (received, total) => update(() => ({ progress: { received, total } })),
        onStage: (stage) =>
          update((now) => ({
            stage,
            progress: stage.stage === "installing" ? now.progress : null,
          })),
      });
      if (done.loadError)
        return itemState("failed", { error: done.loadError, failureKind: "load" });
      return itemState(done.queued ? "queued" : done.loading ? "loading" : "done");
    } catch (e) {
      // A cancelled one is rolled back by its server: nothing of it stays, and nothing failed.
      return isInstallCancelled(e)
        ? itemState("cancelled")
        : itemState("failed", { error: apiErrorText(e), failureKind: "download" });
    } finally {
      controllers.current.delete(key);
    }
  };

  const run = async (targets: readonly BatchPluginItem[], job: NonNullable<typeof locked>) => {
    if (running.current || targets.length === 0) return;
    running.current = true;
    cancelled.current = new Set();
    furthest.current = 0;
    setLocked(job);
    setPhase("running");
    onRunningChange?.(true);
    let settled: BatchStates = { ...states, ...allPending(targets) };
    setStates(settled);
    await Promise.all(
      groupByMachine(targets, "").map(async (group) => {
        for (const item of group.items) {
          if (!mounted.current) break;
          const end = await installOne(item);
          settled = { ...settled, [batchItemKey(item)]: end };
          setStates((prev) => ({ ...prev, [batchItemKey(item)]: end }));
        }
      }),
    );
    running.current = false;
    onRunningChange?.(false);
    const failed = failedDownloads(job.items, settled);
    setPhase(failed.length > 0 ? "failed" : "done");
    onComplete?.({ jobId: job.jobId, failed });
  };

  const cancelItem = (key: string) => {
    if (!running.current) return;
    cancelled.current.add(key);
    controllers.current.get(key)?.abort();
    change(key, "running", (now) => ({ ...now, cancelling: true }));
    change(key, "pending", () => itemState("cancelled"));
  };

  return {
    items,
    phase,
    states,
    percent: phase === "done" ? 100 : phase === "running" ? furthest.current : percent,
    start: () => void run(incoming, { jobId, items: incoming }),
    retryFailed: () =>
      void run(
        items.filter((item) => states[batchItemKey(item)]?.status === "failed"),
        locked ?? { jobId, items },
      ),
    cancelItem,
    /** Cancels every item not settled yet: those that wait, and those whose server can still stop. */
    cancelAll: () => {
      for (const item of items) {
        const key = batchItemKey(item);
        const state = states[key];
        if (state?.status === "pending" || state?.cancellable === true) cancelItem(key);
      }
    },
  };
}
