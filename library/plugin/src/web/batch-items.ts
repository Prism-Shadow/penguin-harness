/** What a batch download holds: its packages, why each is needed, and how far each has come. */
import type {
  DownloadProgress,
  FailedPluginDownload,
  InstallStage,
} from "@prismshadow/penguin-web/internal";

/** Why a package is offered: a feature that needs it, who asked for it, or a newer version. */
export type PluginInstallReason =
  | { kind: "feature"; label: string }
  | { kind: "requester"; label: string }
  | { kind: "update"; from: string; to: string };

export interface BatchPluginItem {
  specifier: string;
  title: string;
  version?: string | undefined;
  /** Target machine id; defaults to `"local"` for single-machine batches. */
  machineId?: string | undefined;
  /** Display name of the target machine for multi-machine grouping. */
  machineLabel?: string | undefined;
  reasons?: readonly PluginInstallReason[] | undefined;
  /** Where the package's name leads: an address, or the detail opened in place. */
  pluginHref?: string | undefined;
  onOpenPlugin?: (() => void) | undefined;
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

export type BatchStates = Readonly<Record<string, BatchItemState>>;

export const DEFAULT_MACHINE_ID = "local";

export const itemState = (
  status: BatchItemStatus,
  more: Partial<BatchItemState> = {},
): BatchItemState => ({ status, stage: null, progress: null, error: null, ...more });

/** Stable identity key `(machineId, specifier)` for a queued plugin download. */
export function batchItemKey(item: Pick<BatchPluginItem, "machineId" | "specifier">): string {
  return `${item.machineId ?? DEFAULT_MACHINE_ID}::${item.specifier}`;
}

/** Deduplicates items sharing `(machineId, specifier)` by merging their reasons. */
export function mergeBatchItems(items: readonly BatchPluginItem[]): BatchPluginItem[] {
  const byKey = new Map<string, BatchPluginItem>();
  for (const item of items) {
    const key = batchItemKey(item);
    const first = byKey.get(key);
    const reasons = new Map(
      [...(first?.reasons ?? []), ...(item.reasons ?? [])].map((r) => [JSON.stringify(r), r]),
    );
    byKey.set(key, {
      ...item,
      ...first,
      version: first?.version ?? item.version,
      pluginHref: first?.pluginHref ?? item.pluginHref,
      onOpenPlugin: first?.onOpenPlugin ?? item.onOpenPlugin,
      reasons: [...reasons.values()],
    });
  }
  return [...byKey.values()];
}

export interface MachineGroup {
  machineId: string;
  machineLabel: string;
  items: BatchPluginItem[];
}

export function groupByMachine(
  items: readonly BatchPluginItem[],
  fallbackLabel: string,
): MachineGroup[] {
  const groups = new Map<string, MachineGroup>();
  for (const item of items) {
    const machineId = item.machineId ?? DEFAULT_MACHINE_ID;
    const group = groups.get(machineId) ?? {
      machineId,
      machineLabel: item.machineLabel ?? fallbackLabel,
      items: [],
    };
    group.items.push(item);
    groups.set(machineId, group);
  }
  return [...groups.values()];
}

/** Fractional progress (0..1) of the currently running item from its live stage and bytes. */
export function currentItemFraction(
  stage: InstallStage | null,
  progress: DownloadProgress | null,
): number {
  if (progress !== null) {
    if (progress.total !== null && progress.total > 0)
      return 0.15 + 0.75 * Math.min(1, Math.max(0, progress.received / progress.total));
    return progress.received > 0 ? 0.35 : 0.18;
  }
  if (stage === null) return 0.04;
  if (stage.stage === "checking") return 0.1;
  return stage.stage === "loading" ? 0.94 : 0.2;
}

export const settledWell = (status: BatchItemStatus): boolean =>
  status === "done" || status === "queued" || status === "loading";

/** The whole batch's progress, 0..100. */
export function batchOverallPercent(
  items: readonly BatchPluginItem[],
  states: BatchStates,
): number {
  if (items.length === 0) return 100;
  let sum = 0;
  for (const item of items) {
    const state = states[batchItemKey(item)];
    if (state === undefined) continue;
    if (settledWell(state.status)) sum += 1;
    else if (state.status === "running") sum += currentItemFraction(state.stage, state.progress);
  }
  return Math.round((sum / items.length) * 100);
}

/** The failed items, as the failure's next steps take them. */
export function failedDownloads(
  items: readonly BatchPluginItem[],
  states: BatchStates,
): FailedPluginDownload[] {
  return items.flatMap((item) => {
    const state = states[batchItemKey(item)];
    if (state?.status !== "failed") return [];
    return [
      {
        specifier: item.specifier,
        error: state.error ?? "",
        ...(item.machineId !== undefined ? { machineId: item.machineId } : {}),
        ...(state.failureKind !== undefined ? { kind: state.failureKind } : {}),
      },
    ];
  });
}
