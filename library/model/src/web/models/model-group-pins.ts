/**
 * The favourite providers of the Models page and the fold over the rest. A preference of this
 * browser, for all Projects; what is not stored, or can't be read, is the default.
 */

/** The favourites until the person says otherwise. */
export const DEFAULT_PINNED_MODEL_GROUPS: ReadonlySet<string> = new Set([
  "tokendance",
  "penguin-go",
  "deepseek",
  "openrouter",
  "google",
  "openai",
  "anthropic",
]);

/** Only what differs from the defaults, so that a provider of a later release starts at its own. */
export type ModelGroupPins = Readonly<Record<string, boolean>>;

export function isModelGroupPinned(id: string, pins: ModelGroupPins): boolean {
  return pins[id] ?? DEFAULT_PINNED_MODEL_GROUPS.has(id);
}

/** It joins the kind it was dropped beside; the same `pins` when nothing changes. */
export function pinsAfterDrop(
  pins: ModelGroupPins,
  dragged: string,
  target: string,
): ModelGroupPins {
  return withModelGroupPinned(pins, dragged, isModelGroupPinned(target, pins));
}

/** The same `pins` when nothing changes, and callers then write nothing. */
export function withModelGroupPinned(
  pins: ModelGroupPins,
  id: string,
  pinned: boolean,
): ModelGroupPins {
  if (isModelGroupPinned(id, pins) === pinned) return pins;
  const next: Record<string, boolean> = { ...pins };
  if (pinned === DEFAULT_PINNED_MODEL_GROUPS.has(id)) delete next[id];
  else next[id] = pinned;
  return next;
}

/** Minimal storage interface (the subset of localStorage used here); tests inject an in-memory implementation. */
export interface ModelGroupPinStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** The pin choices' single global key; holds ModelGroupPins as a JSON object. */
export const MODEL_GROUP_PINS_KEY = "penguin.modelsPinnedGroups";

/** `localStorage` is touched inside the try: it throws where site data is blocked. */
export function initialModelGroupPins(storage?: ModelGroupPinStorage): ModelGroupPins {
  try {
    const raw = (storage ?? localStorage).getItem(MODEL_GROUP_PINS_KEY);
    const parsed: unknown = JSON.parse(raw ?? "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const pins: Record<string, boolean> = {};
    for (const [id, value] of Object.entries(parsed)) {
      if (id !== "" && typeof value === "boolean") pins[id] = value;
    }
    return pins;
  } catch {
    return {};
  }
}

/** Writes the choices on every change (best-effort: quota limits / private browsing fail silently). */
export function storeModelGroupPins(pins: ModelGroupPins, storage?: ModelGroupPinStorage): void {
  try {
    (storage ?? localStorage).setItem(MODEL_GROUP_PINS_KEY, JSON.stringify(pins));
  } catch {
    /* best-effort persistence */
  }
}

/** The collapse area's single global key; holds "expanded" / "collapsed". */
export const MODEL_GROUPS_FOLD_KEY = "penguin.modelsGroupsFolded";

/** Folded unless it was opened. */
export function initialModelGroupsFolded(storage?: ModelGroupPinStorage): boolean {
  try {
    return (storage ?? localStorage).getItem(MODEL_GROUPS_FOLD_KEY) !== "expanded";
  } catch {
    return true;
  }
}

/** Writes the fold on every toggle (best-effort, like the pins). */
export function storeModelGroupsFolded(folded: boolean, storage?: ModelGroupPinStorage): void {
  try {
    (storage ?? localStorage).setItem(MODEL_GROUPS_FOLD_KEY, folded ? "collapsed" : "expanded");
  } catch {
    /* best-effort persistence */
  }
}
