/**
 * The Appearance page's one step back: how each thing stood before the reader first changed it on
 * this visit. Only what they changed is put back, so a preference that arrives from the account
 * while the page is open is neither counted as a change nor undone.
 */
export type Before<Look> = Partial<Look>;

/** `before` with `key` in it as it stands now, unless an earlier change already said how it stood. */
export function remember<Look extends object>(
  before: Before<Look>,
  key: keyof Look,
  now: Look,
): Before<Look> {
  return Object.hasOwn(before, key) ? before : { ...before, [key]: now[key] };
}

/** Alike by value: a picture's settings and the own fonts are objects made anew at every change. */
function alike(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  const [left, right] = [Object.entries(a), Object.entries(b)];
  return (
    left.length === right.length &&
    left.every(([key, value]) => alike((b as Record<string, unknown>)[key], value))
  );
}

/** What has to be put back: the values of `before` that differ from `now`. */
export function toRestore<Look extends object>(before: Before<Look>, now: Look): Before<Look> {
  return Object.fromEntries(
    Object.entries(before).filter(([key, value]) => !alike(now[key as keyof Look], value)),
  ) as Before<Look>;
}
