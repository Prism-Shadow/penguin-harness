/**
 * Which entry of the Models page's list was open last, per Project in this browser: a provider's
 * id, or the default models. Kept so that a reload stands where it stood.
 */

/** The list's first entry, no provider's id: a user's group starts with a letter or a digit. */
export const DEFAULTS_VIEW = ":defaults";

/** Minimal storage interface; tests inject an in-memory implementation. */
export interface ChosenProviderStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const chosenProviderKey = (projectId: string): string =>
  `penguin.modelsProvider.${projectId}`;

/** The entry open last, or null: nothing stored, no Project yet, or a storage that refuses. */
export function loadChosenProvider(
  projectId: string | null,
  storage?: ChosenProviderStorage,
): string | null {
  if (projectId === null) return null;
  try {
    return (storage ?? localStorage).getItem(chosenProviderKey(projectId));
  } catch {
    return null;
  }
}

/** Remembers the entry (best-effort: a refused write costs the memory of it alone). */
export function saveChosenProvider(
  projectId: string,
  chosen: string,
  storage?: ChosenProviderStorage,
): void {
  try {
    (storage ?? localStorage).setItem(chosenProviderKey(projectId), chosen);
  } catch {
    /* best-effort persistence */
  }
}

/** The page's list: what can be used, then what can't yet, some of it behind a fold. */
export interface ProviderSections<T> {
  usable: T[];
  /** Not connected and in view: the favourites, and every match while a search runs. */
  open: T[];
  /** The other ones that are not connected. */
  rest: T[];
}

/**
 * Splits the groups by whether they can be used now. Favourites come first in either part. Of those
 * that can't be used yet only the favourites are in view; what is connected always is, as is every
 * match of a search.
 */
export function providerSections<T>(
  groups: readonly T[],
  {
    usable,
    favourite,
    searching,
  }: { usable: (group: T) => boolean; favourite: (group: T) => boolean; searching: boolean },
): ProviderSections<T> {
  const first = (list: T[]) => [...list.filter(favourite), ...list.filter((g) => !favourite(g))];
  const not = groups.filter((g) => !usable(g));
  // A fold with one entry in it would take that entry's own line.
  const all = searching || not.filter((g) => !favourite(g)).length < 2;
  return {
    usable: first(groups.filter(usable)),
    open: all ? first(not) : not.filter(favourite),
    rest: all ? [] : not.filter((g) => !favourite(g)),
  };
}

/**
 * The entry on screen: the one chosen while it is there, else the first that can be used, else the
 * first there is, which then says how to connect it.
 */
export function shownProvider<T>(
  chosen: string | null,
  sections: ProviderSections<T>,
  idOf: (group: T) => string,
): string {
  const all = [...sections.usable, ...sections.open, ...sections.rest].map(idOf);
  if (chosen !== null && (chosen === DEFAULTS_VIEW || all.includes(chosen))) return chosen;
  return all[0] ?? DEFAULTS_VIEW;
}
