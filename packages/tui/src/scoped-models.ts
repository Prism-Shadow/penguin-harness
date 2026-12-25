/**
 * Chat-eligible ready model filtering and TUI-session-local, per-Project `/scoped-models`
 * state and multi-toggle picker options for `Ctrl+P` / `Shift+Ctrl+P` model cycling.
 *
 * Scope state lives purely in memory for the lifetime of this TUI process (keyed by Project ID)
 * and never mutates server or Project configuration on disk.
 */
import { sameClientType, sameEndpoint } from "@prismshadow/penguin-core";
import type { ModelInfo, ModelsResponse } from "@prismshadow/penguin-server/api";
import { catalogEntryFor, catalogGroupConnection } from "@prismshadow/penguin-server/model-catalog";
import { modelReadiness } from "@prismshadow/penguin-cli-runtime/model-readiness";
import type { ModelTarget } from "@prismshadow/penguin-cli-runtime/switch-model-command";
import type { TuiCopy } from "./copy.js";
import type { PickerItem, PickerOptions } from "./screen/types.js";

export const SCOPED_MODELS_RESET_ID = "__scoped_models_reset__";
export const SCOPED_MODELS_DONE_ID = "__scoped_models_done__";

/** Canonical lookup key for a `(provider, modelId)` pair. */
export function modelTargetKey(target: ModelTarget): string {
  return `${target.provider}\0${target.modelId}`;
}

/** Whether two optional `(provider, modelId)` targets refer to the same model row. */
export function sameModelTarget(
  a: ModelTarget | undefined | null,
  b: ModelTarget | undefined | null,
): boolean {
  return a != null && b != null && a.provider === b.provider && a.modelId === b.modelId;
}

/**
 * Whether `target` is the Project's default model. Prefers `models.defaultModel` when present
 * and falls back to the matching row's `isDefault` flag for minimal fixtures.
 */
export function isProjectDefaultModel(
  models: ModelsResponse | undefined,
  target: ModelTarget,
): boolean {
  if (!models) return false;
  if (models.defaultModel !== undefined) {
    return sameModelTarget(models.defaultModel, target);
  }
  const row = models.models.find(
    (m) => m.provider === target.provider && m.modelId === target.modelId,
  );
  return row?.isDefault === true;
}

function isUntouchedSeededVllmPreset(models: ModelsResponse, row: ModelInfo): boolean {
  if (row.provider !== "vllm") return false;
  const cat = catalogEntryFor("vllm", row.modelId);
  if (cat === undefined) return false;
  if (
    row.credential?.apiKeyMasked ||
    row.envKeyMasked ||
    (row.effective?.apiKeySource ?? "model") !== "none" ||
    row.credential?.baseUrl?.trim() ||
    row.effective?.baseUrlSource === "model"
  ) {
    return false;
  }
  const group = models.providers?.vllm;
  const catalogConn = catalogGroupConnection("vllm");
  const catalogBaseUrl = cat.baseUrl ?? catalogConn?.base_url;
  const effectiveBaseUrl = group?.baseUrl?.trim() || row.effective?.baseUrl?.trim();
  if (!catalogBaseUrl || !effectiveBaseUrl || !sameEndpoint(effectiveBaseUrl, catalogBaseUrl)) {
    return false;
  }
  const catalogClientType = cat.clientType ?? catalogConn?.client_type;
  const effectiveClientType =
    row.clientType?.trim() || row.effective?.clientType?.trim() || group?.clientType?.trim();
  return (
    !catalogClientType ||
    !effectiveClientType ||
    sameClientType(effectiveClientType, catalogClientType)
  );
}

/** Whether a Project model row is chat-eligible and ready to use right now. */
export function isReadyChatModel(
  models: ModelsResponse,
  row: ModelInfo,
  current?: ModelTarget,
): boolean {
  if (row.chatEligible === false) return false;
  if (modelReadiness(models, { provider: row.provider, modelId: row.modelId }).kind !== "ready") {
    return false;
  }
  if (sameModelTarget(current, row) || isProjectDefaultModel(models, row)) return true;
  return !isUntouchedSeededVllmPreset(models, row);
}

/** Returns only chat-eligible, ready model rows from a Project's `ModelsResponse`. */
export function readyChatModels(
  models: ModelsResponse | undefined,
  current?: ModelTarget,
): ModelInfo[] {
  if (!models || models.models.length === 0) return [];
  return models.models.filter((row) => isReadyChatModel(models, row, current));
}

/** Outcome of toggling one ready model inside a Project's local cycle scope. */
export type ScopedModelsToggleResult =
  | {
      readonly changed: true;
      readonly included: boolean;
      readonly scoped: boolean;
      readonly selectedCount: number;
    }
  | {
      readonly changed: false;
      readonly reason: "at_least_one";
      readonly selectedCount: number;
    };

/** Ready models eligible for `Ctrl+P` / `Shift+Ctrl+P` cycling after applying local scope. */
export interface EffectiveCycleModels {
  readonly models: readonly ModelInfo[];
  readonly scoped: boolean;
  readonly totalReady: number;
  readonly missingScopedCount: number;
}

/** In-memory per-Project cycle scope store for the current TUI session only. */
export interface ScopedModelsStore {
  hasCustomScope(projectId: string): boolean;
  isIncluded(projectId: string, target: ModelTarget): boolean;
  selectedKeys(projectId: string, ready: readonly ModelTarget[]): Set<string>;
  effectiveModels(projectId: string, ready: readonly ModelInfo[]): EffectiveCycleModels;
  toggle(
    projectId: string,
    target: ModelTarget,
    ready: readonly ModelTarget[],
  ): ScopedModelsToggleResult;
  reset(projectId: string): boolean;
}

/** Creates an empty in-memory per-Project cycle scope store for one TUI session. */
export function createScopedModelsStore(): ScopedModelsStore {
  const scopes = new Map<string, Set<string>>();

  const hasCustomScope = (projectId: string): boolean => scopes.has(projectId);

  const isIncluded = (projectId: string, target: ModelTarget): boolean => {
    const set = scopes.get(projectId);
    return set === undefined || set.has(modelTargetKey(target));
  };

  const selectedKeys = (projectId: string, ready: readonly ModelTarget[]): Set<string> => {
    const set = scopes.get(projectId);
    const readyKeys = ready.map(modelTargetKey);
    if (set === undefined) return new Set(readyKeys);
    return new Set(readyKeys.filter((k) => set.has(k)));
  };

  const effectiveModels = (
    projectId: string,
    ready: readonly ModelInfo[],
  ): EffectiveCycleModels => {
    const set = scopes.get(projectId);
    if (set === undefined) {
      return {
        models: ready,
        scoped: false,
        totalReady: ready.length,
        missingScopedCount: 0,
      };
    }
    const filtered = ready.filter((row) => set.has(modelTargetKey(row)));
    const presentKeys = new Set(filtered.map(modelTargetKey));
    let missingScopedCount = 0;
    for (const key of set) {
      if (!presentKeys.has(key)) missingScopedCount += 1;
    }
    return {
      models: filtered,
      scoped: true,
      totalReady: ready.length,
      missingScopedCount,
    };
  };

  const toggle = (
    projectId: string,
    target: ModelTarget,
    ready: readonly ModelTarget[],
  ): ScopedModelsToggleResult => {
    const key = modelTargetKey(target);
    const readyKeys = ready.map(modelTargetKey);
    const readyKeySet = new Set(readyKeys);
    const existing = scopes.get(projectId);
    const next =
      existing === undefined
        ? new Set(readyKeys)
        : new Set(readyKeys.filter((k) => existing.has(k)));

    if (next.has(key)) {
      if (next.size <= 1) {
        return { changed: false, reason: "at_least_one", selectedCount: next.size };
      }
      next.delete(key);
      scopes.set(projectId, next);
      return { changed: true, included: false, scoped: true, selectedCount: next.size };
    }

    if (readyKeySet.has(key)) {
      next.add(key);
    }
    if (next.size >= readyKeySet.size && readyKeySet.size > 0) {
      scopes.delete(projectId);
      return { changed: true, included: true, scoped: false, selectedCount: next.size };
    }
    scopes.set(projectId, next);
    return { changed: true, included: true, scoped: true, selectedCount: next.size };
  };

  const reset = (projectId: string): boolean => scopes.delete(projectId);

  return {
    hasCustomScope,
    isIncluded,
    selectedKeys,
    effectiveModels,
    toggle,
    reset,
  };
}

/** Action chosen from one iteration of the `/scoped-models` multi-toggle picker. */
export type ScopedModelsPickerAction =
  | { readonly kind: "toggle"; readonly target: ModelTarget }
  | { readonly kind: "reset" }
  | { readonly kind: "done" };

/** Builds the item id for a model row in the `/scoped-models` picker. */
export function scopedModelItemId(target: ModelTarget): string {
  return `scoped:${target.provider}/${target.modelId}`;
}

/**
 * Builds interactive `/scoped-models` picker options over ready chat-eligible models, showing
 * checked/unchecked toggle state, current vs project-default markers, quick reset, and Done.
 */
export function buildScopedModelsPickerOptions(input: {
  readonly models: ModelsResponse | undefined;
  readonly projectId: string;
  readonly current: ModelTarget | undefined;
  readonly store: ScopedModelsStore;
  readonly copy: TuiCopy;
  readonly initialSelectedId?: string;
  readonly statusHint?: string;
}): PickerOptions<ScopedModelsPickerAction> {
  const { models, projectId, current, store, copy, initialSelectedId, statusHint } = input;
  const ready = readyChatModels(models, current);
  const selected = store.selectedKeys(projectId, ready);
  const isCustomScoped = store.hasCustomScope(projectId);

  const items: PickerItem<ScopedModelsPickerAction>[] = ready.map((row) => {
    const target: ModelTarget = { provider: row.provider, modelId: row.modelId };
    const included = selected.has(modelTargetKey(target));
    const isCurrent = sameModelTarget(current, target);
    const isDefault = isProjectDefaultModel(models, target);
    const id = scopedModelItemId(target);
    return {
      id,
      label: `${included ? "[x]" : "[ ]"} ${row.modelId}`,
      description: row.provider,
      current: isCurrent,
      ...(isDefault ? { badge: copy.pickers.modelDefaultBadge } : {}),
      detail: included ? copy.pickers.scopedToggleOffDetail : copy.pickers.scopedToggleOnDetail,
      value: { kind: "toggle", target },
      keywords: [
        row.provider,
        row.modelId,
        `${row.provider}/${row.modelId}`,
        included ? "included" : "excluded",
        ...(isDefault ? ["default", "默认"] : []),
      ],
    };
  });

  items.push({
    id: SCOPED_MODELS_RESET_ID,
    label: copy.pickers.scopedResetLabel,
    description: isCustomScoped
      ? copy.pickers.scopedResetActiveDesc
      : copy.pickers.scopedResetAllDesc,
    detail: copy.pickers.scopedResetDetail,
    value: { kind: "reset" },
    keywords: ["reset", "all", "clear", "default", "重置", "全部", "清除"],
  });

  items.push({
    id: SCOPED_MODELS_DONE_ID,
    label: copy.pickers.scopedDoneLabel,
    description: "Esc",
    detail: copy.pickers.scopedDoneDetail,
    value: { kind: "done" },
    keywords: ["done", "close", "finish", "完成", "关闭"],
  });

  const currentItemId = items.find((item) => item.current)?.id;
  const resolvedInitial =
    initialSelectedId !== undefined && items.some((item) => item.id === initialSelectedId)
      ? initialSelectedId
      : (currentItemId ?? items[0]!.id);

  return {
    title: copy.pickers.scopedTitle,
    subtitle:
      statusHint ?? copy.pickers.scopedSubtitle(selected.size, ready.length, isCustomScoped),
    items,
    initialSelectedId: resolvedInitial,
    searchable: true,
  };
}
