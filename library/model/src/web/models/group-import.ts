/**
 * Add-group import: turns an endpoint's model listing (POST models/list) into the ids the pick
 * list offers (see pickableModelIds), and the ids the user ticked into new rows for the
 * user-defined group being created. The endpoint's base URL, the detected protocol and the typed
 * key are written ONCE, as the group's connection (`[providers.<name>]`, see
 * groupImportConnection), and every imported row is bare but for the custom-model context
 * default: it stores nothing but its id (and that default window) and follows the group. The
 * listing arrives in the endpoint's own order and is kept in it; entries that produce no row are
 * counted for the toast (see pickableModelIds and buildImportedRows). When the listing comes to
 * nothing, the ids the user types take its place (typedModelIds) and become the same bare rows.
 */
import type { ProviderConnectionUpdate } from "@prismshadow/penguin-server/api";
import type { RowState } from "./models-page";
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

/**
 * Longest model id the models PUT accepts. One over-long id would 400 the whole table
 * write, so the listing is filtered here rather than letting one entry sink the import.
 */
const MAX_MODEL_ID_LENGTH = 200;

/** C0 controls and DEL: invisible on screen, but they would reach the config file and the upstream request path. */
const CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

/**
 * The usable model id inside one listing entry, or null when there is none. The listing is
 * whatever the endpoint's `/models` served, so nothing in it is trusted: an entry has to
 * survive trimming, stay within the config's id bound, and carry no control characters
 * before it may become half of a `(provider, modelId)` key.
 */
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
    // No vision claim until it is probed or switched on by hand — the same start a model
    // added to a user-defined group by hand gets, and the safe one: a text-only model
    // marked vision-capable is handed images directly instead of through the vision proxy.
    vision: false,
    audioInput: false,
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

/**
 * The listing as the pick list offers it: each usable id once, in the endpoint's order, all of
 * them ticked to start with. `dropped` counts the entries that offer nothing — an unusable id
 * (empty, over the config's length bound, or carrying control characters), or a repeat of an id
 * already offered — and joins the result toast's skipped count, since they were in the listing
 * and were not imported.
 */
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

/**
 * The model ids typed into the add-group dialog's model-ID box, the manual path a listing that
 * came to nothing opens (issue #2193): one per line, and a comma or a space separates ids too,
 * so a pasted list in any of those shapes reads the same. Blank pieces are separators, not
 * entries; every other piece goes through the same checks as a listing entry (see
 * pickableModelIds), so `dropped` counts the unusable ids and the repeats.
 */
export function typedModelIds(text: string): { ids: string[]; dropped: number } {
  return pickableModelIds(text.split(/[\s,]+/).filter((piece) => piece !== ""));
}

/**
 * Builds the rows to append for the ids being imported (the ticked part of a listing, in the
 * listing's order). Nothing but the id is taken from the endpoint: pricing and display name stay
 * empty, because those are hand-curated fields and a provider-reported number written into them
 * would silently disagree with the catalog's own pricing convention. The context window is not
 * taken from the endpoint either, but it does not stay empty: it gets the custom-model default
 * (see importedRow).
 *
 * `skipped` counts the ids that produced no row — an unusable id (empty, over the config's
 * length bound, or carrying control characters), or a duplicate of one already taken, whether
 * earlier in the same list or by a row already configured under the same `(provider, modelId)`
 * key (the group-name check normally guarantees the group is empty; this keeps the merge
 * correct if that ever loosens).
 */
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
