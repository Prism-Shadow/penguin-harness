/**
 * The ids an endpoint lists, or a person types, as rows of a new provider. The connection is stored
 * once, on the provider; a row holds its id and the default context window. Prices and names are
 * never taken from an endpoint.
 */
import type { ProviderConnectionUpdate } from "@prismshadow/penguin-server/api";
import type { RowState } from "./model-rows";
import { CUSTOM_CONTEXT_DEFAULT } from "./custom-context";

/** The endpoint the group is imported from (the add-group dialog's fields). */
export interface GroupImportConfig {
  baseUrl: string;
  clientType: string;
  apiKey: string;
}

/** The group's connection an import writes: base URL and protocol always, the key when one was typed. */
export function groupImportConnection(config: GroupImportConfig): ProviderConnectionUpdate {
  const apiKey = config.apiKey.trim();
  return {
    baseUrl: config.baseUrl.trim(),
    clientType: config.clientType,
    ...(apiKey ? { apiKey } : {}),
  };
}

/** The longest id the server takes; one longer would refuse the whole write. */
const MAX_MODEL_ID_LENGTH = 200;

/** C0 controls and DEL: invisible on screen, but they would reach the config file and the upstream request path. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/** The listing is whatever the endpoint sent: trimmed, bounded, no control characters, or null. */
function usableModelId(entry: string): string | null {
  if (typeof entry !== "string") return null;
  const modelId = entry.trim();
  if (modelId === "" || modelId.length > MAX_MODEL_ID_LENGTH) return null;
  if (CONTROL_CHARS.test(modelId)) return null;
  return modelId;
}

/** One imported row: just the model, following its group's connection (original: null -> added on PUT). */
function importedRow(provider: string, modelId: string): RowState {
  return {
    provider,
    modelId,
    original: null,
    // Imported models use the vision proxy and carry no audio override.
    vision: false,
    // The default the add-model dialog's save writes for a custom model left blank (see
    // custom-context.ts). Without it the entry has no window at all, and the rest of the app
    // reads it at the 128000 unknown-window assumption (issue #2019).
    contextWindow: String(CUSTOM_CONTEXT_DEFAULT),
    maxTokens: "",
    fastMode: false,
    thinkingLevels: null,
    clientType: "",
    cacheRead: "",
    cacheWrite: "",
    output: "",
    baseUrl: "",
    originalBaseUrl: "",
    apiKeyInput: "",
    clearApiKey: false,
  };
}

/** Each usable id once, in the endpoint's order; `dropped` counts the rest for the toast. */
export function pickableModelIds(listing: readonly string[]): { ids: string[]; dropped: number } {
  const ids: string[] = [];
  const seen = new Set<string>();
  let dropped = 0;
  for (const entry of listing) {
    const modelId = usableModelId(entry);
    if (modelId === null || seen.has(modelId)) {
      dropped += 1;
      continue;
    }
    seen.add(modelId);
    ids.push(modelId);
  }
  return { ids, dropped };
}

/** One a line, or parted by commas or spaces; checked like listed ones. */
export function typedModelIds(text: string): { ids: string[]; dropped: number } {
  return pickableModelIds(text.split(/[\s,]+/).filter((piece) => piece !== ""));
}

/** `skipped` counts the ids that gave no row: unusable, repeated, or there already. */
export function buildImportedRows(
  existing: RowState[],
  groupName: string,
  listing: readonly string[],
): { rows: RowState[]; added: number; skipped: number } {
  const key = (provider: string, modelId: string) => `${provider}\0${modelId}`;
  const seen = new Set(existing.map((r) => key(r.provider, r.modelId)));
  const rows: RowState[] = [];
  let skipped = 0;
  for (const entry of listing) {
    const modelId = usableModelId(entry);
    if (modelId === null) {
      skipped += 1;
      continue;
    }
    const k = key(groupName, modelId);
    if (seen.has(k)) {
      skipped += 1;
      continue;
    }
    seen.add(k);
    rows.push(importedRow(groupName, modelId));
  }
  return { rows, added: rows.length, skipped };
}
