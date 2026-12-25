/**
 * Minimalist, theme-adaptive bottom-right plugin download dock:
 * - Non-blocking (`aria-modal="false"`, no backdrop scrim) so the user keeps working undisturbed.
 * - Single flat `rounded-sm` surface with flush hairline dividers (no box-in-box nesting) and
 *   only one fold level (dock header ↔ 32px merged progress bar — no secondary folding so no
 *   package is ever hidden before consent).
 * - Structured `PluginInstallReason` union (`feature`, `requester`, `requiredBy`, `update`) with
 *   clickable plugin and reason links; deduplicates identical `(machineId, specifier)` entries by
 *   merging their reasons.
 * - Locks an immutable job snapshot once confirmed so parent prop updates never replace a running
 *   queue or misattribute completion; preserves distinct local `done`, `loading`, remote `queued`,
 *   and `failed` outcomes.
 * - Supports `inlinePortal` rendering inside modal focus scopes (e.g. Settings) with focus
 *   restoration on close, and shows source-config recovery only when a source/download failure
 *   occurred.
 * - Cancels (06 「插件库页」, 2026-12-15): while it runs, the footer's 「全部取消」 cancels the
 *   item under way on each machine (the server rolls it back) and every item still queued; each
 *   queued or running row has its own cancel icon. Done items stay installed. A row past its
 *   commit point (the server re-assembling) says 「正在完成…」 and has no cancel; a running row on
 *   a server that never said it can cancel has none either.
 */
import { useEffect, useInsertionEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Button, Checkbox, GlyphIcon, ICON_SIZE, ICONS } from "@prismshadow/penguin-ui";
import {
  ApiError,
  apiErrorText,
  formatBytes,
  isInstallCancelled,
  S,
  toneInk,
  installStepWords,
  type InstallStage,
  type DownloadProgress,
  type FailedPluginDownload,
} from "@prismshadow/penguin-web/internal";

/** Structured reason explaining why a specific plugin package needs to be downloaded. */
export type PluginInstallReason =
  | {
      kind: "feature";
      label: string;
      href?: string | undefined;
      onClick?: (() => void) | undefined;
    }
  | {
      kind: "requester";
      label: string;
      /** True for direct manual user selection (renders `label` directly instead of "Requested by …"). */
      manual?: boolean | undefined;
      href?: string | undefined;
      onClick?: (() => void) | undefined;
    }
  | {
      kind: "requiredBy";
      label: string;
      href?: string | undefined;
      onClick?: (() => void) | undefined;
    }
  | {
      kind: "update";
      from: string;
      to: string;
    };

export interface BatchPluginItem {
  specifier: string;
  title: string;
  version?: string | undefined;
  /** Target machine id; defaults to `"local"` for single-machine batches. */
  machineId?: string | undefined;
  /** Display name of the target machine for multi-machine grouping. */
  machineLabel?: string | undefined;
  /** Structured reasons explaining why this package is needed. */
  reasons?: readonly PluginInstallReason[] | undefined;
  /** Optional plain-text fallback reason when structured reasons are not passed. */
  reason?: string | undefined;
  /** Optional URL to inspect the plugin (e.g. `/plugins?plugin=...`). */
  pluginHref?: string | undefined;
  /** Optional click handler to inspect the plugin in place (e.g. opening its detail modal). */
  onOpenPlugin?: (() => void) | undefined;
  libraryOnly?: boolean | undefined;
}

export type BatchItemStatus =
  "pending" | "running" | "done" | "queued" | "loading" | "failed" | "cancelled";

export interface BatchItemState {
  status: BatchItemStatus;
  stage: InstallStage | null;
  progress: DownloadProgress | null;
  error: string | null;
  failureKind?: "download" | "load" | undefined;
  /** A running item: whether its server can still cancel it; null until (or unless) it says. */
  cancellable?: boolean | null | undefined;
  /** A running item whose cancel is on its way. */
  cancelling?: boolean | undefined;
}

export interface BatchInstallResult {
  loadError?: string | undefined;
  /** True when a remote target acknowledged desired state and will sync asynchronously. */
  queued?: boolean | undefined;
  /** True when the package installed locally and its server module is still loading. */
  loading?: boolean | undefined;
}

export interface BatchCompleteSummary {
  jobId?: string | undefined;
  installed: string[];
  queued?: string[] | undefined;
  loading?: string[] | undefined;
  failed: FailedPluginDownload[];
  /** Items cancelled before they were installed (rolled back, or never started). */
  cancelled?: string[] | undefined;
}

const DEFAULT_MACHINE_ID = "local";

/** Stable identity key `(machineId, specifier)` for a queued plugin download. */
export function batchItemKey(item: Pick<BatchPluginItem, "machineId" | "specifier">): string {
  return `${item.machineId ?? DEFAULT_MACHINE_ID}::${item.specifier}`;
}

function reasonFingerprint(r: PluginInstallReason): string {
  if (r.kind === "update") return `update:${r.from}->${r.to}`;
  return `${r.kind}:${r.label}:${r.href ?? ""}`;
}

/** Deduplicates items sharing `(machineId, specifier)` by merging their structured reasons. */
export function mergeBatchItems(items: readonly BatchPluginItem[]): BatchPluginItem[] {
  const byKey = new Map<string, BatchPluginItem>();
  const order: string[] = [];
  for (const item of items) {
    const key = batchItemKey(item);
    const existing = byKey.get(key);
    if (existing === undefined) {
      byKey.set(key, {
        ...item,
        ...(item.reasons !== undefined ? { reasons: [...item.reasons] } : {}),
      });
      order.push(key);
      continue;
    }
    const mergedReasons: PluginInstallReason[] = [...(existing.reasons ?? [])];
    const seen = new Set(mergedReasons.map(reasonFingerprint));
    for (const r of item.reasons ?? []) {
      const fp = reasonFingerprint(r);
      if (!seen.has(fp)) {
        seen.add(fp);
        mergedReasons.push(r);
      }
    }
    byKey.set(key, {
      ...existing,
      version: existing.version ?? item.version,
      pluginHref: existing.pluginHref ?? item.pluginHref,
      onOpenPlugin: existing.onOpenPlugin ?? item.onOpenPlugin,
      reason: existing.reason ?? item.reason,
      ...(mergedReasons.length > 0 ? { reasons: mergedReasons } : {}),
    });
  }
  return order.map((k) => byKey.get(k)!);
}

/** Fractional progress (0..1) of the currently running item from its live SSE stage and bytes. */
export function currentItemFraction(
  stage: InstallStage | null,
  progress: DownloadProgress | null,
): number {
  if (progress !== null) {
    if (progress.total !== null && progress.total > 0) {
      const ratio = Math.min(1, Math.max(0, progress.received / progress.total));
      return 0.15 + 0.75 * ratio;
    }
    return progress.received > 0 ? 0.35 : 0.18;
  }
  if (stage === null) return 0.04;
  if (stage.stage === "checking") return 0.1;
  if (stage.stage === "loading") return 0.94;
  return 0.2;
}

function isSettledSuccess(status: BatchItemStatus): boolean {
  return status === "done" || status === "queued" || status === "loading";
}

/** Computes unified overall progress (0..100) across all items in the batch. */
export function batchOverallPercent(
  items: readonly BatchPluginItem[],
  states: Readonly<Record<string, BatchItemState>>,
): number {
  if (items.length === 0) return 100;
  let sum = 0;
  for (const item of items) {
    const st = states[batchItemKey(item)] ?? states[item.specifier];
    if (st === undefined || st.status === "pending") continue;
    if (isSettledSuccess(st.status)) {
      sum += 1;
    } else if (st.status === "running") {
      sum += currentItemFraction(st.stage, st.progress);
    }
  }
  return Math.min(100, Math.max(0, Math.round((sum / items.length) * 100)));
}

function formatTransferAmount(progress: DownloadProgress | null): string | null {
  if (progress === null) return null;
  const { received, total } = progress;
  if (total !== null && total > 0) {
    return `${formatBytes(received)}/${formatBytes(total)}`;
  }
  return received > 0 ? formatBytes(received) : null;
}

export interface PluginBatchInstallModalProps {
  open: boolean;
  /** Caller-issued identifier binding review, execution, and completion to one job. */
  jobId?: string | undefined;
  /** When true, renders inline inside the parent DOM (e.g. a modal focus trap) instead of portaling to body. */
  inlinePortal?: boolean | undefined;
  title?: string | undefined;
  /** Optional fallback note when callers do not pass structured per-item reasons. */
  summaryReason?: string | undefined;
  machineLabel?: string | undefined;
  impactNote?: string | undefined;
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
  dontAskLabel?: string | undefined;
  /** Fired when the user confirms Download in the review phase (carrying the checkbox preference). */
  onConfirm?: ((opts: { dontAskAgain: boolean }) => void) | undefined;
  /** Notifies the owner whenever a download queue starts or stops running. */
  onRunningChange?: ((running: boolean) => void) | undefined;
  onOpenSources?: ((failed: readonly FailedPluginDownload[]) => void) | undefined;
  onConfigureWithAi?: ((failed: readonly FailedPluginDownload[]) => void) | undefined;
  onImportFile?: (() => void) | undefined;
  onComplete?: (result: BatchCompleteSummary) => void;
  onClose: (opts?: { dontAskAgain: boolean }) => void;
}

type ModalPhase = "review" | "running" | "done" | "failed";

function initialStates(items: readonly BatchPluginItem[]): Record<string, BatchItemState> {
  const map: Record<string, BatchItemState> = {};
  for (const item of items) {
    map[batchItemKey(item)] = { status: "pending", stage: null, progress: null, error: null };
  }
  return map;
}

interface MachineGroup {
  machineId: string;
  machineLabel: string;
  items: BatchPluginItem[];
}

function groupByMachine(items: readonly BatchPluginItem[], fallbackLabel: string): MachineGroup[] {
  const groups = new Map<string, MachineGroup>();
  const order: string[] = [];
  for (const item of items) {
    const id = item.machineId ?? DEFAULT_MACHINE_ID;
    let group = groups.get(id);
    if (group === undefined) {
      group = {
        machineId: id,
        machineLabel: item.machineLabel ?? fallbackLabel,
        items: [],
      };
      groups.set(id, group);
      order.push(id);
    }
    group.items.push(item);
  }
  return order.map((id) => groups.get(id)!);
}

function ReasonLink({
  label,
  href,
  onClick,
  mono = false,
}: {
  label: string;
  href?: string | undefined;
  onClick?: (() => void) | undefined;
  mono?: boolean | undefined;
}) {
  const cls = `${mono ? "font-mono " : ""}text-accent underline decoration-line underline-offset-2 hover:decoration-accent`;
  if (onClick !== undefined) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onClick();
        }}
        className={`inline cursor-pointer border-0 bg-transparent p-0 text-left ${cls}`}
      >
        {label}
      </button>
    );
  }
  if (href !== undefined) {
    return (
      <a href={href} onClick={(e) => e.stopPropagation()} className={cls}>
        {label}
      </a>
    );
  }
  return <span className={mono ? "font-mono text-fg-muted" : "text-fg-muted"}>{label}</span>;
}

function ItemReasonsLine({
  reasons,
  fallbackReason,
}: {
  reasons?: readonly PluginInstallReason[] | undefined;
  fallbackReason?: string | undefined;
}) {
  const B = S.plugins.installModel.batch;
  if (reasons === undefined || reasons.length === 0) {
    if (!fallbackReason) return null;
    return (
      <div className="mt-0.5 truncate text-xs leading-snug text-fg-muted">{fallbackReason}</div>
    );
  }

  const requiredBy = reasons.filter(
    (r): r is Extract<PluginInstallReason, { kind: "requiredBy" }> => r.kind === "requiredBy",
  );
  const others = reasons.filter((r) => r.kind !== "requiredBy");
  const segments: ReactNode[] = [];

  others.forEach((r, idx) => {
    if (r.kind === "feature") {
      segments.push(
        <span key={`f-${idx}`}>
          {B.reasonForPrefix}
          <ReasonLink label={r.label} href={r.href} onClick={r.onClick} />
        </span>,
      );
    } else if (r.kind === "requester") {
      if (r.manual) {
        segments.push(
          <span key={`req-${idx}`}>
            <ReasonLink label={r.label} href={r.href} onClick={r.onClick} />
          </span>,
        );
      } else {
        segments.push(
          <span key={`req-${idx}`}>
            {B.reasonRequestedByPrefix}
            <ReasonLink label={r.label} href={r.href} onClick={r.onClick} />
            {B.reasonRequestedBySuffix}
          </span>,
        );
      }
    } else if (r.kind === "update") {
      segments.push(
        <span key={`upd-${idx}`} className="font-mono">
          {B.reasonUpdate(r.from, r.to)}
        </span>,
      );
    }
  });

  if (requiredBy.length > 0) {
    segments.push(
      <span key="reqby">
        {B.reasonRequiredByPrefix}
        {requiredBy.map((r, idx) => (
          <span key={`${r.label}-${idx}`}>
            {idx > 0 ? B.reasonListSep : null}
            <ReasonLink label={r.label} href={r.href} onClick={r.onClick} mono />
          </span>
        ))}
        {B.reasonRequiredBySuffix}
      </span>,
    );
  }

  return (
    <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs leading-snug text-fg-muted">
      {segments.map((seg, idx) => (
        <span key={idx} className="truncate">
          {seg}
        </span>
      ))}
    </div>
  );
}

interface LockedJob {
  jobId: string | undefined;
  items: BatchPluginItem[];
}

export function PluginBatchInstallModal({
  open,
  jobId,
  inlinePortal = false,
  title,
  summaryReason,
  machineLabel,
  impactNote,
  items: rawItems,
  runInstall,
  dontAskLabel,
  onConfirm,
  onRunningChange,
  onOpenSources,
  onConfigureWithAi,
  onImportFile,
  onComplete,
  onClose,
}: PluginBatchInstallModalProps) {
  const words = S.plugins.installModel;
  const B = words.batch;

  const incomingItems = useMemo(() => mergeBatchItems(rawItems), [rawItems]);
  /** Locked snapshot once a batch has started so parent prop changes never corrupt an active job. */
  const [lockedJob, setLockedJob] = useState<LockedJob | null>(null);
  const lockedJobRef = useRef<LockedJob | null>(null);
  const items = lockedJob !== null ? lockedJob.items : incomingItems;

  const machineGroups = useMemo(
    () => groupByMachine(items, machineLabel ?? words.thisServer),
    [items, machineLabel, words.thisServer],
  );
  const multiMachine = machineGroups.length > 1;

  const [phase, setPhase] = useState<ModalPhase>("review");
  const [expanded, setExpanded] = useState(true);
  const [states, setStates] = useState<Record<string, BatchItemState>>(() =>
    initialStates(incomingItems),
  );
  const [dontAsk, setDontAsk] = useState(false);
  const [furthestPct, setFurthestPct] = useState(0);
  const runningRef = useRef(false);
  /** The running items' cancels, and the items asked to be cancelled (queued ones never start). */
  const controllersRef = useRef(new Map<string, AbortController>());
  const cancelledRef = useRef(new Set<string>());
  const mountedRef = useRef(true);
  const dockRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  // An insertion effect ends as the dock is taken down. The other effects also end, and run again,
  // as its page is left and comes back; the download goes on through that.
  useInsertionEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // When rendered inside a modal focus trap (`inlinePortal`), move focus into the dock on open
  // and restore focus to the triggering control on close so keyboard users can reach every action.
  useEffect(() => {
    if (!inlinePortal || !open) return;
    previousFocusRef.current =
      typeof document !== "undefined" && document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dockRef.current?.focus();
    return () => {
      const prev = previousFocusRef.current;
      previousFocusRef.current = null;
      if (prev !== null && prev.isConnected) {
        prev.focus();
      }
    };
  }, [inlinePortal, open]);

  // Reset state whenever the dock opens with a new list of items — never while a job is running.
  const incomingKey = `${jobId ?? ""}:${incomingItems
    .map((i) => `${batchItemKey(i)}@${i.version ?? ""}`)
    .join("|")}`;
  const reviewedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!open) reviewedKey.current = null;
    if (!open || runningRef.current || reviewedKey.current === incomingKey) return;
    reviewedKey.current = incomingKey;
    lockedJobRef.current = null;
    setLockedJob(null);
    setPhase("review");
    setExpanded(true);
    setStates(initialStates(incomingItems));
    setFurthestPct(0);
    setDontAsk(false);
  }, [open, incomingKey]);

  const rawPercent = batchOverallPercent(items, states);
  const displayPercent =
    phase === "done" ? 100 : phase === "running" ? Math.max(furthestPct, rawPercent) : rawPercent;

  useEffect(() => {
    if (phase === "running" && rawPercent > furthestPct) {
      setFurthestPct(rawPercent);
    }
  }, [phase, rawPercent, furthestPct]);

  const doneCount = items.filter((i) => states[batchItemKey(i)]?.status === "done").length;
  const queuedCount = items.filter((i) => states[batchItemKey(i)]?.status === "queued").length;
  const loadingCount = items.filter((i) => states[batchItemKey(i)]?.status === "loading").length;
  const cancelledCount = items.filter(
    (i) => states[batchItemKey(i)]?.status === "cancelled",
  ).length;
  const settledCount = doneCount + queuedCount + loadingCount + cancelledCount;

  const failedItems: FailedPluginDownload[] = items
    .filter((i) => states[batchItemKey(i)]?.status === "failed")
    .map((i) => {
      const st = states[batchItemKey(i)];
      return {
        specifier: i.specifier,
        error: st?.error ?? B.statusFailed,
        ...(i.machineId !== undefined ? { machineId: i.machineId } : {}),
        ...(st?.failureKind !== undefined ? { kind: st.failureKind } : {}),
      };
    });
  const hasDownloadFailure = failedItems.some((f) => f.kind !== "load");

  const currentOrdinal = Math.min(items.length, settledCount + 1);

  const runQueue = async (targets: readonly BatchPluginItem[], isRetry: boolean) => {
    if (runningRef.current || targets.length === 0) return;
    const job: LockedJob =
      isRetry && lockedJobRef.current !== null
        ? lockedJobRef.current
        : { jobId, items: incomingItems };
    lockedJobRef.current = job;
    setLockedJob(job);

    runningRef.current = true;
    cancelledRef.current = new Set();
    onRunningChange?.(true);
    setPhase("running");
    setFurthestPct(0);

    const targetKeys = new Set(targets.map(batchItemKey));
    const snapshotStates = states;
    setStates((prev) => {
      const next = { ...prev };
      for (const item of targets) {
        next[batchItemKey(item)] = { status: "pending", stage: null, progress: null, error: null };
      }
      return next;
    });

    const installed: string[] = job.items
      .filter(
        (i) =>
          !targetKeys.has(batchItemKey(i)) && snapshotStates[batchItemKey(i)]?.status === "done",
      )
      .map((i) => i.specifier);
    const queued: string[] = job.items
      .filter(
        (i) =>
          !targetKeys.has(batchItemKey(i)) && snapshotStates[batchItemKey(i)]?.status === "queued",
      )
      .map((i) => i.specifier);
    const loading: string[] = job.items
      .filter(
        (i) =>
          !targetKeys.has(batchItemKey(i)) && snapshotStates[batchItemKey(i)]?.status === "loading",
      )
      .map((i) => i.specifier);
    const failed: FailedPluginDownload[] = [];
    const cancelledItems: string[] = [];

    // Run distinct machines concurrently, and packages within each machine sequentially.
    const targetGroups = groupByMachine(targets, machineLabel ?? words.thisServer);
    await Promise.all(
      targetGroups.map(async (group) => {
        for (const item of group.items) {
          if (!mountedRef.current) break;
          const key = batchItemKey(item);
          if (cancelledRef.current.has(key)) {
            cancelledItems.push(item.specifier);
            setStates((prev) => ({
              ...prev,
              [key]: { status: "cancelled", stage: null, progress: null, error: null },
            }));
            continue;
          }
          setStates((prev) => ({
            ...prev,
            [key]: {
              status: "running",
              stage: { stage: "checking" },
              progress: null,
              error: null,
              cancellable: null,
            },
          }));
          const controller = new AbortController();
          controllersRef.current.set(key, controller);

          try {
            const res = await runInstall(item, {
              signal: controller.signal,
              onRun: ({ cancellable }) => {
                if (!mountedRef.current) return;
                setStates((prev) => {
                  const cur = prev[key];
                  if (!cur || cur.status !== "running") return prev;
                  return { ...prev, [key]: { ...cur, cancellable } };
                });
              },
              onProgress: (received, total) => {
                if (!mountedRef.current) return;
                setStates((prev) => {
                  const cur = prev[key];
                  if (!cur || cur.status !== "running") return prev;
                  return { ...prev, [key]: { ...cur, progress: { received, total } } };
                });
              },
              onStage: (stage) => {
                if (!mountedRef.current) return;
                setStates((prev) => {
                  const cur = prev[key];
                  if (!cur || cur.status !== "running") return prev;
                  return {
                    ...prev,
                    [key]: {
                      ...cur,
                      stage,
                      // Clear row-level bytes once transfer leaves the downloading stage; the
                      // aggregate `furthestPct` retains the overall high-water mark.
                      progress: stage.stage === "installing" ? cur.progress : null,
                    },
                  };
                });
              },
            });
            if (res.loadError) {
              failed.push({
                specifier: item.specifier,
                error: res.loadError,
                ...(item.machineId !== undefined ? { machineId: item.machineId } : {}),
                kind: "load",
              });
              if (mountedRef.current) {
                setStates((prev) => ({
                  ...prev,
                  [key]: {
                    status: "failed",
                    stage: null,
                    progress: null,
                    error: res.loadError ?? B.statusFailed,
                    failureKind: "load",
                  },
                }));
              }
            } else if (res.queued) {
              queued.push(item.specifier);
              if (mountedRef.current) {
                setStates((prev) => ({
                  ...prev,
                  [key]: { status: "queued", stage: null, progress: null, error: null },
                }));
              }
            } else if (res.loading) {
              loading.push(item.specifier);
              if (mountedRef.current) {
                setStates((prev) => ({
                  ...prev,
                  [key]: { status: "loading", stage: null, progress: null, error: null },
                }));
              }
            } else {
              installed.push(item.specifier);
              if (mountedRef.current) {
                setStates((prev) => ({
                  ...prev,
                  [key]: { status: "done", stage: null, progress: null, error: null },
                }));
              }
            }
          } catch (err) {
            if (isInstallCancelled(err)) {
              // Rolled back by its server: nothing of it stays, and nothing failed.
              cancelledItems.push(item.specifier);
              if (mountedRef.current) {
                setStates((prev) => ({
                  ...prev,
                  [key]: { status: "cancelled", stage: null, progress: null, error: null },
                }));
              }
              continue;
            }
            const message =
              err instanceof ApiError
                ? apiErrorText(err)
                : err instanceof Error && err.message.trim() !== ""
                  ? err.message
                  : apiErrorText(err);
            failed.push({
              specifier: item.specifier,
              error: message,
              ...(item.machineId !== undefined ? { machineId: item.machineId } : {}),
              kind: "download",
            });
            if (mountedRef.current) {
              setStates((prev) => ({
                ...prev,
                [key]: {
                  status: "failed",
                  stage: null,
                  progress: null,
                  error: message,
                  failureKind: "download",
                },
              }));
            }
          } finally {
            controllersRef.current.delete(key);
          }
        }
      }),
    );

    runningRef.current = false;
    onRunningChange?.(false);
    const summary: BatchCompleteSummary = {
      ...(job.jobId !== undefined ? { jobId: job.jobId } : {}),
      installed,
      ...(queued.length > 0 ? { queued } : {}),
      ...(loading.length > 0 ? { loading } : {}),
      failed,
      ...(cancelledItems.length > 0 ? { cancelled: cancelledItems } : {}),
    };
    if (mountedRef.current) {
      setPhase(failed.length > 0 ? "failed" : "done");
      onComplete?.(summary);
    } else if (
      installed.length > 0 ||
      queued.length > 0 ||
      loading.length > 0 ||
      failed.length > 0 ||
      cancelledItems.length > 0
    ) {
      // Unmounted mid-flight: remaining pending items were cancelled above, while any already
      // committed results are still reported to the owner so it can refresh cleanly.
      onComplete?.(summary);
    }
  };

  /**
   * Cancels one item: a queued one never starts; a running one's server is asked to cancel it
   * (it rolls the install back, and the row then says so). An item past its commit point is not
   * offered.
   */
  const cancelItem = (key: string) => {
    if (!runningRef.current) return;
    cancelledRef.current.add(key);
    const controller = controllersRef.current.get(key);
    if (controller !== undefined) {
      controller.abort();
      setStates((prev) => {
        const cur = prev[key];
        return cur && cur.status === "running"
          ? { ...prev, [key]: { ...cur, cancelling: true } }
          : prev;
      });
    } else {
      setStates((prev) => {
        const cur = prev[key];
        return cur && cur.status === "pending"
          ? { ...prev, [key]: { status: "cancelled", stage: null, progress: null, error: null } }
          : prev;
      });
    }
  };
  /** Cancels every item not settled yet: the queued ones, and the running ones that can still stop. */
  const cancelAll = () => {
    for (const item of items) {
      const key = batchItemKey(item);
      const st = states[key];
      if (st?.status === "pending") cancelItem(key);
      else if (st?.status === "running" && st.cancellable === true) cancelItem(key);
    }
  };

  if (!open || items.length === 0) return null;

  const allLocallyDone =
    phase === "done" && queuedCount === 0 && loadingCount === 0 && cancelledCount === 0;
  /** A settled batch's words with its cancelled items counted beside them. */
  const withCancelled = (text: string) =>
    cancelledCount > 0 ? B.withCancelled(text, cancelledCount) : text;
  /** Settled with nothing left to wait for, some of it cancelled: stopped, not under way. */
  const settledCancelled =
    phase === "done" && cancelledCount > 0 && queuedCount === 0 && loadingCount === 0;
  const statusIcon = allLocallyDone
    ? ICONS.checkCircle
    : phase === "failed"
      ? ICONS.triangleAlert
      : settledCancelled
        ? ICONS.stopCircle
        : ICONS.download;
  const statusInk = allLocallyDone
    ? toneInk.success
    : phase === "failed"
      ? toneInk.attention
      : settledCancelled
        ? "text-fg-muted"
        : "text-accent";
  const fillBg = allLocallyDone
    ? "bg-success"
    : phase === "failed"
      ? "bg-attention"
      : settledCancelled
        ? "bg-fg-muted"
        : "bg-accent";

  const statusHeadline =
    phase === "review"
      ? (title ?? B.headerReview(items.length))
      : phase === "running"
        ? B.headerRunning(currentOrdinal, items.length)
        : phase === "done"
          ? withCancelled(B.headerCompleted(doneCount, queuedCount, loadingCount, items.length))
          : withCancelled(B.headerFailed(failedItems.length));

  const foldedText =
    phase === "review"
      ? B.foldedReview(items.length)
      : phase === "running"
        ? B.foldedRunning(currentOrdinal, items.length)
        : phase === "done"
          ? withCancelled(B.foldedCompleted(doneCount, queuedCount, loadingCount, items.length))
          : withCancelled(B.foldedFailed(failedItems.length));

  const headerMeta =
    phase === "review"
      ? multiMachine
        ? B.machinesCount(machineGroups.length)
        : (machineGroups[0]?.machineLabel ?? machineLabel ?? words.thisServer)
      : `${displayPercent}%`;

  const failedMachines = multiMachine
    ? machineGroups
        .filter((g) => g.items.some((i) => states[batchItemKey(i)]?.status === "failed"))
        .map((g) => g.machineLabel)
    : [];

  const dock = (
    <div className="pointer-events-none fixed inset-x-3 bottom-3 z-toast flex justify-end sm:inset-x-auto sm:right-4 sm:bottom-4">
      <section
        ref={dockRef}
        tabIndex={inlinePortal ? -1 : undefined}
        role="region"
        aria-modal="false"
        aria-label={statusHeadline}
        data-testid="batch-plugin-install-modal"
        data-phase={phase}
        data-expanded={expanded ? "true" : "false"}
        className={`pointer-events-auto overflow-hidden rounded-sm border border-line bg-overlay text-fg shadow-lg outline-none ${
          expanded ? "w-full sm:w-[360px]" : "w-full sm:w-[272px]"
        }`}
      >
        {!expanded ? (
          /* Folded: merged into ONE single 32px integrated progress bar (`rounded-sm`). */
          <div
            role={phase !== "review" ? "progressbar" : "status"}
            aria-label={B.progressLabel(items.length)}
            aria-valuemin={phase !== "review" ? 0 : undefined}
            aria-valuemax={phase !== "review" ? 100 : undefined}
            aria-valuenow={phase !== "review" ? displayPercent : undefined}
            data-testid="batch-install-progress"
            className="relative h-8 overflow-hidden"
          >
            {phase !== "review" && (
              <>
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute inset-y-0 left-0 opacity-15 ${fillBg}`}
                  style={{ width: `${displayPercent}%` }}
                />
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute bottom-0 left-0 h-[2px] ${fillBg}`}
                  style={{ width: `${displayPercent}%` }}
                />
              </>
            )}
            <button
              type="button"
              onClick={() => setExpanded(true)}
              aria-expanded={false}
              aria-label={B.expand}
              data-testid="batch-install-toggle-fold"
              className="relative flex h-full w-full cursor-pointer items-center gap-1.5 px-2.5 text-left hover:bg-surface-hover/40"
            >
              <span className={`flex shrink-0 items-center ${statusInk}`}>
                <GlyphIcon d={statusIcon} size={ICON_SIZE.inlineGlyph} />
              </span>
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-fg">
                {foldedText}
              </span>
              {phase !== "review" && (
                <span className="shrink-0 font-mono text-xs tabular-nums text-fg-muted">
                  {displayPercent}%
                </span>
              )}
              <span className="flex shrink-0 items-center text-fg-muted">
                <GlyphIcon d={ICONS.chevronUp} size={ICON_SIZE.inlineGlyph} />
              </span>
            </button>
          </div>
        ) : (
          /* Expanded: single flat surface, flush hairline dividers, zero nested boxes & zero secondary folding. */
          <>
            {/* Header (only fold toggle) */}
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-expanded={true}
              aria-label={B.fold}
              data-testid="batch-install-toggle-fold"
              className="flex w-full cursor-pointer items-center gap-1.5 px-2.5 py-2 text-left hover:bg-surface-hover/50"
            >
              <span className={`flex shrink-0 items-center ${statusInk}`}>
                <GlyphIcon d={statusIcon} size={ICON_SIZE.inlineGlyph} />
              </span>
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-fg">
                {statusHeadline}
              </span>
              <span className="shrink-0 font-mono text-xs tabular-nums text-fg-muted">
                {headerMeta}
              </span>
              <span className="flex shrink-0 items-center text-fg-muted">
                <GlyphIcon d={ICONS.chevronDown} size={ICON_SIZE.inlineGlyph} />
              </span>
            </button>

            {/* Flush progress / divider hairline */}
            {phase !== "review" ? (
              <div
                role="progressbar"
                aria-label={B.progressLabel(items.length)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={displayPercent}
                data-testid="batch-install-progress"
                className="h-[2px] w-full bg-line"
              >
                <div className={`h-full ${fillBg}`} style={{ width: `${displayPercent}%` }} />
              </div>
            ) : (
              <div className="h-px w-full bg-line" />
            )}

            {/* Flush scrollable package list (every package directly visible, no secondary folding) */}
            <div className="max-h-[220px] overflow-y-auto" data-testid="batch-install-body">
              {summaryReason && items.every((i) => !i.reasons?.length && !i.reason) && (
                <div
                  className="border-b border-line/60 px-2.5 py-1.5 text-xs text-fg-muted"
                  data-testid="batch-install-reason"
                >
                  {summaryReason}
                </div>
              )}

              <div data-testid="batch-install-list">
                {machineGroups.map((group, groupIdx) => {
                  const groupDone = group.items.filter(
                    (i) => states[batchItemKey(i)]?.status === "done",
                  ).length;
                  const groupSettled = group.items.filter((i) => {
                    const st = states[batchItemKey(i)]?.status;
                    return st !== undefined && isSettledSuccess(st);
                  }).length;
                  const groupFailed = group.items.filter(
                    (i) => states[batchItemKey(i)]?.status === "failed",
                  ).length;
                  const groupBadge =
                    phase === "review"
                      ? B.machineCountBadge(group.items.length)
                      : groupFailed > 0
                        ? B.machineFailedBadge(groupFailed)
                        : `${groupSettled}/${group.items.length}`;

                  return (
                    <div key={group.machineId} data-testid={`batch-machine-${group.machineId}`}>
                      {multiMachine && (
                        <div
                          className={`sticky top-0 flex items-center justify-between bg-surface-subtle/90 px-2.5 py-1 font-mono text-xs ${
                            groupIdx > 0 ? "border-t border-line" : ""
                          } border-b border-line/60`}
                        >
                          <span className="truncate font-semibold text-fg">
                            {group.machineLabel}
                          </span>
                          <span
                            className={`shrink-0 tabular-nums ${
                              groupFailed > 0
                                ? toneInk.attention
                                : groupDone === group.items.length && phase !== "review"
                                  ? toneInk.success
                                  : "text-fg-muted"
                            }`}
                          >
                            {groupBadge}
                          </span>
                        </div>
                      )}

                      <ul className="divide-y divide-line/60">
                        {group.items.map((item) => {
                          const key = batchItemKey(item);
                          const st = states[key] ?? {
                            status: "pending" as const,
                            stage: null,
                            progress: null,
                            error: null,
                          };
                          const itemTransfer =
                            st.status === "running" ? formatTransferAmount(st.progress) : null;

                          const rightLabel =
                            st.status === "pending"
                              ? phase === "review"
                                ? item.version !== undefined
                                  ? `v${item.version}`
                                  : ""
                                : B.statusPending
                              : st.status === "running"
                                ? st.cancelling === true
                                  ? words.cancelling
                                  : st.cancellable === false
                                    ? B.statusFinishing
                                    : (itemTransfer ??
                                      installStepWords(st.progress, st.stage, true))
                                : st.status === "done"
                                  ? null
                                  : st.status === "queued"
                                    ? B.statusQueued
                                    : st.status === "loading"
                                      ? B.statusLoading
                                      : st.status === "cancelled"
                                        ? B.statusCancelled
                                        : B.statusFailed;
                          // Queued, or running on a server that can still stop it.
                          const canCancel =
                            phase === "running" &&
                            (st.status === "pending" ||
                              (st.status === "running" &&
                                st.cancellable === true &&
                                st.cancelling !== true));

                          const rightTone =
                            st.status === "done"
                              ? toneInk.success
                              : st.status === "failed"
                                ? toneInk.attention
                                : st.status === "running" ||
                                    st.status === "queued" ||
                                    st.status === "loading"
                                  ? "text-fg"
                                  : "text-fg-muted";

                          return (
                            <li
                              key={key}
                              className="px-2.5 py-1.5"
                              data-testid={`batch-item-${item.specifier}`}
                              data-machine-id={item.machineId ?? DEFAULT_MACHINE_ID}
                              data-status={st.status}
                            >
                              <div className="flex items-baseline justify-between gap-2">
                                {item.onOpenPlugin !== undefined ? (
                                  <button
                                    type="button"
                                    onClick={item.onOpenPlugin}
                                    data-tooltip={item.title}
                                    className="min-w-0 cursor-pointer truncate border-0 bg-transparent p-0 text-left font-mono text-xs font-medium text-fg underline decoration-line underline-offset-2 hover:decoration-fg"
                                  >
                                    {item.specifier}
                                  </button>
                                ) : item.pluginHref !== undefined ? (
                                  <a
                                    href={item.pluginHref}
                                    data-tooltip={item.title}
                                    className="min-w-0 truncate font-mono text-xs font-medium text-fg underline decoration-line underline-offset-2 hover:decoration-fg"
                                  >
                                    {item.specifier}
                                  </a>
                                ) : (
                                  <span
                                    data-tooltip={item.title}
                                    className="min-w-0 truncate font-mono text-xs font-medium text-fg"
                                  >
                                    {item.specifier}
                                  </span>
                                )}
                                {st.status === "done" ? (
                                  <span
                                    className={`flex shrink-0 items-center ${rightTone}`}
                                    aria-label={B.statusDone}
                                  >
                                    <GlyphIcon d={ICONS.checkCircle} size={ICON_SIZE.inlineGlyph} />
                                  </span>
                                ) : rightLabel !== null && rightLabel !== "" ? (
                                  <span className="flex shrink-0 items-center gap-1">
                                    <span className={`font-mono text-xs tabular-nums ${rightTone}`}>
                                      {rightLabel}
                                    </span>
                                    {canCancel && (
                                      <button
                                        type="button"
                                        onClick={() => cancelItem(key)}
                                        aria-label={B.cancelItem}
                                        data-tooltip={B.cancelItem}
                                        data-testid={`batch-item-cancel-${item.specifier}`}
                                        className="flex size-4 cursor-pointer items-center justify-center rounded-xs border-0 bg-transparent p-0 text-fg-muted hover:bg-surface-hover hover:text-fg"
                                      >
                                        <GlyphIcon d={ICONS.cross} size={ICON_SIZE.inlineGlyph} />
                                      </button>
                                    )}
                                  </span>
                                ) : null}
                              </div>

                              <ItemReasonsLine
                                reasons={item.reasons}
                                fallbackReason={item.reason}
                              />

                              {st.status === "failed" && st.error && (
                                <p className={`mt-1 break-words text-xs ${toneInk.attention}`}>
                                  {st.error}
                                </p>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Flush failure recovery strip — shown only for download/source failures, not pure load errors */}
            {phase === "failed" &&
              hasDownloadFailure &&
              (onOpenSources || onConfigureWithAi || onImportFile) && (
                <div
                  className="border-t border-line bg-surface-subtle/40 px-2.5 py-2"
                  data-testid="batch-install-failure-recovery"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-medium text-fg">{B.failedRecommendTitle}</span>
                    {failedMachines.length > 0 && (
                      <span className="truncate font-mono text-xs text-fg-muted">
                        {failedMachines.join(", ")}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {onOpenSources && (
                      <Button
                        size="sm"
                        variant="secondary"
                        className="rounded-xs"
                        data-testid="batch-failure-manual-config"
                        onClick={() => onOpenSources(failedItems)}
                      >
                        {words.sourcesSettings}
                      </Button>
                    )}
                    {onConfigureWithAi && (
                      <Button
                        size="sm"
                        variant="primary"
                        className="rounded-xs"
                        data-testid="batch-failure-agent-config"
                        onClick={() => onConfigureWithAi(failedItems)}
                      >
                        {words.configureWithAi}
                      </Button>
                    )}
                    {onImportFile && (
                      <Button
                        size="sm"
                        variant="ghost"
                        className="rounded-xs"
                        data-testid="batch-failure-import-file"
                        onClick={onImportFile}
                      >
                        {words.importFromFile}
                      </Button>
                    )}
                  </div>
                </div>
              )}

            {/* Flush footer */}
            {phase === "review" && (
              <div className="border-t border-line">
                {impactNote && dontAskLabel && (
                  <p
                    className="border-b border-line/60 px-2.5 py-1.5 text-xs text-fg-muted"
                    data-testid="batch-install-impact-note"
                  >
                    {impactNote}
                  </p>
                )}
                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <div className="min-w-0 flex-1">
                    {dontAskLabel ? (
                      <label className="flex cursor-pointer items-center gap-1.5 text-xs text-fg-muted select-none">
                        <Checkbox checked={dontAsk} onChange={setDontAsk} />
                        <span className="truncate">{dontAskLabel}</span>
                      </label>
                    ) : impactNote ? (
                      <span
                        className="block truncate text-xs text-fg-muted"
                        data-tooltip={impactNote}
                        data-testid="batch-install-impact-note"
                      >
                        {impactNote}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      className="rounded-xs"
                      onClick={() => onClose({ dontAskAgain: dontAsk })}
                    >
                      {S.common.cancel}
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      className="rounded-xs"
                      data-testid="batch-install-confirm"
                      onClick={() => {
                        onConfirm?.({ dontAskAgain: dontAsk });
                        void runQueue(incomingItems, false);
                      }}
                    >
                      {B.startDownload(items.length)}
                    </Button>
                  </div>
                </div>
              </div>
            )}

            {phase === "running" && (
              <div className="flex items-center justify-end border-t border-line px-2.5 py-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-xs"
                  data-testid="batch-install-cancel-all"
                  onClick={cancelAll}
                >
                  {B.cancelAll}
                </Button>
              </div>
            )}

            {phase === "failed" && (
              <div className="flex items-center justify-end gap-1.5 border-t border-line px-2.5 py-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  className="rounded-xs"
                  onClick={() => onClose({ dontAskAgain: false })}
                >
                  {S.common.close}
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="rounded-xs"
                  data-testid="batch-install-retry"
                  onClick={() =>
                    void runQueue(
                      items.filter((i) => states[batchItemKey(i)]?.status === "failed"),
                      true,
                    )
                  }
                >
                  {B.retryFailed(failedItems.length)}
                </Button>
              </div>
            )}

            {phase === "done" && (
              <div className="flex items-center justify-end border-t border-line px-2.5 py-1.5">
                <Button
                  size="sm"
                  variant="primary"
                  className="rounded-xs"
                  onClick={() => onClose({ dontAskAgain: false })}
                >
                  {words.finish}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );

  return !inlinePortal && typeof document !== "undefined"
    ? createPortal(dock, document.body)
    : dock;
}
