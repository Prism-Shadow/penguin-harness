/**
 * The models last used in a Project from this browser: what the model picker lists under
 * "Recent". A model counts as used once a message was sent with it, not when it was only picked.
 * One array per Project (the model table is per Project), newest first; like the group order
 * beside it, a row that names no model any more is inert and nothing prunes it.
 */
import type { ModelRefValue } from "./model-grouping";
import { readStringArray, writeStringArray, type SessionOrderStorage } from "./session-order";

/** How many are kept: more than the picker shows, so one that is gone leaves no gap. */
const KEPT = 8;

/** A model's key: its (provider, model id) pair, which names one row of the catalog. */
export function modelKey(m: ModelRefValue): string {
  return `${m.provider}:${m.modelId}`;
}

/** Storage key of one Project's recent models. */
export const recentModelsKey = (projectId: string): string => `penguin.modelsRecent.${projectId}`;

/** The recent models' keys, newest first; nothing stored or a broken value is an empty list. */
export function loadRecentModels(
  projectId: string | null,
  storage?: SessionOrderStorage,
): string[] {
  return projectId === null ? [] : readStringArray(recentModelsKey(projectId), storage);
}

/** A message went out with this model: it leads the list. Nothing is written when it already does. */
export function rememberRecentModel(
  projectId: string | null,
  model: ModelRefValue | null,
  storage?: SessionOrderStorage,
): void {
  if (projectId === null || model === null) return;
  const key = modelKey(model);
  const before = loadRecentModels(projectId, storage);
  if (before[0] === key) return;
  writeStringArray(
    recentModelsKey(projectId),
    [key, ...before.filter((k) => k !== key)].slice(0, KEPT),
    storage,
  );
}
