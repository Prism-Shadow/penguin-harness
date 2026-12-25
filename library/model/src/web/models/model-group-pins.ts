/**
 * The favourite providers of the Models page, and the fold that hides the rest of those not
 * connected yet (pure decisions, unit tested; the parts of the list are chosen-provider.ts). The
 * main gateways and first-party vendors are favourites by default; the star beside a provider's
 * name changes that, as does dropping it beside one of the other kind.
 *
 * Global storage keys, not per Project, like the nav's: which providers a user favours is a
 * preference of this browser, and the built-in groups are the same in every Project. A
 * provider a person added is a favourite by its name, so the choice follows that name into any
 * Project that has it, and is inert where none does. Storage is injectable (vitest runs in
 * Node, no localStorage); nothing stored, unrecognized values and throwing storage all fall back
 * to the defaults.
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

/**
 * The user's pin choices that differ from the defaults, by group id: true = a favourite,
 * false = none. A group absent here takes its default, so a group added in a later release
 * arrives where its own default puts it.
 */
export type ModelGroupPins = Readonly<Record<string, boolean>>;

export function isModelGroupPinned(id: string, pins: ModelGroupPins): boolean {
  return pins[id] ?? DEFAULT_PINNED_MODEL_GROUPS.has(id);
}

/**
 * The pins after a group is dropped on another group's header: it takes the target's area, so a
 * drop across the bar pins or unpins it, and a drop within one area changes nothing (the same
 * `pins` comes back).
 */
export function pinsAfterDrop(
  pins: ModelGroupPins,
  dragged: string,
  target: string,
): ModelGroupPins {
  return withModelGroupPinned(pins, dragged, isModelGroupPinned(target, pins));
}

/**
 * `pins` with one group pinned or unpinned — the write both the star and a cross-area drop make.
 * A choice that matches the default is removed rather than stored, so only deviations are kept;
 * a call that changes nothing returns `pins` itself, and callers skip the write on that identity.
 */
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

/**
 * Reads the stored choices. Only a boolean under a non-empty key is kept; anything else — absent,
 * unparseable, not an object, throwing storage — reads as no choices, i.e. the defaults.
 * `localStorage` is resolved inside the try: merely touching it throws where site data is
 * blocked, and this runs from a useState initializer.
 */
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

/**
 * Whether the collapse area is folded. Folded is the default — only an explicit "expanded"
 * opens it — so a first visit shows the pinned groups and the bar, and nothing else.
 */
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
